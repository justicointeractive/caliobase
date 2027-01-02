import { describeDeleteProblem } from './deleteProblem';
import { RecordRefusedError } from './recordProblem';

const describeProblem = (error: unknown) =>
  describeDeleteProblem(error, 'Staff member');

const rejected = (status: number, message: string) => ({
  status,
  error: { statusCode: status, message },
});

describe('describeDeleteProblem', () => {
  it.each([
    [
      'a lost connection',
      new TypeError('Failed to fetch'),
      'connection was lost',
    ],
    ['an expired sign-in', rejected(401, 'Unauthorized'), 'signed out'],
    [
      'missing permission',
      rejected(401, "user is not authorized to perform 'delete' on 'Staff'"),
      'isn’t allowed to delete',
    ],
    [
      'a record that this person can only read',
      rejected(401, "user is not authorized to delete this 'Staff'"),
      'isn’t allowed to delete',
    ],
    [
      'a record out of reach',
      new RecordRefusedError('not-allowed'),
      'isn’t allowed to delete',
    ],
    [
      'a record in use',
      rejected(409, 'this record is used by other records'),
      'still uses it',
    ],
    [
      'a newer version',
      new RecordRefusedError('changed'),
      'Someone changed it',
    ],
    ['a busy website', rejected(429, 'Too Many Requests'), 'Wait a minute'],
    [
      'a server error',
      rejected(500, 'Internal server error'),
      'website’s side',
    ],
  ])('explains %s', (_reason, error, text) => {
    const { title, message } = describeProblem(error);
    expect(title).toMatch(
      /^This staff member (wasn’t|may not have been) deleted$/
    );
    expect(message).toContain(text);
  });

  it('does not claim that a delete failed when its reply was lost', () => {
    expect(describeProblem(new TypeError('Load failed')).title).toBe(
      'This staff member may not have been deleted'
    );
  });

  it.each([
    new RecordRefusedError('deleted'),
    rejected(404, "there is no such 'Staff'"),
  ])('says when the record was already deleted', (error) => {
    expect(describeProblem(error).title).toBe(
      'This staff member was already deleted'
    );
  });
});
