const template = require('lodash/template');
try {
  console.log(template('hello <%= name %>')({ name: 'x' }));
} catch (error) {
  console.log(String(error));
}
