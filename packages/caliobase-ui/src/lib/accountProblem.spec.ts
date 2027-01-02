import { describeAccountProblem, NotMemberError } from './accountProblem';
import { CancelationError } from './CancelationError';
import { defaultFieldValues } from './commonFields';

const refused = (status: number, ...message: string[]) => ({
  status,
  error: {
    statusCode: status,
    message: message.length > 1 ? message : message[0],
  },
});

const profileFields = [
  {
    ...defaultFieldValues,
    property: 'firstName',
    label: 'First Name',
    defaultValue: () => '',
  },
];

describe('describeAccountProblem', () => {
  it.each([
    [refused(401, 'passwords do not match'), 'email or password isn’t right'],
    [refused(401, 'User already exists'), 'already an account with this email'],
    [
      refused(401, `user 'user_1' is not a member of organization 'org_1'`),
      'isn’t part of this website',
    ],
    [new NotMemberError(), 'isn’t part of this website'],
    [refused(403, 'social sign-in is turned off'), 'isn’t set up'],
    [refused(403, 'one-time codes are turned off'), 'isn’t set up'],
    [
      refused(
        403,
        `'https://admin.example' is not allowed to sign people in here. Whoever runs it can add it to socialSignInOrigins in the Caliobase configuration.`
      ),
      'isn’t set up',
    ],
    [refused(403, 'creating organizations is turned off'), 'an invitation'],
    [
      refused(
        400,
        'email must be a string',
        'profile.firstName must be a string'
      ),
      'Check your email address and first name, then try again.',
    ],
    [refused(404, 'Not Found'), 'This invitation has expired'],
    [refused(429, 'Too many authentication attempts.'), 'Too many tries'],
    [new CancelationError('window closed'), 'window was closed'],
    [new Error('Access was denied by the service'), 'denied by the service'],
    [new TypeError('Failed to fetch'), 'The connection was lost.'],
    [refused(500, 'Internal server error'), 'on the website’s side'],
  ])('explains %j', (error, text) => {
    expect(describeAccountProblem(error, profileFields)).toContain(text);
  });

  it('never shows a programming error', () => {
    const error = new TypeError(
      "Cannot read properties of undefined (reading '0')"
    );
    expect(describeAccountProblem(error)).not.toContain('undefined');
  });
});
