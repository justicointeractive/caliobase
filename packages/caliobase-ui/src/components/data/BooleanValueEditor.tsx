import clsx from 'clsx';
import { useId } from 'react';
import { DetailEditorComponent } from './DetailEditorComponent';

export type BooleanValueEditorOptions = {
  /** Says what ticking the box does, such as "Visitors can see this page." */
  description?: string;
};

/** A tick box for a yes or no value. */
export const BooleanValueEditor: DetailEditorComponent<
  boolean | null,
  BooleanValueEditorOptions
> = ({ value, field, isValid, describedBy, onChange, options }) => (
  <YesNoInput
    key={field.property}
    label={field.label}
    description={options?.description}
    checked={value === true}
    onChange={onChange}
    isValid={isValid}
    describedBy={describedBy}
    readOnly={field.readOnly}
  />
);

function YesNoInput(props: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  isValid: boolean;
  describedBy?: string;
  readOnly: boolean;
}) {
  const inputId = useId();
  const descriptionId = useId();

  return (
    <div
      className={clsx(
        // The box lies above its label, but not above the page's header.
        'relative isolate flex items-start gap-3 rounded border p-3',
        'focus-within:ring-2 focus-within:ring-indigo-600',
        props.readOnly ? 'bg-gray-100' : 'bg-gray-50 hover:bg-indigo-50',
        !props.isValid && 'border-red-500 bg-red-50'
      )}
    >
      <input
        id={inputId}
        type="checkbox"
        className="relative z-10 mt-0.5 h-5 w-5 shrink-0 accent-indigo-600 outline-none"
        checked={props.checked}
        disabled={props.readOnly}
        aria-invalid={!props.isValid || undefined}
        aria-describedby={
          clsx(props.description && descriptionId, props.describedBy) ||
          undefined
        }
        onChange={(e) => props.onChange(e.target.checked)}
      />
      <div>
        {/* The label covers the whole box, so a tap anywhere works. */}
        <label
          htmlFor={inputId}
          className={clsx(
            'font-bold text-gray-700 after:absolute after:inset-0',
            !props.readOnly && 'after:cursor-pointer'
          )}
        >
          {props.label}
        </label>
        {props.description && (
          <p id={descriptionId} className="text-sm text-gray-600">
            {props.description}
          </p>
        )}
      </div>
    </div>
  );
}
