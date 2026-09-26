import { OcrError } from '../ocr/ocr-error.js';
import { ExtractionError } from '../extraction/extraction-error.js';

export type Delay = (milliseconds: number) => Promise<void>;
export const delay: Delay = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function withRetry<T>(
  execute: () => Promise<T>,
  wait: Delay = delay,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await execute();
    } catch (error: unknown) {
      const retryable =
        (error instanceof OcrError || error instanceof ExtractionError) &&
        error.retryable;
      if (!retryable || attempt === 2) throw error;
      await wait(500 * 2 ** attempt);
    }
  }
}
