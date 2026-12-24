import wrapAnsi from 'wrap-ansi';

const input = 'The quick brown \u001B[31mfox jumped over \u001B[39mthe lazy dog';
console.log(wrapAnsi(input, 20));
console.log(wrapAnsi('supercalifragilistic word', 8, { hard: true, trim: false }));
console.log(wrapAnsi('one two\nthree', 5, { wordWrap: false }));
