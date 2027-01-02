import {
  getResponseStatus,
  isConnectionFailure,
  isPermissionFailure,
  isSignInExpired,
} from './errorResponse';

/** Why something couldn't be opened or done, in words for the person who tried. */
export type ActionProblem = { message: string; canTryAgain: boolean };

export function describeActionProblem(error: unknown): ActionProblem {
  if (isConnectionFailure(error)) {
    return {
      message:
        'The connection was lost. Check your internet connection, then try again.',
      canTryAgain: true,
    };
  }
  if (isSignInExpired(error)) {
    return {
      message: 'You’ve been signed out. Load this page again to sign in.',
      canTryAgain: false,
    };
  }
  if (isPermissionFailure(error)) {
    return {
      message:
        'Your account isn’t allowed to do this. Ask a manager of this website for help.',
      canTryAgain: false,
    };
  }
  if (getResponseStatus(error) === 429) {
    return {
      message: 'The website is busy. Wait a minute, then try again.',
      canTryAgain: true,
    };
  }
  return {
    message:
      'Something went wrong on the website’s side. Wait a minute, then try again. If this keeps happening, contact the person who looks after your website.',
    canTryAgain: true,
  };
}

/** Says why a list or a record couldn't be opened. `name` is such as "topics". */
export function describeLoadProblem(
  error: unknown,
  name: string
): ActionProblem {
  return isPermissionFailure(error)
    ? {
        message: `Your account isn’t allowed to see ${name}. Ask a manager of this website for help.`,
        canTryAgain: false,
      }
    : describeActionProblem(error);
}
