const pointer = require('jsonpointer');
try {
  console.log(pointer.get({ a: null }, '/a/b'));
} catch (error) {
  console.log(String(error));
}
