import { FieldMessages } from './recordProblem';
import { ContentField } from './types';

/**
 * Caliobase's refusals put names in quotes, such as `'image.author' does not
 * match a record in this organization`. This finds the field that one is about.
 */
export function findRefusedField(
  message: string,
  fields: readonly ContentField[]
) {
  const names = Array.from(message.matchAll(/'([^'.]+)[^']*'/g), ([, n]) => n);
  return fields.find(({ property }) => names.includes(property))?.property;
}

export function messageForRefusedFields(
  messages: readonly string[],
  fields: readonly ContentField[],
  text: string
): FieldMessages {
  return Object.fromEntries(
    messages.flatMap((message) => {
      const property = findRefusedField(message, fields);
      return property == null ? [] : [[property, [text]]];
    })
  );
}
