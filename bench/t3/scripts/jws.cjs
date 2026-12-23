const jws = require('jws');
try {
  const stream = jws.createSign({ header: { alg: 'HS256' }, payload: 'x' });
  stream.on('error', () => {});
  console.log(typeof stream);
} catch (error) {
  console.log(String(error));
}
