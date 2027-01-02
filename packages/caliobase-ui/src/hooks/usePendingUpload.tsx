import { useEffect, useState } from 'react';
import { useLatestValueRef } from 'use-async-effect-state';
import { useFormContext } from '../components/data/FormContext';
import { ContentField } from '../lib';
import {
  isConnectionFailure,
  isPermissionFailure,
  isSignInExpired,
} from '../lib/errorResponse';
import { FieldSaveError } from '../lib/recordProblem';

/**
 * Holds a chosen file and uploads it when the record is saved. If the save then
 * fails, the next one uses the same upload again.
 */
export function usePendingUpload(
  field: ContentField,
  upload: (file: File) => Promise<unknown>
) {
  const formContext = useFormContext();
  const uploadRef = useLatestValueRef(upload);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  useEffect(() => {
    if (pendingFile == null) {
      return undefined;
    }

    let uploaded: Promise<unknown> | undefined;
    let isSaved = false;

    return formContext.addFormControl({
      field,
      onBeforeSave: async (item, { property }) => {
        uploaded ??= uploadRef.current(pendingFile);
        try {
          return { ...item, [property]: await uploaded };
        } catch (error) {
          uploaded = undefined;
          throw isSignInExpired(error)
            ? error
            : new FieldSaveError(
                { [property]: [describeUploadFailure(error)] },
                error
              );
        }
      },
      hasChanges: () => !isSaved,
      onSaved: () => {
        isSaved = true;
        setPendingFile(null);
      },
    });
  }, [field, formContext, pendingFile, uploadRef]);

  return [pendingFile, setPendingFile] as const;
}

function describeUploadFailure(error: unknown) {
  if (isPermissionFailure(error)) {
    return 'Your account isn’t allowed to add files. Ask a manager of this website for help.';
  }
  return isConnectionFailure(error)
    ? 'This couldn’t be uploaded. Check your internet connection, then save again.'
    : 'This couldn’t be uploaded. Save again, or choose a different file.';
}
