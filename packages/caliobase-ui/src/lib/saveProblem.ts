import {
  getResponseMessages,
  getResponseStatus,
  isConnectionFailure,
  isPermissionFailure,
  isSignInExpired,
} from './errorResponse';
import { ContentField } from './types';
import { explainValidationMessage } from './validationMessages';

export type FieldMessages = Readonly<Record<string, readonly string[]>>;

/** Why a save failed, in words for the person who pressed Save. */
export type SaveProblem = {
  title: string;
  message: string;
  /** Messages to show beside a field, by the field's property. */
  fields?: FieldMessages;
  /** Messages that don't belong to one of the fields on the screen. */
  details?: readonly string[];
  action?: 'sign-in' | 'show-latest';
  /** True when nothing is wrong any more, but the save still has to be made. */
  isResolved?: boolean;
};

/** One or more fields can't be saved yet, and the messages say why. */
export class FieldSaveError extends Error {
  constructor(readonly fields: FieldMessages, readonly cause?: unknown) {
    super('some fields could not be saved');
    this.name = 'FieldSaveError';
  }
}

/** The stored record changed or was deleted after this copy was opened. */
export class RecordConflictError extends Error {
  constructor(readonly reason: 'changed' | 'deleted') {
    super(`the record was ${reason} after it was opened`);
    this.name = 'RecordConflictError';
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
): SaveProblem {
  if (error instanceof FieldSaveError) {
    return {
      title: notSaved,
      message: 'Fix this, then save again.',
      fields: error.fields,
    };
  }

  if (error instanceof RecordConflictError) {
    const name = recordName.toLowerCase();
    return error.reason === 'deleted'
      ? {
          title: notSaved,
          message: `This ${name} was deleted after you opened it. Copy anything you want to keep before you leave this page.`,
        }
      : {
          title: notSaved,
          message: `This ${name} was changed after you opened it. ${textKept} Open the latest version to compare, and add your changes there.`,
          action: 'show-latest',
        };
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
    };
  }

  if (isPermissionFailure(error)) {
    return {
      title: notSaved,
      message: `Your account isn’t allowed to make this change. ${textKept} Ask a manager of this website for help.`,
    };
  }

  switch (getResponseStatus(error)) {
    case 400:
    case 422:
      return describeValidation(getResponseMessages(error), fields, item);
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
): SaveProblem {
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
