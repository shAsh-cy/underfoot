import { micromark } from 'micromark';

console.log(micromark('## Hello, *world*!\n\n> quote\n\n1. one\n2. two'));
console.log(micromark('a <b>c</b> &amp; [x](y "z")\n\n```js\ncode\n```', { allowDangerousHtml: true }));
console.log(micromark('Setext\n===\n\n***\n\nline  \nbreak `code` <https://a.example>'));
console.log(micromark('![alt](image.png)\n\n[a]: b "c"\n\n[a] and \\*escaped\\*\n\n    indented'));
