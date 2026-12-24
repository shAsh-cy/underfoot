const { Command, Option } = require('commander');

const program = new Command();
program.name('string-util').description('Some string utilities').version('0.8.0');
program
  .command('split')
  .argument('<string>', 'string to split')
  .addOption(new Option('-s, --separator <char>', 'separator character').default(','))
  .option('--first', 'display just the first substring')
  .action((text, options) => console.log(text.split(options.separator, options.first ? 1 : undefined)));
program.parse(['split', '-s', '/', '--first', 'a/b/c'], { from: 'user' });
console.log(program.helpInformation());
