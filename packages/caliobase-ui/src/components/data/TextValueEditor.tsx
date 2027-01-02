import { ComponentProps } from 'react';
import { TextInput } from '../TextInput';
import { DetailEditorComponent } from './DetailEditorComponent';

export const TextValueEditor: DetailEditorComponent<
  string,
  ComponentProps<'input'>
> = ({ value, field, isValid, describedBy, onChange, options }) => (
  <TextInput
    key={field.property}
    label={field.label}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    isValid={isValid}
    aria-describedby={describedBy}
    readOnly={field.readOnly}
    {...options}
  />
);
