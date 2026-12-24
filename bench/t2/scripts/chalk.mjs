import chalk, { Chalk } from 'chalk';

console.log(chalk.blue('Hello') + ' World' + chalk.red('!'));
console.log(chalk.blue.bgRed.bold('Hello world!'), chalk.hex('#DEADED').underline('text'));
const custom = new Chalk({ level: 3 });
console.log(custom.rgb(15, 100, 204).inverse('in\nverse'), custom.green(`a ${custom.dim('b')} c`));
