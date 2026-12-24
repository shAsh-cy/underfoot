const Ajv = require('ajv');

const ajv = new Ajv({ allErrors: true });
const schema = {
  type: 'object',
  properties: { foo: { type: 'integer', minimum: 2 }, bar: { type: 'string', pattern: '^a' } },
  required: ['foo'],
  additionalProperties: false,
};
const validate = ajv.compile(schema);
console.log(validate({ foo: 3, bar: 'abc' }), validate({ foo: 1, baz: 1 }));
console.log(ajv.errorsText(validate.errors));
