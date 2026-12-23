const fromPairs = require('lodash/fromPairs');
try {
  console.log(JSON.stringify(fromPairs([['a', 1]])));
} catch (error) {
  console.log(String(error));
}
