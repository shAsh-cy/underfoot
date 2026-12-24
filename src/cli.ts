import { runCli } from './cli-run.ts';
import { createServices } from './services.ts';

process.exitCode = await runCli(process.argv.slice(2), createServices({ cache: true }));
