import { get } from 'lodash';
import { createElement } from 'react';
import { ContentField } from '../../lib';
import { asserted } from '../../lib/assert';

/** Shows one field of a record with the component its column is set to use. */
export function TableCell({
  field,
  item,
}: {
  field: ContentField;
  item: object;
}) {
  return createElement(asserted(field.tableCell?.component), {
    value: get(item, field.property),
    field,
    item,
    options: field.tableCell?.options ?? {},
  });
}
