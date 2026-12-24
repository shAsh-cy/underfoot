const { Builder, parseString } = require('xml2js');

const xml = '<root a="1"><item>x</item><item><![CDATA[ y ]]></item></root>';
parseString(xml, { trim: true, attrkey: '@' }, (error, result) => {
  console.log(error, JSON.stringify(result));
});
const builder = new Builder({ headless: true });
console.log(builder.buildObject({ root: { $: { id: 'm' }, name: ['Super', 'Man'] } }));
