import { get } from 'lodash';
import { Fragment, useId, useState } from 'react';
import { useUserContext } from '../context';
import { ContentField } from '../lib';
import { FieldMessages } from '../lib/recordProblem';

export function Fieldset<T extends Record<string, unknown>>(props: {
  fields: ContentField<any, any, any>[];
  item: T;
  onChange: (value: T) => void;
  errors?: FieldMessages;
}) {
  return (
    <Fragment>
      {props.fields.map((f) => (
        <Field<T>
          key={f.property}
          field={f}
          item={props.item}
          onChange={props.onChange}
          errors={props.errors?.[f.property]}
        />
      ))}
    </Fragment>
  );
}

function Field<T extends Record<string, unknown>>({
  field,
  item,
  onChange,
  errors = [],
}: {
  field: ContentField<any, any, any>;
  item: T;
  onChange: (value: T) => void;
  errors?: readonly string[];
}) {
  const [validationErrors, setValidationErrors] = useState<
    { message: string }[] | null
  >(null);

  const userContext = useUserContext();
  const messagesId = useId();

  // The site's own message is more specific than one from the server.
  const messages = validationErrors?.length
    ? validationErrors.map(({ message }) => message)
    : errors;
  const isValid = messages.length === 0;

  return (
    <div key={field.property} className="relative" data-field={field.property}>
      {field.editor?.({
        field: field,
        item: item,
        value: get(item, field.property),
        isValid,
        describedBy: isValid ? undefined : messagesId,
        onChange: (e) => {
          onChange({ ...item, [field.property]: e });
          field
            .validator?.(e, item, userContext)
            .then((result) => {
              setValidationErrors(result);
            })
            .catch((error) => {
              setValidationErrors([{ message: error.message }]);
            });
        },
        options: field.editorOptions,
        readOnly: field.readOnly,
      })}
      {!isValid && (
        <div id={messagesId} className="pt-1 text-sm font-bold text-red-700">
          {messages.map((message) => (
            <div key={message}>{message}</div>
          ))}
        </div>
      )}
    </div>
  );
}
