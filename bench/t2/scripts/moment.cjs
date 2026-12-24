const moment = require('moment');

const day = moment('2013-02-08 09:30', 'YYYY-MM-DD HH:mm');
console.log(day.format('dddd, MMMM Do YYYY, h:mm:ss a'), day.isValid());
console.log(day.clone().add(7, 'days').subtract(1, 'months').startOf('week').toISOString());
console.log(moment.duration(90, 'minutes').humanize(), day.from(moment('2013-02-01')));
console.log(moment('2010-10-20').isBefore('2010-10-21'), day.diff(moment('2012-01-01'), 'months'));
