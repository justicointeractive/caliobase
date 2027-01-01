import { ComponentProps } from 'react';
import { TextInput } from '../TextInput';
import { DetailEditorComponent } from './DetailEditorComponent';

/**
 * A time of day with no date or time zone, such as when a service starts.
 * Stores 24-hour `HH:mm` text. Also reads the `HH:mm:ss` that a database `time`
 * column returns.
 */
export const TimeValueEditor: DetailEditorComponent<
  string | null,
  ComponentProps<'input'>
> = ({ value, field, isValid, describedBy, onChange, options }) => (
  <TextInput
    key={field.property}
    label={field.label}
    required={field.required}
    type="time"
    value={value?.slice(0, 5) ?? ''}
    onChange={(e) => onChange(e.target.value || null)}
    isValid={isValid}
    aria-describedby={describedBy}
    readOnly={field.readOnly}
    {...options}
  />
);
