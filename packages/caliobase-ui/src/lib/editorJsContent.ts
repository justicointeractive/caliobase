import type { OutputData } from '@editorjs/editorjs';
import { isRecord } from './errorResponse';

export function isEditorJsOutput(value: unknown): value is OutputData {
  return isRecord(value) && Array.isArray(value['blocks']);
}

/** What the person wrote, without block ids and the time it was saved. */
export function getEditorJsContent({ blocks }: OutputData) {
  return blocks.map(({ type, data, tunes }) => ({ type, data, tunes }));
}
