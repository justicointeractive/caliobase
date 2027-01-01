import {
  getResponseStatus,
  isConnectionFailure,
  isPermissionFailure,
  isSignInExpired,
} from './errorResponse';
import { RecordProblem, RecordRefusedError } from './recordProblem';

/** Says why a record wasn't deleted, for the person who pressed Delete. */
export function describeDeleteProblem(
  error: unknown,
  recordName: string
): RecordProblem {
  const name = recordName.toLowerCase();
  const title = `This ${name} wasn’t deleted`;

  const notAllowed: RecordProblem = {
    title,
    message:
      'Your account isn’t allowed to delete it. Ask a manager of this website for help.',
  };

  if (error instanceof RecordRefusedError) {
    switch (error.reason) {
      case 'deleted':
        return alreadyDeleted(name);
      case 'changed':
        return {
          title,
          message:
            'Someone changed it after you opened it. Look at the latest version before you decide to delete it.',
          action: 'show-latest',
        };
      case 'not-allowed':
        return notAllowed;
    }
  }

  if (isConnectionFailure(error)) {
    return {
      title: `This ${name} may not have been deleted`,
      message:
        'The connection was lost. Check your internet connection, then delete it again.',
    };
  }

  if (isSignInExpired(error)) {
    return {
      title,
      message: 'You’ve been signed out. Sign in again, then delete it.',
      action: 'sign-in',
      afterSignIn: `This ${name} hasn’t been deleted yet. Press Delete again if you still want to.`,
    };
  }

  if (isPermissionFailure(error)) {
    return notAllowed;
  }

  switch (getResponseStatus(error)) {
    case 404:
      return alreadyDeleted(name);
    case 409:
      return {
        title,
        message:
          'Something else on this website still uses it. Remove it from there first, then delete it.',
      };
    case 429:
      return {
        title,
        message: 'The website is busy. Wait a minute, then delete it again.',
      };
    default:
      return {
        title,
        message:
          'Something went wrong on the website’s side. Wait a minute, then delete it again. If this keeps happening, contact the person who looks after your website.',
      };
  }
}

function alreadyDeleted(name: string): RecordProblem {
  return {
    title: `This ${name} was already deleted`,
    message:
      'There’s nothing left to delete. Copy anything you want to keep before you leave this page.',
  };
}
