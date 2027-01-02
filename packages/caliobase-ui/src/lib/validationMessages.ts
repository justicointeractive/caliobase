import { findRefusedField } from './refusedFields';
import { ContentField } from './types';

/** Rewrites class-validator's default messages for people who aren't technical. */
const explanations: [RegExp, (...values: string[]) => string][] = [
  [
    /^(should not be (empty|null)|must be defined|should be defined)/,
    () => 'Fill this in.',
  ],
  [
    /^must be longer than or equal to (\d+) and shorter than or equal to (\d+) characters/,
    (min, max) => `Use ${min} to ${max} characters.`,
  ],
  [
    /^must be longer than or equal to (\d+) characters/,
    (min) => `Use at least ${min} characters.`,
  ],
  [
    /^must be shorter than or equal to (\d+) characters/,
    (max) => `Use ${max} characters or fewer.`,
  ],
  [/^must not be less than (.+)$/, (min) => `Enter ${min} or more.`],
  [/^must not be greater than (.+)$/, (max) => `Enter ${max} or less.`],
  [/^must be an integer/, () => 'Enter a whole number.'],
  [/^must be a number/, () => 'Enter a number.'],
  [/^must be an email/, () => 'Enter an email address, like name@example.com.'],
  [/^must be a URL/, () => 'Enter a web address, like https://example.com.'],
  [
    /^must be a (valid ISO 8601 date string|Date instance)/,
    () => 'Choose a date.',
  ],
  [
    /^must be a valid representation of military time/,
    () => 'Enter a time, like 10:30 AM.',
  ],
  [/^must be a boolean/, () => 'Choose yes or no.'],
  [/^must be one of the following/, () => 'Choose one of the options.'],
  [/^must be a string/, () => 'Enter some text.'],
  [/regular expression$/, () => 'This isn’t in the right format.'],
];

/**
 * Finds the field that a validation message is about. NestJS starts each
 * message with the property's name.
 */
export function explainValidationMessage(
  message: string,
  fields: readonly ContentField[],
  item: Record<string, unknown>
): { property?: string; text: string } {
  const field = fields.find(
    ({ property }) =>
      message.startsWith(`${property} `) || message.startsWith(`${property}.`)
  );
  if (!field) {
    return explainRefusal(message, fields) ?? { text: message };
  }

  const { property, label } = field;
  if (isEmpty(item[property])) {
    return { property, text: 'Fill this in.' };
  }

  const rest = message.slice(property.length).trim();
  for (const [pattern, explain] of explanations) {
    const match = pattern.exec(rest);
    if (match) {
      return { property, text: explain(...match.slice(1)) };
    }
  }
  return { property, text: `${label} ${rest}` };
}

/** Caliobase's own refusals, which put the field's name in quotes. */
function explainRefusal(message: string, fields: readonly ContentField[]) {
  const text = message.includes('is the key of the record')
    ? 'This can’t be changed after it’s saved for the first time.'
    : message.includes('a record that is already saved')
    ? 'Choose something that’s already saved.'
    : undefined;
  return text && { property: findRefusedField(message, fields), text };
}

function isEmpty(value: unknown) {
  return value == null || value === '';
}
