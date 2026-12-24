import { runAction } from './action-run.ts';
import { createServices } from './services.ts';

process.exitCode = await runAction(process.env, createServices({ cache: false }));
