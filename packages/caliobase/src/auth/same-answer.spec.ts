import { Logger } from '@nestjs/common';
import nodemailerMock from 'nodemailer-mock';
import { inspect } from 'util';
import {
  createTestingModule,
  useTestingModule,
} from '../test/createTestingModule';
import { fakeUser } from '../test/fakeUser';

const reset = '/auth/user/password/emailResetToken';
const sendCode = '/auth/user/sendOtpByEmail';
const emails = [
  ['a password reset', reset, 'No account was found'],
  ['a one-time code', sendCode, 'You do not have an account'],
] as const;

let count = 0;
/** An address of its own, because the database outlives the test run. */
const newAddress = () => `stranger-${Date.now()}-${count++}@example.com`;

/** A stranger can't find out who has an account by trying addresses. */
describe('the same answer with and without an account', () => {
  const { request } = useTestingModule(async () => ({
    module: await createTestingModule({ authRateLimit: false }),
  }));

  const logged: string[] = [];
  const log = (...args: unknown[]) => logged.push(inspect(args));

  beforeAll(() =>
    Logger.overrideLogger({ log, error: log, warn: log, debug: log })
  );
  beforeEach(() => {
    nodemailerMock.mock.reset();
    logged.length = 0;
  });

  const signUp = async () => {
    const details = fakeUser();
    const { status } = await request.post('/auth/user/create').send(details);
    expect(status).toBe(201);
    return details;
  };
  const post = async (path: string, body: object) => {
    const { status, body: json } = await request.post(path).send(body);
    return { status, body: json };
  };
  const sent = () =>
    nodemailerMock.mock
      .getSentMail()
      .map(({ to, html }) => ({ to, html: String(html) }));

  it.each(emails)('asking for %s', async (_, path, noAccount) => {
    const { email } = await signUp();
    const stranger = newAddress();

    const answer = await post(path, { email });
    expect(answer.status).toBe(201);
    expect(await post(path, { email: stranger })).toEqual(answer);

    const [toMember, toStranger, ...others] = sent();
    expect(others).toEqual([]);
    expect(toMember.to).toBe(email.toLowerCase());
    expect(toMember.html).not.toContain(noAccount);
    expect(toStranger.to).toBe(stranger);
    expect(toStranger.html).toContain(noAccount);
    expect(toStranger.html).not.toMatch(/data-(otp|reset-token)/);
    expect(logged).toEqual([]);
  });

  it.each(emails)('when %s could not be sent', async (_, path) => {
    const { email } = await signUp();
    const stranger = newAddress();
    const answers = [];
    for (const address of [email, stranger]) {
      // what a mail server says has the address in it
      const refusal = Object.assign(new Error(`550 <${address}> refused`), {
        code: 'EENVELOPE',
        rejected: [address],
      });
      nodemailerMock.mock.setShouldFail(true);
      nodemailerMock.mock.setFailResponse(refusal);
      answers.push(await post(path, { email: address }));
    }

    expect(answers[0].status).toBe(500);
    expect(answers[1]).toEqual(answers[0]);
    expect(logged).toHaveLength(2);
    expect(logged[0]).toContain('EENVELOPE');
    expect(logged[1]).toEqual(logged[0]);
    expect(logged.join()).not.toContain('@');
  });

  it.each([
    [sendCode, {}],
    ['/auth/user/loginWithOtp', { otp: 'wrong' }],
    ['/auth/user/login', { password: 'wrong' }],
  ])('%s does the same slow work', async (path, rest) => {
    const { email } = await signUp();
    const quickest = async (address: () => string) => {
      const times = [];
      for (let i = 0; i < 5; i++) {
        const start = performance.now();
        await post(path, { email: address(), ...rest });
        times.push(performance.now() - start);
      }
      return Math.min(...times);
    };
    const member = await quickest(() => email);
    const stranger = await quickest(newAddress);
    // comparing or making a hash takes most of the time, so without it this
    // would be a small part
    expect(stranger / member).toBeGreaterThan(0.5);
  });

  it('a wrong password and a wrong code', async () => {
    const withPassword = await signUp();
    const withoutPassword = fakeUser();
    await post('/auth/user/createWithoutPassword', withoutPassword);
    for (const [path, rest] of [
      ['/auth/user/login', { password: 'wrong' }],
      ['/auth/user/loginWithOtp', { otp: '123456' }],
    ] as const) {
      const [first, ...others] = await Promise.all(
        [withPassword.email, withoutPassword.email, newAddress()].map((email) =>
          post(path, { email, ...rest })
        )
      );
      expect(first.status).toBe(401);
      expect(others).toEqual([first, first]);
    }
  });

  it.each(emails)('%s goes to one address', async (_, path) => {
    const { email } = await signUp();
    for (const several of [
      `${email}, ${newAddress()}`,
      `${newAddress()};${newAddress()}`,
      `Someone <${email}>`,
      `${email}\r\nBcc: ${newAddress()}`,
      'not an address',
    ]) {
      expect((await post(path, { email: several })).status).toBe(400);
    }
    expect(sent()).toEqual([]);

    // the one on the account, however it was typed
    const typed = ` ${email.toUpperCase()} `;
    expect((await post(path, { email: typed })).status).toBe(201);
    expect(sent().map(({ to }) => to)).toEqual([email.toLowerCase()]);
  });
});

describe('the limit on emails', () => {
  const { request } = useTestingModule(async () => ({
    module: await createTestingModule(),
  }));

  it.each(emails)('%s is limited without an account too', async (_, path) => {
    nodemailerMock.mock.reset();
    const email = newAddress();
    const statuses = [];
    for (const typed of [email, email.toUpperCase(), ` ${email}`, email]) {
      statuses.push((await request.post(path).send({ email: typed })).status);
    }
    expect(statuses).toEqual([201, 201, 201, 429]);
    expect(nodemailerMock.mock.getSentMail()).toHaveLength(3);
  });
});
