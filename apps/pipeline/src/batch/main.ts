import { runPipelineCli } from './cli.js';

process.exitCode = await runPipelineCli(process.argv.slice(2));
