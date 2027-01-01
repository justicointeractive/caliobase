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
  private readonly listeners = new Set<() => void>();
  private isDiscarded = false;

  addFormControl(control: FormControl) {
    this.controls.add(control);
    this.notifyChanged();

    return () => {
      this.controls.delete(control);
      this.notifyChanged();
    };
  }

  /** Runs `listener` whenever the answer of `hasChanges` may be different. */
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  /** A control calls this when its own `hasChanges` may be different. */
  notifyChanged() {
    this.listeners.forEach((listener) => listener());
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
