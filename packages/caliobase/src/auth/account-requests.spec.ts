import { Type } from '@nestjs/common';
import { PIPES_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { ModulesContainer } from '@nestjs/core';
import { Column, DataSource } from 'typeorm';
import nodemailerMock from 'nodemailer-mock';
import { accountRequestPipe } from '../lib/accountRequestPipe';
import { getEntityDtos } from '../lib/getEntityDtos';
import {
  createTestOrganization,
  createTestingModule,
  useTestingModule,
} from '../test/createTestingModule';
import { fakeUser } from '../test/fakeUser';
import { createProfilesService } from './profiles.service';
import { AuthService } from './auth.service';
import { AbstractUserProfile } from './entities/abstract-user-profile.entity';
import { Member } from './entities/member.entity';
import { UserOtp } from './entities/user-otp.entity';
import { User } from './entities/user.entity';
import { JwtSignerService } from './jwt-signer.service';
import { MachineAuthService } from './machine-auth.service';
import { OrganizationService } from './organization.service';
import { SocialProvider } from './social-provider';

/** Anything that isn't text, sent where a request needs text. */
const notText: [string, unknown][] = [
  ['missing', undefined],
  ['null', null],
  ['empty', ''],
  ['a number', 0],
  ['true', true],
  ['an object', { $ne: null }],
  ['a search operator', { '@instanceof': 'FindOperator', _type: 'not' }],
  ['a list', ['x']],
];

/** An address of its own, because the database outlives the test run. */
const nobody = `nobody-${Date.now()}@example.com`;

const provider: SocialProvider = {
  name: 'test',
  label: 'Test',
  validate: async ({ accessToken }) => ({
    socialProfile: {
      provider: 'test',
      // what a provider's answer looks like when it has no person in it
      providerUserId: (accessToken === 'nobody'
        ? undefined
        : accessToken) as string,
      email: `${accessToken}@example.com`,
      name: {},
    },
    providerTokenClaims: {},
  }),
};

describe('account requests', () => {
  const { module, db, orgs, signer, request } = useTestingModule(async () => {
    const module = await createTestingModule({
      allowCreateOwnOrganizations: true,
      authRateLimit: false,
      socialProviders: [provider],
    });
    return {
      module,
      db: module.get(DataSource),
      orgs: module.get(OrganizationService),
      signer: module.get(JwtSignerService),
    };
  });

  const post = async (path: string, body?: unknown, token?: string) => {
    const test = request.post(path);
    if (token) {
      void test.set('Authorization', `Bearer ${token}`);
    }
    const { status, body: json } = await test.send(body as object);
    return { status, body: json };
  };
  const signUp = async () => {
    const details = fakeUser();
    const { body } = await post('/auth/user/create', details);
    return { details, user: body.user as User, token: body.accessToken };
  };
  const signedIn = async () => {
    const { owner, organization } = await createTestOrganization(module);
    return await signer.sign({
      userId: owner.user.id,
      organizationId: organization.id,
    });
  };
  const sentTo = () =>
    nodemailerMock.mock.getSentMail().map((mail: { to?: unknown }) => mail.to);

  /** The code is random, so give the first account in the database a known one. */
  const giveFirstAccountACode = async () => {
    const [first] = await db.getRepository(User).find({ take: 1 });
    const { otp } = await import('./entities/user-otp.entity').then(
      ({ UserOtpRepository }) =>
        UserOtpRepository.forDataSource(module.get(DataSource)).createUserOtp(
          first
        )
    );
    return { first, otp };
  };

  beforeAll(async () => {
    await signUp();
  });

  describe('one-time codes', () => {
    it.each(notText)(
      "can't be used without saying whose it is: %s",
      async (_, email) => {
        const { first, otp } = await giveFirstAccountACode();
        const response = await post('/auth/user/loginWithOtp', { email, otp });
        expect(response.status).toBe(400);
        expect(JSON.stringify(response.body)).not.toContain(first.email);
        expect(
          await db.getRepository(UserOtp).countBy({ userId: first.id })
        ).toBe(1);
      }
    );

    it.each(notText)(
      "can't be requested without saying for whom: %s",
      async (_, email) => {
        const [first] = await db.getRepository(User).find({ take: 1 });
        await db.getRepository(UserOtp).delete({ userId: first.id });
        nodemailerMock.mock.reset();
        const { status } = await post('/auth/user/sendOtpByEmail', { email });
        expect(status).toBe(400);
        expect(sentTo()).toEqual([]);
        expect(
          await db.getRepository(UserOtp).countBy({ userId: first.id })
        ).toBe(0);
      }
    );

    it('are refused the same way when server code asks', async () => {
      const auth = module.get(AuthService);
      const { otp } = await giveFirstAccountACode();
      const missing = undefined as unknown as string;
      await expect(auth.validateOtp({ email: missing, otp })).rejects.toThrow();
      await expect(auth.sendOtpByEmail(missing)).rejects.toThrow();
      await expect(auth.userExistsWithEmail(missing)).rejects.toThrow();
      await expect(
        auth.createAndEmailPasswordResetLink(missing)
      ).rejects.toThrow();
      await expect(orgs.getInvitation(missing)).rejects.toThrow();
    });

    it('still work, with the extra fields a sign-in form sends', async () => {
      const { details, user } = await signUp();
      nodemailerMock.mock.reset();
      // the whole form, as apps send it
      const form = {
        email: details.email,
        otp: '',
        firstName: '',
        lastName: '',
      };
      expect((await post('/auth/user/sendOtpByEmail', form)).status).toBe(201);
      const [mail] = nodemailerMock.mock.getSentMail();
      const otp = /data-otp[^>]*>\s*(\d{6})/.exec(String(mail.html))?.[1];
      const { status, body } = await post('/auth/user/loginWithOtp', {
        ...form,
        otp,
      });
      expect(status).toBe(201);
      expect(body.user.id).toBe(user.id);
    });
  });

  describe('every other field that an account request needs', () => {
    it.each(
      (
        [
          ['/auth/user/login', 'email', { password: 'x' }],
          ['/auth/user/login', 'password', { email: 'a@example.com' }],
          ['/auth/user/loginWithOtp', 'otp', { email: 'a@example.com' }],
          ['/auth/user/password/emailResetToken', 'email', {}],
          ['/auth/user/password/resetWithToken', 'password', { token: 'x' }],
          ['/auth/user/create', 'email', { password: 'x', profile: null }],
          ['/auth/user/create', 'password', { email: nobody, profile: null }],
          ['/auth/user/createWithoutPassword', 'email', { profile: null }],
          ['/auth/social/authUrl', 'provider', {}],
          ['/auth/social/validate', 'provider', { accessToken: 'x' }],
        ] as [string, string, object][]
      ).flatMap(([path, field, rest]) =>
        notText.map(
          ([what, value]) =>
            [path, field, what, { ...rest, [field]: value }] as const
        )
      )
    )('%s refuses a %s that is %s', async (path, _field, _what, body) => {
      nodemailerMock.mock.reset();
      expect((await post(path, body)).status).toBe(400);
      expect(await db.getRepository(User).countBy({ email: nobody })).toBe(0);
      expect(sentTo()).toEqual([]);
    });

    it.each(notText)(
      'a password reset refuses a token that is %s',
      async (_what, token) => {
        const body = { password: 'x', token };
        expect(
          (await post('/auth/user/password/resetWithToken', body)).status
        ).toBe(401);
      }
    );

    it.each(['', '?email=', '?email[a]=b', '?email=a@x&email=b@x'])(
      "doesn't say whether an account exists for '%s'",
      async (query) => {
        const { status } = await request.get(
          `/auth/user/existsWithEmail${query}`
        );
        expect(status).toBe(400);
      }
    );

    it.each([[[]], [[{ email: 'a@example.com' }]]])(
      'refuses a list instead of an object: %j',
      async (body) => {
        for (const path of [
          '/auth/user/sendOtpByEmail',
          '/auth/user/loginWithOtp',
          '/auth/user/password/emailResetToken',
        ]) {
          expect((await post(path, body)).status).toBe(400);
        }
      }
    );

    it('a social sign-in has to say who signed in', async () => {
      const first = await post('/auth/social/validate', {
        provider: 'test',
        accessToken: `someone-${Date.now()}`,
      });
      expect(first.status).toBe(201);
      const nobody = await post('/auth/social/validate', {
        provider: 'test',
        accessToken: 'nobody',
      });
      expect(nobody.status).toBe(401);
      expect(nobody.body.accessToken).toBeUndefined();
    });

    it('changing a password needs both passwords', async () => {
      const { token, details } = await signUp();
      for (const body of [
        {},
        { currentPassword: details.password },
        { currentPassword: details.password, newPassword: '' },
        { newPassword: 'new' },
        { currentPassword: {}, newPassword: 'new' },
      ]) {
        const { status } = await request
          .patch('/auth/me/password')
          .set('Authorization', `Bearer ${token}`)
          .send(body);
        expect(status).toBe(400);
      }
      const { status } = await request
        .patch('/auth/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPassword: details.password, newPassword: 'new' });
      expect(status).toBe(200);
    });

    it('roles have to be a list of roles', async () => {
      const token = await signedIn();
      for (const roles of [
        undefined,
        null,
        'guest',
        {},
        ['admin'],
        [['guest']],
      ]) {
        for (const [path, body] of [
          ['/organization/invitation', { roles }],
          ...(roles == null
            ? []
            : [['/machine-auth/tokens', { name: 'x', roles }] as const]),
        ] as [string, object][]) {
          expect((await post(path, body, token)).status).toBe(400);
        }
      }
      expect(
        (await post('/organization/invitation', { roles: ['guest'] }, token))
          .status
      ).toBe(201);
      expect(
        (await post('/machine-auth/tokens', { name: '' }, token)).status
      ).toBe(400);
      expect(
        (
          await post(
            '/machine-auth/tokens',
            { name: 'x', roles: ['guest', 'writer'] },
            token
          )
        ).status
      ).toBe(201);
    });

    it('the machine token exchange needs a token', async () => {
      for (const token of [1, {}, [], '']) {
        expect(
          (await post('/machine-auth/oidc/exchange', { token })).status
        ).toBe(400);
      }
      expect((await post('/machine-auth/oidc/exchange')).status).toBe(401);
      await expect(
        module
          .get(MachineAuthService)
          .exchangeMachineToken(undefined as unknown as string)
      ).rejects.toThrow();
    });

    it('uploads have to describe a file, and name their parts', async () => {
      const token = await signedIn();
      const file = { fileName: 'a', contentType: 'b', contentLength: 1 };
      for (const change of [
        { fileName: undefined },
        { fileName: '' },
        { fileName: {} },
        { contentType: 1 },
        { contentLength: '1' },
        { contentLength: -1 },
      ]) {
        expect(
          (await post('/object-storage', { ...file, ...change }, token)).status
        ).toBe(400);
      }
      const { body } = await post('/object-storage', file, token);
      const { uploadId } = body.upload;
      const path = `/object-storage/${body.object.id}`;
      for (const change of [
        {},
        { uploadId },
        { uploadId: {}, parts: [] },
        { uploadId, parts: {} },
        { uploadId, parts: [{ part: '1', etag: 'x' }] },
        { uploadId, parts: [{ part: 1, etag: {} }] },
      ]) {
        expect((await post(`${path}/complete`, change, token)).status).toBe(
          400
        );
      }
      for (const change of [{}, { uploadId }, { uploadId, parts: ['1'] }]) {
        expect((await post(`${path}/refresh-urls`, change, token)).status).toBe(
          400
        );
      }
      expect(
        (await post(`${path}/refresh-urls`, { uploadId, parts: [1] }, token))
          .status
      ).toBe(201);
    });
  });

  it('every route that takes a body says what it has to look like', () => {
    // `@Body() body: Something | undefined` compiles to `Object`, and then
    // nothing is checked
    const unchecked: string[] = [];
    const checked: string[] = [];
    for (const { controllers } of module.get(ModulesContainer).values()) {
      for (const { metatype } of controllers.values()) {
        const controller = metatype as Type;
        for (const name of Object.getOwnPropertyNames(controller.prototype)) {
          const params: Record<string, { index: number }> =
            Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, name) ?? {};
          const types =
            Reflect.getMetadata(
              'design:paramtypes',
              controller.prototype,
              name
            ) ?? [];
          for (const [key, { index }] of Object.entries(params)) {
            if (key.startsWith(`${RouteParamtypes.BODY}:`)) {
              const isChecked =
                types[index] !== Object &&
                Reflect.getMetadata(PIPES_METADATA, controller)?.includes(
                  accountRequestPipe
                );
              (isChecked ? checked : unchecked).push(
                `${controller.name}.${name}`
              );
            }
          }
        }
      }
    }
    // what a sign-in service sends, which the page itself picks from
    expect(unchecked).toEqual([
      expect.stringMatching(/\.socialAuthUrlReturnPost$/),
    ]);
    expect(checked.length).toBeGreaterThan(18);
  });

  describe('what sites and generated clients send today', () => {
    it('unknown fields are ignored, not refused', async () => {
      const details = fakeUser();
      const { status, body } = await post('/auth/user/create', {
        ...details,
        // the admin's form sends this with a new account
        organizationProfile: { name: 'x' },
        profile: { ...details.profile, favoriteColor: 'blue' },
      });
      expect(status).toBe(201);
      expect(body.user.profile).toMatchObject(details.profile as object);
      expect(
        (await post('/auth/user/login', { ...details, remember: true })).status
      ).toBe(201);
    });

    it('a profile field has to be what the site says it is', async () => {
      for (const profile of [
        { firstName: 1, lastName: 'b' },
        { firstName: {}, lastName: 'b' },
        'text',
        [],
      ]) {
        const { status } = await post('/auth/user/create', {
          ...fakeUser(),
          profile,
        });
        expect(status).toBe(400);
      }
      // names can be left out, and sites have columns that allow that
      for (const profile of [
        null,
        undefined,
        {},
        { firstName: 'a' },
        { firstName: null, lastName: null },
      ]) {
        const { status } = await post('/auth/user/create', {
          ...fakeUser(),
          profile,
        });
        expect(status).toBe(201);
      }
    });

    it('an organization can be created, joined and named', async () => {
      const { token } = await signUp();
      const { status, body } = await post(
        '/organization',
        { profile: { name: 'Mine' }, extra: 1 },
        token
      );
      expect(status).toBe(201);
      expect(body.profile.name).toBe('Mine');
      for (const tokenRequest of [
        undefined,
        {},
        { joinAsGuestIfNotMember: true },
        { joinAsGuestIfNotMember: false, extra: 1 },
      ]) {
        expect(
          (await post(`/organization/${body.id}/token`, tokenRequest, token))
            .status
        ).toBe(201);
      }
      expect((await post(`/organization/${body.id}/token`)).status).toBe(201);
      expect(
        (await post('/organization', { profile: { name: 1 } }, token)).status
      ).toBe(400);
      expect((await post('/organization', { profile: {} }, token)).status).toBe(
        201
      );
    });
  });
});

/** Some sites describe their profile with columns and no validators. */
describe('a profile whose fields have no validators', () => {
  it('keeps those fields, and never whose profile it is', async () => {
    class PlainProfile extends AbstractUserProfile {
      @Column()
      firstName!: string;
    }
    expect(getEntityDtos(PlainProfile).CreateEntityDto).toBeTruthy();

    const saved: unknown[] = [];
    const metadata = {
      relations: [],
      findColumnWithPropertyName: () => undefined,
    };
    const ProfilesService = createProfilesService({
      UserProfile: PlainProfile,
      OrganizationProfile: null,
      socialProfileToUserProfile: null,
    });
    const service = new (ProfilesService as unknown as new (
      dataSource: unknown
    ) => InstanceType<typeof ProfilesService>)({
      getRepository: () => ({
        metadata: { ...metadata, target: PlainProfile },
        create: (value: object) => value,
        save: async (value: unknown) => (saved.push(value), value),
      }),
    });
    const user = { id: 'user_1' } as User;
    await service.createUserProfile(user, {
      firstName: 'Alice',
      userId: 'user_2',
      user: { id: 'user_2' },
    } as never);
    expect(saved).toMatchObject([
      { firstName: 'Alice', userId: 'user_1', user: { id: 'user_1' } },
    ]);
  });
});

describe('first-time setup', () => {
  const { module, request } = useTestingModule(async () => ({
    module: await createTestingModule({
      typeormOptions: { type: 'sqlite', database: ':memory:' },
    }),
  }));

  it('needs a whole person, and then works once', async () => {
    const organization = { profile: { name: 'Root' } };
    for (const user of [
      undefined,
      null,
      {},
      { email: 'a@example.com' },
      { email: {}, password: 'x' },
    ]) {
      const { status } = await request
        .post('/root')
        .send({ user, organization });
      expect(status).toBe(400);
    }
    const user = fakeUser();
    const { status, body } = await request
      .post('/root')
      .send({ user, organization });
    expect(status).toBe(201);
    expect(body.roles).toEqual(['owner']);
    expect(
      (await request.post('/root').send({ user: fakeUser(), organization }))
        .status
    ).toBeGreaterThan(399);
    expect(await module.get(DataSource).getRepository(Member).count()).toBe(1);
  });
});

describe('limits on sign-in attempts', () => {
  const { request } = useTestingModule(async () => ({
    module: await createTestingModule({
      authRateLimit: { otpLogin: { limit: 2, windowMs: 60_000 } },
    }),
  }));

  it('count every attempt for an address, however it is written', async () => {
    const { email } = fakeUser();
    const statuses = [];
    for (const written of [email, email.toUpperCase(), ` ${email} `]) {
      statuses.push(
        (
          await request
            .post('/auth/user/loginWithOtp')
            .send({ email: written, otp: '000000' })
        ).status
      );
    }
    expect(statuses).toEqual([401, 401, 429]);
  });
});

describe('an app with no social sign-in', () => {
  const { request } = useTestingModule(async () => ({
    module: await createTestingModule({ socialProviders: [] }),
  }));

  it.each([
    ['post', 'social/authUrl'],
    ['get', 'social/authUrl/return'],
    ['post', 'social/authUrl/return'],
    ['post', 'social/validate'],
  ] as const)('refuses %s %s', async (method, path) => {
    const { status, body } = await request[method](`/auth/${path}`);
    expect(status).toBe(403);
    expect(body.message).toBe('social sign-in is turned off');
  });
});

describe('an app with no one-time codes', () => {
  const { request } = useTestingModule(async () => ({
    module: await createTestingModule({ config: { allowOneTimeCodes: false } }),
  }));

  it.each(['sendOtpByEmail', 'loginWithOtp'])('refuses %s', async (name) => {
    nodemailerMock.mock.reset();
    for (const body of [{}, { email: 'a@example.com', otp: '123456' }]) {
      const response = await request.post(`/auth/user/${name}`).send(body);
      expect(response.status).toBe(403);
      expect(response.body.message).toBe('one-time codes are turned off');
    }
    expect(nodemailerMock.mock.getSentMail()).toEqual([]);
  });
});
