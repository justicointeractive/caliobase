import { isEqual, isEqualWith } from 'lodash';
import { getEditorJsContent, isEditorJsOutput } from './editorJsContent';
import { isRecord } from './errorResponse';

/**
 * Compares two field values as a person would. An empty text box is the same as
 * no value, two copies of a linked record are the same record, and saving a
 * page again without a change leaves the same page.
 */
export function isSameValue(a: unknown, b: unknown) {
  return isEqualWith(a ?? '', b ?? '', (left: unknown, right: unknown) => {
    if (isEditorJsOutput(left) && isEditorJsOutput(right)) {
      return isEqual(getEditorJsContent(left), getEditorJsContent(right));
    }
    if (hasId(left) && hasId(right)) {
      return left.id === right.id;
    }
    return undefined;
  });
}

function hasId(value: unknown): value is { id: unknown } {
  return isRecord(value) && value['id'] != null;
}
