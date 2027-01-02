import clsx from 'clsx';
import { ComponentProps, createElement, useId } from 'react';
import { LabeledInput } from './LabeledInput';

/** Browsers show something in these when they are empty, such as `mm/dd/yyyy`. */
const typesThatAlwaysShowSomething = [
  'color',
  'date',
  'datetime-local',
  'file',
  'month',
  'range',
  'time',
  'week',
];

/** Too low otherwise, because they have no line of text. */
const typesWithoutText = ['color', 'range'];

function createTextInput<T extends 'input' | 'textarea'>(
  as: T,
  componentProps?: ComponentProps<T>
) {
  return function TextInput({
    label,
    placeholder,
    isValid,
    ...props
  }: {
    label: string;
    isValid?: boolean;
  } & ComponentProps<T>) {
    const generatedId = useId();
    const inputId = props.id ?? generatedId;
    const type = 'type' in props ? String(props.type) : 'text';

    return (
      <LabeledInput
        value={props.value}
        label={label}
        placeholder={placeholder}
        isValid={isValid}
        alwaysShowsSomething={typesThatAlwaysShowSomething.includes(type)}
        inputId={inputId}
      >
        {createElement(as, {
          ...componentProps,
          ...props,
          id: inputId,
          'aria-invalid': isValid === false || undefined,
          className: clsx(
            componentProps?.className,
            props?.className,
            'w-full min-w-0 bg-transparent p-2 pt-4 pb-1',
            'outline-none',
            typesWithoutText.includes(type) && 'h-12'
          ),
        })}
      </LabeledInput>
    );
  };
}

export const TitleTextInput = createTextInput('input', {
  className: 'text-[1.5rem] font-bold',
});
export const TextInput = createTextInput('input');
export const TextareaInput = createTextInput('textarea');
