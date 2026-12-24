/** The three releases on the start page, and the code that is checked against them. */
import type { Check } from '../worker/protocol.ts';

export const SOURCES: readonly [Check, Check, Check] = [
  {
    name: 'picomatch',
    from: '4.0.6',
    to: '4.0.7',
    code: `import picomatch from 'picomatch';
const isMatch = picomatch('test(/utils/**)');
const isSource = picomatch.isMatch(file, 'src/**');
const parts = picomatch.scan('src/**');`,
  },
  {
    name: 'cookie-parser',
    from: '1.4.6',
    to: '1.4.7',
    code: `import cookieParser from 'cookie-parser';
const readCookies = cookieParser(secret);
const settings = cookieParser.JSONCookie(text);`,
  },
  {
    name: 'lodash',
    from: '4.18.0',
    to: '4.18.1',
    code: `import { debounce, groupBy } from 'lodash';
const search = debounce(run, 200);
const byDay = groupBy(events, 'day');`,
  },
];
