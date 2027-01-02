import { defaultFieldValues } from './commonFields';
import {
  describeSaveProblem,
  FieldSaveError,
  RecordRefusedError,
} from './recordProblem';
import { ContentField } from './types';

const field = (property: string, label: string): ContentField => ({
  ...defaultFieldValues,
  property,
  label,
  defaultValue: () => null,
});

const context = {
  fields: [field('name', 'Name'), field('email', 'Email address')],
  item: { name: 'Jo', email: 'jo' },
  recordName: 'Staff member',
};

const rejected = (...message: string[]) => ({
  status: 400,
  error: { statusCode: 400, message },
});

const refused = (status: number, message: string) => ({
  status,
  error: { statusCode: status, message },
});

describe('describeSaveProblem', () => {
  it.each([
    [
      'name must be longer than or equal to 3 characters',
      'name',
      'Use at least 3 characters.',
    ],
    [
      'name must be shorter than or equal to 80 characters',
      'name',
      'Use 80 characters or fewer.',
    ],
    [
      'email must be an email',
      'email',
      'Enter an email address, like name@example.com.',
    ],
    [
      'email must be a URL address',
      'email',
      'Enter a web address, like https://example.com.',
    ],
    ['name must be an integer number', 'name', 'Enter a whole number.'],
    ['name must not be less than 1', 'name', 'Enter 1 or more.'],
    [
      'name must be a valid representation of military time in the format HH:MM',
      'name',
      'Enter a time, like 10:30 AM.',
    ],
    [
      'name must match /^[a-z]+$/ regular expression',
      'name',
      'This isn’t in the right format.',
    ],
    [
      'name is already used by another page',
      'name',
      'Name is already used by another page',
    ],
  ])('explains "%s"', (message, property, text) => {
    expect(describeSaveProblem(rejected(message), context).fields).toEqual({
      [property]: [text],
    });
  });

  it('asks once to fill in an empty field, whatever it must be', () => {
    const problem = describeSaveProblem(
      rejected(
        'name should not be empty',
        'name must be longer than or equal to 3 characters',
        'name must be a string'
      ),
      { ...context, item: { name: '' } }
    );
    expect(problem.fields).toEqual({ name: ['Fill this in.'] });
  });

  it('keeps a message that belongs to no field on the screen', () => {
    const problem = describeSaveProblem(
      rejected('Choose a picture or a color.'),
      context
    );
    expect(problem.fields).toEqual({});
    expect(problem.details).toEqual(['Choose a picture or a color.']);
  });

  it('reads the response from a client that rejects with an error', () => {
    const error = Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { message: ['email must be an email'] } },
    });
    expect(describeSaveProblem(error, context).fields).toHaveProperty('email');
  });

  it.each([
    ['Chrome', new TypeError('Failed to fetch')],
    [
      'Firefox',
      new TypeError('NetworkError when attempting to fetch resource.'),
    ],
    ['Safari', new TypeError('Load failed')],
  ])('recognizes a lost connection in %s', (_browser, error) => {
    expect(describeSaveProblem(error, context).message).toContain(
      'The connection was lost.'
    );
  });

  it('tells an expired sign-in from missing permission', () => {
    const expired = { status: 401, error: { message: 'Unauthorized' } };
    const denied = {
      status: 401,
      error: {
        message: "user is not authorized to perform 'update' on 'Page'",
      },
    };
    expect(describeSaveProblem(expired, context).action).toBe('sign-in');
    expect(describeSaveProblem(denied, context).action).toBeUndefined();
    expect(describeSaveProblem(denied, context).message).toContain(
      'isn’t allowed'
    );
  });

  it.each([
    // what Caliobase says about a whole record
    'only members with one of these roles can do this: owner, manager, writer',
    "user is not authorized to perform 'update' on 'Page'",
    "user is not authorized to create this 'Page'",
    "user is not authorized to update this 'Page'",
    "'Page' has no access rule, so nobody can use it",
    'access token supplied is not applicable to this organization context',
  ])('knows that "%s" is not about the sign-in', (message) => {
    const problem = describeSaveProblem(refused(401, message), context);
    expect(problem.action).toBeUndefined();
    expect(problem.message).toContain('isn’t allowed');
    expect(problem.fields).toEqual({});
  });

  it.each([
    [401, "user is not authorized to change 'Email' through 'email'"],
    [401, "user is not authorized to create 'Email' through 'email.domain'"],
    [401, "only staff can name someone else in 'email'"],
    [404, "'email.id' does not match a record in this organization"],
    [400, "'email' can only be a record that is already saved, with its key"],
    [400, "'email' can't be changed, because it is the key of the record"],
  ])('shows a %s beside the field it is about: %s', (status, message) => {
    const problem = describeSaveProblem(refused(status, message), context);
    expect(Object.keys(problem.fields ?? {})).toEqual(['email']);
    expect(JSON.stringify(problem)).not.toMatch(/'|record|organization/);
  });

  it.each([
    "'Page', or a record inside it, has a value that is already used",
    "'Page' already has a record with this key",
  ])('says that a value is already used: %s', (message) => {
    const problem = describeSaveProblem(refused(409, message), context);
    expect(problem.message).toContain('it’s already used');
    expect(problem.message).toContain('Everything you typed is still here.');
  });

  it('says when other people keep changing the record', () => {
    const error = refused(409, 'this record is being changed too often');
    expect(describeSaveProblem(error, context).message).toContain(
      'Other people are changing this staff member'
    );
  });

  it('offers the latest version only while there is one', () => {
    const changed = new RecordRefusedError('changed');
    const deleted = new RecordRefusedError('deleted');
    expect(describeSaveProblem(changed, context).action).toBe('show-latest');
    expect(describeSaveProblem(deleted, context).action).toBeUndefined();
    expect(describeSaveProblem(deleted, context).message).toContain(
      'This staff member was deleted'
    );
  });

  it('says so when the person may not change the record', () => {
    const notAllowed = new RecordRefusedError('not-allowed');
    expect(describeSaveProblem(notAllowed, context).message).toContain(
      'isn’t allowed'
    );
  });

  it('shows the messages of a field that could not be prepared', () => {
    const error = new FieldSaveError({ name: ['Finish this.'] });
    expect(describeSaveProblem(error, context).fields).toEqual({
      name: ['Finish this.'],
    });
  });

  it.each([413, 429, 500, 502, undefined])(
    'never shows technical words for status %s',
    (status) => {
      const error = { status, error: { message: 'ECONNREFUSED at Object.js' } };
      const problem = describeSaveProblem(error, context);
      expect(problem.message).toContain('Everything you typed is still here.');
      expect(JSON.stringify(problem)).not.toContain('ECONNREFUSED');
    }
  );
});
