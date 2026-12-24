/**
 * Member names that built-in values have. A call of one of these on an unknown value is almost
 * always a call of the built-in, so it only counts when the package has code under that name too.
 * Names that only exist on `Promise`, `JSON` and the like are left out: nobody calls those on a
 * value that is not known.
 */
export const COMMON_MEMBERS: ReadonlySet<string> = new Set(
  `add apply at bind call catch charAt charCodeAt clear codePointAt concat constructor copyWithin
  delete endsWith entries every exec fill filter finally find findIndex findLast findLastIndex
  flat flatMap flags forEach get getTime has hasOwnProperty includes indexOf isPrototypeOf join
  keys lastIndex lastIndexOf length localeCompare map match matchAll message name next normalize
  padEnd padStart pop prototype push reduce reduceRight repeat replace replaceAll return reverse
  search set shift size slice some sort source splice split stack startsWith substr substring
  subarray test then throw toFixed toISOString toJSON toLocaleString toLowerCase toPrecision
  toReversed toSorted toSpliced toString toUpperCase trim trimEnd trimStart unshift valueOf
  values with`.split(/\s+/),
);

/** Those of them that change the value they are called on. */
export const CHANGING_MEMBERS: ReadonlySet<string> = new Set(
  'add clear delete fill pop push reverse set shift sort splice unshift'.split(' '),
);

/** Those of them that hand their arguments to other code. */
export const HANDING_MEMBERS: ReadonlySet<string> = new Set(
  'apply bind call reduce reduceRight'.split(' '),
);

/** Members of built-in values that give text, numbers or a list, never an object of a package. */
export const PLAIN_RESULTS: ReadonlySet<string> = new Set(
  `charAt charCodeAt codePointAt endsWith every exec getTime hasOwnProperty includes indexOf isArray
  join lastIndexOf localeCompare match matchAll normalize padEnd padStart propertyIsEnumerable
  repeat replace replaceAll search some split startsWith substr substring test toFixed toISOString
  toLowerCase toPrecision toUpperCase trim trimEnd trimStart`.split(/\s+/),
);

/** Global functions whose result can hold an object that was passed in. */
export const RETURNS_INPUT: ReadonlySet<string> = new Set(
  `Object.create Object.entries Object.getOwnPropertyDescriptor Object.getOwnPropertyDescriptors
  Object.getPrototypeOf Object.groupBy Object.values Map.groupBy Promise.all Promise.allSettled
  Promise.any Promise.race Promise.resolve Promise.withResolvers Reflect.getOwnPropertyDescriptor Reflect.apply Reflect.construct Reflect.get Reflect.getPrototypeOf
  Array.from Array.of Object.fromEntries Proxy Object globalThis`.split(/\s+/),
);

const NODE_MODULES = new Set(
  `assert async_hooks buffer child_process cluster console constants crypto dgram
  diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks
  process punycode querystring readline repl stream string_decoder sys timers tls trace_events tty
  url util v8 vm wasi worker_threads zlib`.split(/\s+/),
);

/** True for modules that come with Node, with or without the `node:` prefix. */
export function isNodeModule(specifier: string): boolean {
  if (specifier.startsWith('node:')) return true;
  return NODE_MODULES.has(specifier.split('/')[0] ?? '');
}

/**
 * Built-in bases that never call a method of a derived class. Any other one can: `once` of an
 * emitter calls `on`, the constructor of `Map` calls `set`, and `test` of a pattern calls `exec`.
 */
export const PASSIVE_BASES: ReadonlySet<string> = new Set(['', 'Object', 'Object.prototype']);

const EMITTER = `addListener emit eventNames getMaxListeners listenerCount listeners off on once
  prependListener prependOnceListener rawListeners removeAllListeners removeListener
  setMaxListeners`;

/** The text of a stack trace is made from these while an error is constructed. */
const ERROR = 'cause message name stack toString';

const wordsOf = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/));

/**
 * Bases of the platform whose code is known: they call only methods that they have themselves, so
 * a derived class runs from there only where it replaces one of these.
 */
const HOOKS: readonly (readonly [RegExp, ReadonlySet<string>])[] = [
  [/^(?:node:)?events(?:\.(?:default|EventEmitter))*(?:\.prototype)?$/, wordsOf(EMITTER)],
  [/^(?:Aggregate|Eval|Range|Reference|Syntax|Type|URI)?Error(?:\.prototype)?$/, wordsOf(ERROR)],
];

/** Names that a base of the platform can call on a derived object. Null when any name can be. */
export const hooksOf = (path: string): ReadonlySet<string> | null =>
  HOOKS.find(([pattern]) => pattern.test(path))?.[1] ?? null;

/** Names of the object that holds every global. */
export const GLOBAL_OBJECTS: ReadonlySet<string> = new Set([
  'globalThis',
  'global',
  'window',
  'self',
]);

/** Global names for plain values. `undefined` can also be written as `void 0`. */
export const PLAIN_NAMES: ReadonlySet<string> = new Set(['undefined', 'NaN', 'Infinity']);

/** Names that exist in every module without a declaration. Any other free name is unresolved. */
export const GLOBAL_NAMES: ReadonlySet<string> = new Set(
  `AbortController AbortSignal AggregateError Array ArrayBuffer Atomics BigInt BigInt64Array
  BigUint64Array Blob Boolean Buffer DOMException DataView Date Error EvalError Event EventTarget
  File FinalizationRegistry Float32Array Float64Array FormData Function Headers HTMLElement Infinity
  Int16Array Int32Array Int8Array Intl Iterator JSON Map Math MessageChannel NaN Node Number Object
  Promise Proxy RangeError ReferenceError Reflect RegExp Request Response Set SharedArrayBuffer
  String Symbol SyntaxError TextDecoder TextEncoder TypeError URIError URL URLSearchParams
  Uint16Array Uint32Array Uint8Array Uint8ClampedArray WeakMap WeakRef WeakSet WebAssembly WebSocket
  Worker XMLHttpRequest __dirname __filename arguments atob btoa cancelAnimationFrame clearImmediate
  clearInterval clearTimeout console crypto customElements decodeURI decodeURIComponent define
  document encodeURI encodeURIComponent escape eval exports fetch global globalThis isFinite isNaN
  localStorage location module navigator parseFloat parseInt performance process queueMicrotask
  requestAnimationFrame require self sessionStorage setImmediate setInterval setTimeout
  structuredClone undefined unescape window`.split(/\s+/),
);

/** Global objects whose functions change nothing but what they are given. */
export const LANGUAGE_OBJECTS: ReadonlySet<string> = new Set(
  `Array ArrayBuffer BigInt Boolean DataView Date Error Float32Array Float64Array Int16Array
  Int32Array Int8Array Intl JSON Map Math Number Object RegExp Set String Symbol TextDecoder
  TextEncoder TypeError URL Uint16Array Uint32Array Uint8Array WeakMap WeakSet isNaN parseFloat
  parseInt`.split(/\s+/),
);
