import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: true, linkify: true, typographer: true });
console.log(md.render('# Title\n\nSome *text* with `code`, a [link](https://a.example).\n\n- a\n- b'));
console.log(md.renderInline('__bold__ and "quotes" www.a.example'));
console.log(md.parse('| a | b |\n|---|---|\n| 1 | 2 |', {}).length);
