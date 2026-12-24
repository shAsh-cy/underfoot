import type { PackageResult } from '../core/result.ts';
import { isPackageResult } from '../core/validate.ts';
import { LIMITS } from '../product.ts';
import type { DecodeOutcome, DecodeShare, EncodeShare, SharedResult } from './contract.ts';
import { strongestFirst, TRIMS, type Trim, trimmed, withShortTexts } from './share-fit.ts';
import { DamagedLink, pack, RESULT_SHAPE, unpack } from './share-shape.ts';

/** First byte of a link. A reader refuses every other number. */
const FORMAT = 1;
const MOST_UNPACKED = 2 * 1024 * 1024;
/** Fewer than this many strong call sites, and the other lists are trimmed instead. */
const FEW_SITES = 5;

async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Stops as soon as there is more than a result can need, so that a small link cannot fill memory. */
async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const reader = stream.getReader();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > MOST_UNPACKED) {
      await reader.cancel();
      throw new DamagedLink('too large');
    }
    text += decoder.decode(value, { stream: true });
  }
}

const toBase64 = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (one) => one.charCodeAt(0));

async function write({ result, shortened, total }: SharedResult): Promise<string> {
  const table = new Map<string, number>();
  const packed = pack(RESULT_SHAPE, result, table);
  const text = JSON.stringify([total, shortened ? 1 : 0, [...table.keys()], packed]);
  return toBase64(new Uint8Array([FORMAT, ...(await deflate(text))]));
}

/** The link with as many call sites as fit, or null when not even the lowest number does. */
async function linkWithin(
  result: PackageResult,
  trim: Trim,
  least: number,
): Promise<string | null> {
  const sites = strongestFirst(result.callSites);
  const total = result.callSites.length;
  const attempt = async (count: number): Promise<string | null> => {
    const shared = trimmed(result, sites.slice(0, count), trim);
    const isWhole = trim === TRIMS[0] && count === total;
    const link = await write({ result: shared, shortened: !isWhole, total });
    return link.length <= LIMITS.fragmentBytes ? link : null;
  };
  let best = await attempt(sites.length);
  if (best !== null) return best;
  let [low, high] = [least, sites.length - 1];
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const link = await attempt(middle);
    if (link === null) high = middle - 1;
    else {
      best = link;
      low = middle + 1;
    }
  }
  return best;
}

/** Packs a result into the part of an address after `#`. Empty when it cannot be made to fit. */
export const encodeShare: EncodeShare = async (full) => {
  const result = withShortTexts(full);
  const strong = result.callSites.filter((site) => site.changed !== null).length;
  for (const trim of TRIMS) {
    const link = await linkWithin(result, trim, Math.min(strong, FEW_SITES));
    if (link !== null) return link;
  }
  const [last] = TRIMS.slice(-1);
  return last === undefined ? '' : ((await linkWithin(result, last, 0)) ?? '');
};

async function read(fragment: string): Promise<SharedResult> {
  const bytes = fromBase64(fragment);
  if (bytes[0] !== FORMAT) throw new DamagedLink('unknown format');
  const envelope: unknown = JSON.parse(await inflate(bytes.slice(1)));
  if (!Array.isArray(envelope) || envelope.length !== 4) throw new DamagedLink('wrong envelope');
  const [total, shortened, table, packed] = envelope as readonly unknown[];
  if (!Array.isArray(table)) throw new DamagedLink('no table');
  const result = unpack(RESULT_SHAPE, packed, table as readonly string[]);
  if (!isPackageResult(result)) throw new DamagedLink('not a result');
  const isCount = Number.isSafeInteger(total) && Number(total) >= result.callSites.length;
  if (!isCount) throw new DamagedLink('wrong count');
  return { result, shortened: shortened === 1, total: Number(total) };
}

/** Anybody can write a link, so everything that is not exactly a result is damaged. */
export const decodeShare: DecodeShare = async (fragment): Promise<DecodeOutcome> => {
  const text = fragment.replace(/^#/, '');
  if (text === '') return { status: 'empty' };
  const isPossible = text.length <= LIMITS.fragmentBytes && /^[\w-]+$/.test(text);
  if (!isPossible) return { status: 'damaged' };
  try {
    return { status: 'ok', shared: await read(text) };
  } catch {
    return { status: 'damaged' };
  }
};
