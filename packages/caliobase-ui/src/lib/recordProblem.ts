import {
  getResponseMessages,
  getResponseStatus,
  isConnectionFailure,
  isPermissionFailure,
  isSignInExpired,
} from './errorResponse';
import { messageForRefusedFields } from './refusedFields';
import { ContentField } from './types';
import { explainValidationMessage } from './validationMessages';

export type FieldMessages = Readonly<Record<string, readonly string[]>>;

/** Why a save or delete failed, in words for the person who tried it. */
export type RecordProblem = {
  title: string;
  message: string;
  /** Messages to show beside a field, by the field's property. */
  fields?: FieldMessages;
  /** Messages that don't belong to one of the fields on the screen. */
  details?: readonly string[];
  action?: 'sign-in' | 'show-latest';
  /** What to do once the person has signed in again. */
  afterSignIn?: string;
  /** True when nothing is wrong any more, but the person still has to act. */
  isResolved?: boolean;
};

/** One or more fields can't be saved yet, and the messages say why. */
export class FieldSaveError extends Error {
  constructor(readonly fields: FieldMessages, readonly cause?: unknown) {
    super('some fields could not be saved');
    this.name = 'FieldSaveError';
  }
}

/** The API left the stored record as it was, rather than failing. */
export class RecordRefusedError extends Error {
  constructor(readonly reason: 'changed' | 'deleted' | 'not-allowed') {
    super(`the record could not be changed: ${reason}`);
    this.name = 'RecordRefusedError';
  }
}

const notSaved = 'Your changes weren’t saved';
const textKept = 'Everything you typed is still here.';

export function describeSaveProblem(
  error: unknown,
  {
    fields,
    item,
    recordName,
  }: {
    fields: readonly ContentField[];
    item: Record<string, unknown>;
    recordName: string;
  }
): RecordProblem {
  if (error instanceof FieldSaveError) {
    return {
      title: notSaved,
      message: 'Fix this, then save again.',
      fields: error.fields,
    };
  }

  const notAllowed: RecordProblem = {
    title: notSaved,
    message: `Your account isn’t allowed to make this change. ${textKept} Ask a manager of this website for help.`,
  };

  if (error instanceof RecordRefusedError) {
    const name = recordName.toLowerCase();
    switch (error.reason) {
      case 'deleted':
        return {
          title: notSaved,
          message: `This ${name} was deleted after you opened it. Copy anything you want to keep before you leave this page.`,
        };
      case 'changed':
        return {
          title: notSaved,
          message: `This ${name} was changed after you opened it. ${textKept} Open the latest version to compare, and add your changes there.`,
          action: 'show-latest',
        };
      case 'not-allowed':
        return notAllowed;
    }
  }

  if (isConnectionFailure(error)) {
    return {
      title: 'Your changes may not have been saved',
      message: `The connection was lost. ${textKept} Check your internet connection, then save again.`,
    };
  }

  if (isSignInExpired(error)) {
    return {
      title: notSaved,
      message: `You’ve been signed out. ${textKept} Sign in again, then save.`,
      action: 'sign-in',
      afterSignIn: 'Save now to keep your changes.',
    };
  }

  const messages = getResponseMessages(error);

  if (isPermissionFailure(error)) {
    return {
      ...notAllowed,
      fields: messageForRefusedFields(
        messages,
        fields,
        'Your account can’t change what’s here.'
      ),
    };
  }

  switch (getResponseStatus(error)) {
    case 400:
    case 422:
      return describeValidation(messages, fields, item);
    case 404:
      return {
        title: notSaved,
        message: `Something that this ${recordName.toLowerCase()} links to can’t be found any more. ${textKept} Choose something else there, then save again.`,
        fields: messageForRefusedFields(
          messages,
          fields,
          'This can’t be found any more. Choose something else.'
        ),
      };
    case 409:
      return messages.some((message) => message.includes('too often'))
        ? {
            title: notSaved,
            message: `Other people are changing this ${recordName.toLowerCase()} right now. ${textKept} Wait a minute, then save again.`,
          }
        : {
            title: notSaved,
            message: `Something here has to be different from every other ${recordName.toLowerCase()}, such as a name or a web address, and it’s already used. ${textKept} Change it, then save again.`,
          };
    case 413:
      return {
        title: notSaved,
        message: `There’s too much here to save at once. ${textKept} Try a smaller picture or file.`,
      };
    case 429:
      return {
        title: notSaved,
        message: `The website is busy. ${textKept} Wait a minute, then save again.`,
      };
    default:
      return {
        title: notSaved,
        message: `Something went wrong on the website’s side. ${textKept} Wait a minute, then save again. If this keeps happening, contact the person who looks after your website.`,
      };
  }
}

function describeValidation(
  messages: readonly string[],
  fields: readonly ContentField[],
  item: Record<string, unknown>
): RecordProblem {
  const byField = new Map<string, Set<string>>();
  const details = new Set<string>();

  for (const message of messages) {
    const { property, text } = explainValidationMessage(message, fields, item);
    if (property == null) {
      details.add(text);
    } else {
      byField.set(property, (byField.get(property) ?? new Set()).add(text));
    }
  }

  return {
    title: notSaved,
    message: 'Fix this, then save again.',
    fields: Object.fromEntries(
      Array.from(byField, ([property, texts]) => [property, [...texts]])
    ),
    details: [...details],
  };
}
