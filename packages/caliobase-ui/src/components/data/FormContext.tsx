import { createContext, ReactNode, useContext, useMemo } from 'react';
import { ContentField } from '../../lib';

/** A field that keeps its own state until the record is saved. */
export type FormControl = {
  field: ContentField<any, any, any>;
  onBeforeSave: <T>(value: T, field: ContentField<any, any, any>) => Promise<T>;
  hasChanges: () => boolean;
  /** Called once the value from the last `onBeforeSave` has been stored. */
  onSaved: () => void;
};

export class FormContextValue {
  private readonly controls = new Set<FormControl>();
  private isDiscarded = false;

  addFormControl(control: FormControl) {
    this.controls.add(control);

    return () => {
      this.controls.delete(control);
    };
  }

  hasChanges() {
    return (
      !this.isDiscarded &&
      [...this.controls].some((control) => control.hasChanges())
    );
  }

  discardChanges() {
    this.isDiscarded = true;
  }

  async prepareSave<T>(value: T) {
    const controls = [...this.controls];
    for (const control of controls) {
      value = await control.onBeforeSave(value, control.field);
    }
    return {
      value,
      onSaved: () => controls.forEach((control) => control.onSaved()),
    };
  }
}

const FormContext = createContext<FormContextValue | null>(null);

export const FormContextProvider = (props: {
  children: (val: FormContextValue) => ReactNode;
}) => {
  const value = useMemo(() => new FormContextValue(), []);

  return (
    <FormContext.Provider value={value}>
      {props.children(value)}
    </FormContext.Provider>
  );
};

export const useFormContext = () => {
  const formContext = useContext(FormContext);
  if (formContext == null) {
    throw new Error('current control is not inside a form context');
  }
  return formContext;
};
