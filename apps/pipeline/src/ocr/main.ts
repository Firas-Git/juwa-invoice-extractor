import { reportOcrFailure, runOcrCli } from './ocr-cli.js';

await runOcrCli(process.argv.slice(2)).catch(reportOcrFailure);
