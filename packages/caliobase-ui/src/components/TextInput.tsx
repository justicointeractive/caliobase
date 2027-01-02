import clsx from 'clsx';
import { ComponentProps, createElement, useId } from 'react';
import { LabeledInput } from './LabeledInput';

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

    return (
      <LabeledInput
        value={props.value}
        label={label}
        placeholder={placeholder}
        isValid={isValid}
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
            'outline-none'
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
