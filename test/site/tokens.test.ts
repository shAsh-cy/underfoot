/** Contrast of every text on every ground it is set on, and colours that no sheet may use. */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME } from '../../site/build/head.ts';

const tokens = readFileSync('site/tokens.css', 'utf8');
const SHEETS = [
  'site/tokens.css',
  ...readdirSync('site/styles').map((name) => `site/styles/${name}`),
  'site/public/no-script.css',
];

type Triple = readonly [number, number, number];

/** OKLCH to linear sRGB, by the matrices of CSS Color 4. */
function linear([light, chroma, hue]: Triple): Triple {
  const angle = (hue * Math.PI) / 180;
  const [a, b] = [chroma * Math.cos(angle), chroma * Math.sin(angle)];
  const long = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
}

const clamped = (value: number): number => Math.min(1, Math.max(0, value));

function luminance(color: Triple): number {
  const [red, green, blue] = linear(color).map(clamped);
  return 0.2126 * (red ?? 0) + 0.7152 * (green ?? 0) + 0.0722 * (blue ?? 0);
}

function hexOf(color: Triple): string {
  const bytes = linear(color).map((value) => {
    const one = clamped(value);
    const encoded = one <= 0.0031308 ? 12.92 * one : 1.055 * one ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${bytes.join('')}`;
}

function token(name: string): Triple {
  const found = new RegExp(`--${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`).exec(tokens);
  if (found === null) throw new Error(`no colour --${name}`);
  return [Number(found[1]), Number(found[2]), Number(found[3])];
}

function contrast(one: Triple, other: Triple): number {
  const [low = 0, high = 0] = [luminance(one), luminance(other)].toSorted((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

/** `mix` is the share of the second colour, as in `color-mix(in oklab)`. */
function mixed(first: Triple, second: Triple, share: number): Triple {
  const lab = ([light, chroma, hue]: Triple): Triple => {
    const angle = (hue * Math.PI) / 180;
    return [light, chroma * Math.cos(angle), chroma * Math.sin(angle)];
  };
  const [from, to] = [lab(first), lab(second)];
  const at = (index: 0 | 1 | 2): number => from[index] * (1 - share) + to[index] * share;
  const [light, a, b] = [at(0), at(1), at(2)];
  return [light, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
}

/** Text of normal size needs 4.5, and marks and borders of fields need 3. */
const TEXT = 4.5;
const MARK = 3;

const PAIRS: readonly (readonly [text: string, ground: string, least: number])[] = [
  ['ink', 'sky', TEXT],
  ['ink', 'sky-low', TEXT],
  ['ink', 'hill', TEXT],
  ['ink', 'turf', TEXT],
  ['ink', 'turf-light', TEXT],
  ['rupture-text', 'sky', TEXT],
  ['rupture-text', 'sky-low', TEXT],
  ['rupture-text', 'file', TEXT],
  ['on-file', 'file', TEXT],
  ['on-file', 'fallen', TEXT],
  ['on-file', 'turf', TEXT],
  ['ink-soft', 'file', TEXT],
  ['on-lime', 'lime', TEXT],
  ['on-shale', 'shale', TEXT],
  ['on-deep', 'deep', TEXT],
  ['on-deep', 'deep-edge', TEXT],
  ['ink-soft', 'sky-low', MARK],
  ['ink-soft', 'turf', MARK],
];

describe('contrast', () => {
  it.each(PAIRS)('of --%s on --%s is at least %d', (text, ground, least) => {
    expect(contrast(token(text), token(ground))).toBeGreaterThanOrEqual(least);
  });

  it('holds for the label of the main button', () => {
    const face = mixed(token('rupture'), token('rupture-edge'), 0.26);
    expect(contrast(token('on-rupture'), face)).toBeGreaterThanOrEqual(TEXT);
  });

  it('holds for code and numbers in a changed line', () => {
    const ground = mixed(token('file'), token('fallen'), 0.58);
    for (const text of ['on-file', 'ink-soft', 'rupture-text']) {
      expect(contrast(token(text), ground), text).toBeGreaterThanOrEqual(TEXT);
    }
  });

  it('holds for quiet text on the tinted heads and folds of a file', () => {
    expect(
      contrast(token('ink-soft'), mixed(token('file'), token('file-edge'), 0.28)),
    ).toBeGreaterThanOrEqual(TEXT);
    expect(
      contrast(token('on-file'), mixed(token('file'), token('file-edge'), 0.55)),
    ).toBeGreaterThanOrEqual(TEXT);
  });
});

describe('style sheets', () => {
  it.each(SHEETS)(
    '%s has no grey, no black and nothing from the list of what we never do',
    (path) => {
      const sheet = readFileSync(path, 'utf8');
      expect(sheet).not.toMatch(/rgba?\(\s*0[\s,]+0[\s,]+0|#0{3,8}\b|\bblack\b/i);
      expect(sheet).not.toMatch(/oklch\(\s*[\d.]+%?\s+0(?:\.0+)?\s/);
      expect(sheet).not.toMatch(
        /background-clip:\s*text|backdrop-filter|text-transform:\s*uppercase/,
      );
      expect(sheet).not.toMatch(/\b(?:Inter|Geist|Space Grotesk)\b/);
    },
  );

  it.each(SHEETS.filter((path) => path !== 'site/tokens.css'))(
    '%s takes every colour from a token',
    (path) => {
      const sheet = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(sheet.match(/oklch\([\d.]|rgb|hsl|#[\da-f]{3,8}\b(?=[^{]*;)/gi)).toBeNull();
    },
  );

  it('uses no hue of purple or indigo', () => {
    const hues = [...tokens.matchAll(/oklch\([\d.]+ [\d.]+ ([\d.]+)/g)].map((one) =>
      Number(one[1]),
    );
    expect(hues.filter((hue) => hue > 265 && hue < 350)).toEqual([]);
  });
});

/** An iPhone zooms the page into a box with smaller text, and leaves it zoomed. */
it('gives every box of the form a text of 16 px on an iPhone', () => {
  const sheet = readFileSync('site/styles/try.css', 'utf8');
  const [before = '', onPhone = ''] = sheet.split('@supports (-webkit-touch-callout: none)');
  expect(before).toMatch(/\.field input,\s*\.field textarea \{[^}]*font-size: 1rem;/);
  expect(onPhone).toMatch(/^ \{\s*\.field textarea \{\s*font-size: 1rem;/);
  expect(onPhone).not.toMatch(/\.field (?:input|textarea) \{[^}]*font-size: var/);
});

it('ends the hills without a fade in Firefox, which draws a dark line there', () => {
  const [, inFirefox = ''] = readFileSync('site/scene/scene.css', 'utf8').split(
    '@supports (-moz-appearance: none)',
  );
  const [rule = ''] = inFirefox.split('.scene-turf');
  expect(rule.match(/transparent 0\b/g)).toHaveLength(2);
});

it('gives browsers and icons the colours of the tokens', () => {
  expect(THEME).toEqual({ sky: hexOf(token('sky')), turf: hexOf(token('turf')) });
});
