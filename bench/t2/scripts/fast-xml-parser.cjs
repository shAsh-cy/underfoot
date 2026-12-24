const { XMLBuilder, XMLParser, XMLValidator } = require('fast-xml-parser');

const xml = '<note id="1"><to>Ada</to><n>12</n><!-- c --></note>';
console.log(XMLValidator.validate(xml));
const parser = new XMLParser({ ignoreAttributes: false });
const value = parser.parse(xml);
console.log(value);
const builder = new XMLBuilder({ ignoreAttributes: false, format: true });
console.log(builder.build(value));
