const set = require('set-value');
try {
  set({}, [['__proto__'], 'polluted'], 'yes');
  console.log({}.polluted);
} catch (error) {
  console.log(String(error));
}
