import path from 'path';
import { LiteParse, models } from '@llamaindex/liteparse';
import { UPLOADS_DIR } from './store';

const parser = new LiteParse({ ocrBackend: 'ocria-nano', maxPages: 5 });

// Download the model if it is missing, so no build step or Render setting is needed.
let ready: Promise<unknown> | undefined;
function ensureModels(): Promise<unknown> {
  ready ??= Promise.resolve(models.pull('ocria-nano')).catch((err) => {
    ready = undefined; // try again on the next upload
    throw err;
  });
  return ready;
}
ensureModels().catch((err) => console.warn('[ocr] model download failed:', err));

// One parse at a time, to limit memory use on small instances.
let queue: Promise<unknown> = Promise.resolve();

/** Returns the extracted text, or null if OCR fails or takes too long. */
export async function extractUploadText(uploadUrl: string): Promise<string | null> {
  const filePath = path.join(UPLOADS_DIR, path.basename(uploadUrl));
  const job = queue.then(ensureModels).then(() => parser.parse(filePath));
  queue = job.catch(() => undefined);

  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('OCR timed out')), 30_000);
    });
    const { text } = await Promise.race([job, timeout]);
    return text.trim().slice(0, 4000) || null;
  } catch (err) {
    console.warn('[ocr] failed:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
