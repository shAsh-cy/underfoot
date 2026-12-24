import { DateTime, Duration, Interval } from 'luxon';

const day = DateTime.fromISO('2017-05-15T08:30:00', { zone: 'utc' });
console.log(day.toFormat('yyyy LLL dd, cccc'), day.plus({ months: 1 }).startOf('week').toISO());
console.log(day.setZone('Europe/Paris').toLocaleString(DateTime.DATETIME_MED), day.weekNumber);
console.log(Duration.fromObject({ hours: 2, minutes: 7 }).shiftTo('minutes').toISO());
console.log(Interval.fromDateTimes(day, day.plus({ days: 3 })).splitBy({ days: 1 }).length);
console.log(DateTime.fromFormat('11/02/2014', 'dd/MM/yyyy').diff(DateTime.local(2014, 1, 1), 'days').days);
