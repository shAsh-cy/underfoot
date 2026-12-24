import { is, selectAll, selectOne } from 'css-select';

const tag = (name, attribs, children = []) => {
  const node = { type: 'tag', name, attribs, children, parent: null, prev: null, next: null };
  children.forEach((child, index) => {
    Object.assign(child, { parent: node, prev: children[index - 1] ?? null, next: children[index + 1] ?? null });
  });
  return node;
};
const root = tag('div', { id: 'x' }, [tag('p', { class: 'a b' }), tag('p', {}), tag('span', { 'data-y': 'z' })]);
console.log(selectAll('div > p:not(.a), [data-y^="z"]', root).length);
console.log(selectOne('p:nth-child(2n + 1)', root).attribs.class, is(root, 'div:has(span)'));
