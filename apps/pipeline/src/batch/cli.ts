import { resolve } from 'node:path';
import { repositoryRoot } from '../config/environment.js';
import {
  processInvoiceFolder,
  type PipelineDependencies,
} from './process-folder.js';
import { BatchError } from './processing-error.js';

export async function runPipelineCli(
  args: string[],
  dependencies: Partial<PipelineDependencies> = {},
  outputFile = resolve(repositoryRoot, 'results/invoices.json'),
): Promise<number> {
  try {
    if (args.length !== 1 || !args[0]?.trim()) {
      throw new BatchError(
        'INVALID_ARGUMENTS',
        'Usage : npm run pipeline -- dossier-des-factures',
      );
    }
    const results = await processInvoiceFolder(resolve(args[0]), outputFile, {
      ...dependencies,
      onProgress: (index, total, fileName) =>
        console.log(`[${index}/${total}] ${fileName}`),
    });
    const count = (status: string) =>
      results.filter((result) => result.status === status).length;
    console.log(
      `Total : ${results.length} | success : ${count('success')} | needs_review : ${count('needs_review')} | failed : ${count('failed')}`,
    );
    console.log(`Résultats : ${resolve(outputFile)}`);
    return 0;
  } catch (error: unknown) {
    console.error(
      error instanceof BatchError
        ? `Erreur [${error.code}] : ${error.message}`
        : 'Erreur : le traitement du dossier a échoué.',
    );
    return 1;
  }
}
