const jwt = require('jsonwebtoken');

const token = jwt.sign({ foo: 'bar' }, 'a shared secret', { expiresIn: '1h', issuer: 'me' });
console.log(jwt.verify(token, 'a shared secret', { issuer: 'me' }).foo);
console.log(jwt.decode(token, { complete: true }).header);
try {
  jwt.verify(token, 'another secret');
} catch (error) {
  console.log(error.name, error instanceof jwt.JsonWebTokenError);
}
