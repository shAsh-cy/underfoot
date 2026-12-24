import { Decimal } from 'decimal.js';

const x = new Decimal('0.1');
console.log(x.plus('0.2').equals('0.3'), x.times(3).toString(), x.dividedBy(3).toFixed(5));
console.log(new Decimal(2).pow('0.5').toString(), Decimal.sqrt('6.98372465832e+9823').toPrecision(5));
console.log(Decimal.sin(1).toNumber(), new Decimal('0xff.8').toHex(), new Decimal(9.87).ln().toString());
