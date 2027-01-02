import { ICaliobaseObjectStorageObject } from '../../lib/types';
import { FileUpload } from '../FileUpload';
import { DetailEditorComponent } from './DetailEditorComponent';

export type FileValueEditorOptions = {
  /** File types to allow, as in `<input accept>`. Any file when left out. */
  accept?: string;
  /** What to call an allowed file in messages, such as "PDF". */
  fileTypeName?: string;
};

/** A file such as a PDF, linked to an `ObjectStorageObject`. */
export const FileValueEditor: DetailEditorComponent<
  ICaliobaseObjectStorageObject | null,
  FileValueEditorOptions
> = ({ value, field, isValid, describedBy, onChange, options }) => (
  <FileUpload
    key={field.property}
    field={field}
    file={value}
    onChange={onChange}
    isValid={isValid}
    describedBy={describedBy}
    {...options}
  />
);
