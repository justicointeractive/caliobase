import { ImageTableCell } from '../components/data/ImageTableCell';
import { SlugValueEditor } from '../components/data/SlugValueEditor';
import { ContentField } from './types';

/**
 * Chooses what a list shows for each record on a phone: its name, and the one
 * or two facts that matter. `tableCell.onPhone` overrides the choice.
 */
export function getPhoneColumns(fields: readonly ContentField[]): {
  name?: ContentField;
  details: ContentField[];
} {
  const columns = fields.filter(
    ({ tableCell }) => tableCell?.component && tableCell.onPhone !== 'hidden'
  );
  const marked = (place: 'name' | 'detail') =>
    columns.filter(({ tableCell }) => tableCell?.onPhone === place);

  const unmarked = columns.filter(({ tableCell }) => !tableCell?.onPhone);
  const readable = unmarked.filter(
    ({ property, tableCell }) =>
      property !== 'id' && tableCell?.component !== ImageTableCell
  );

  const name = marked('name')[0] ?? readable[0] ?? unmarked[0];
  const details = marked('detail');

  return {
    name,
    details:
      details.length > 0
        ? details
        : readable
            .filter(
              (field) => field !== name && field.editor !== SlugValueEditor
            )
            .slice(0, 2),
  };
}
