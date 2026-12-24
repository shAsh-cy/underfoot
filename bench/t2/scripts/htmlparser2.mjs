import { DomUtils, Parser, parseDocument } from 'htmlparser2';

const parser = new Parser({
  onopentag: (name, attributes) => console.log('open', name, attributes.type),
  ontext: (text) => console.log('text', text),
  onclosetag: (name) => console.log('close', name),
});
parser.write('Xyz <script type="text/javascript">const foo = "<<bar>>";</script> &amp; &copy;');
parser.end();
const document = parseDocument('<ul id="a"><li>1<li class=b>2</ul>');
console.log(DomUtils.getElementById('a', document).children.length, DomUtils.textContent(document));
