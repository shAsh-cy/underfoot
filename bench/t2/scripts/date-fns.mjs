import { addDays, compareAsc, differenceInMonths, format, formatDistance, parse, startOfWeek } from 'date-fns';

const day = new Date(2014, 1, 11, 10, 30);
console.log(format(day, "yyyy-MM-dd 'at' HH:mm, EEEE do"), addDays(day, 10).getDate());
console.log([new Date(1995, 6, 2), new Date(1987, 1, 11)].sort(compareAsc)[0].getFullYear());
console.log(formatDistance(new Date(2014, 6, 2), new Date(2015, 0, 1), { addSuffix: true }));
console.log(parse('02/11/2014', 'MM/dd/yyyy', new Date()).getMonth());
console.log(differenceInMonths(new Date(2014, 8, 1), new Date(2014, 0, 31)), startOfWeek(day).getDay());
