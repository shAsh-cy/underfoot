const BN = require('bn.js');

const a = new BN('dead', 16);
const b = new BN('101010', 2);
console.log(a.add(b).toString(10), a.mul(b).toString(16), a.sub(b).isNeg());
console.log(a.div(b).toNumber(), a.mod(b).toString(), a.pow(new BN(3)).bitLength());
const red = BN.red('k256');
console.log(b.toRed(red).redInvm().fromRed().cmp(a), a.shln(3).toBuffer('le', 8).length);
