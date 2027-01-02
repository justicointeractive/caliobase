import { CancelationError } from './CancelationError';
import {
  getResponseMessages,
  getResponseStatus,
  isConnectionFailure,
} from './errorResponse';
import { describeActionProblem } from './loadProblem';
import { ContentField } from './types';

/** The person has an account, but not on this website. */
export class NotMemberError extends Error {
  constructor() {
    super('the account is not a member of an organization');
    this.name = 'NotMemberError';
  }
}

export function isWrongPassword(error: unknown) {
  return getResponseMessages(error).some((message) =>
    /^password|passwords do not match/.test(message)
  );
}

/** What Caliobase says, and what that means to the person who signs in. */
const explanations: [RegExp, string][] = [
  [
    /passwords do not match/,
    'That email or password isn’t right. Check both, then try again.',
  ],
  [
    /already exists/,
    'There’s already an account with this email address. Log in with it instead.',
  ],
  [
    /is not a member|not allowed to join/,
    'Your account isn’t part of this website. Ask a manager of this website for an invitation.',
  ],
  [
    /creating organizations is turned off/,
    'You need an invitation to make an account here. Ask a manager of this website for one.',
  ],
  [
    /turned off|no provider registered|not allowed to sign people in/,
    'This way of signing in isn’t set up for this website. Use another way, or contact the person who looks after your website.',
  ],
];

/** Says why signing in, making an account or using an invitation failed. */
export function describeAccountProblem(
  error: unknown,
  profileFields: readonly ContentField[] = []
): string {
  if (error instanceof CancelationError) {
    return 'The sign-in window was closed. Try again.';
  }
  if (error instanceof NotMemberError) {
    return explanations[2][1];
  }

  const messages = getResponseMessages(error);
  for (const [pattern, text] of explanations) {
    if (messages.some((message) => pattern.test(message))) {
      return text;
    }
  }

  switch (getResponseStatus(error)) {
    case undefined:
      // Such as a refusal from the sign-in service, which has its own words.
      return !isConnectionFailure(error) &&
        error instanceof Error &&
        error.constructor === Error
        ? error.message
        : describeActionProblem(error).message;
    case 400:
      return describeMissing(messages, profileFields);
    case 401:
    case 403:
      return 'Signing in didn’t work. Try again.';
    case 404:
      return 'This invitation has expired or was already used. Ask for a new one.';
    case 409:
      return 'Your account is already part of this website. Log in with it instead.';
    case 429:
      return 'Too many tries. Wait a few minutes, then try again.';
    default:
      return describeActionProblem(error).message;
  }
}

/** Names the fields that the messages are about, such as `email must be a string`. */
function describeMissing(
  messages: readonly string[],
  profileFields: readonly ContentField[]
) {
  const names = [
    ['email', 'your email address'],
    ['password', 'your password'],
    ...profileFields.map(({ property, label }) => [
      property,
      label.toLowerCase(),
    ]),
  ]
    .filter(([property]) =>
      messages.some((message) =>
        message.split(' ')[0].split('.').includes(property)
      )
    )
    .map(([, name]) => name);

  return names.length > 0
    ? `Check ${names.join(' and ')}, then try again.`
    : 'Check what you filled in, then try again.';
}
