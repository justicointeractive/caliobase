import { Controller, Get, Module } from '@nestjs/common';
import { IsString } from 'class-validator';
import { Column, DataSource, PrimaryGeneratedColumn } from 'typeorm';
import {
  AuthService,
  Member,
  Organization,
  OrganizationService,
  Public,
  SocialProvider,
} from './auth';
import { JwtSignerService } from './auth/jwt-signer.service';
import { CaliobaseEntity, createEntityModule, Role } from './entity-module';
import { createSwaggerDocument } from './test/createSwaggerDocument';
import {
  createTestingModule,
  createTestOrganization,
  useTestingModule,
} from './test/createTestingModule';
import { fakeUser } from './test/fakeUser';

@Controller('clear-health')
class HealthController {
  @Get()
  @Public()
  get() {
    return { status: 'ok' };
  }
}

@Module({ controllers: [HealthController] })
class HealthModule {}

@CaliobaseEntity<ClearPage>({
  controller: { name: 'clear_page' },
  accessPolicy: [
    { effect: 'allow', action: ['get', 'list'], items: { published: true } },
    { effect: 'allow', action: '*', users: { role: 'writer' } },
  ],
})
class ClearPage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  @IsString()
  title!: string;

  @Column({ default: true })
  published!: boolean;
}

/** People can read each other's, and change only their own. */
@CaliobaseEntity<ClearReview>({
  controller: { name: 'clear_review' },
  accessPolicy: [
    { effect: 'allow', action: ['get', 'list'] },
    {
      effect: 'allow',
      action: ['create', 'update', 'delete'],
      items: ({ user }) => ({ authorId: user.user?.id }),
    },
  ],
})
class ClearReview {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  @IsString()
  authorId!: string;

  @Column()
  @IsString()
  text!: string;
}

/** An address like a real one, of nothing. */
const nowhere = '00000000-0000-4000-8000-000000000000';

describe('clear answers', () => {
  const { module, request, signer } = useTestingModule(async () => {
    const module = await createTestingModule({
      imports: [
        HealthModule,
        createEntityModule(ClearPage),
        createEntityModule(ClearReview),
      ],
    });
    return { module, signer: module.get(JwtSignerService) };
  });

  const repository = <T extends object>(type: new () => T) =>
    module.get(DataSource).getRepository<T>(type);

  async function createOrganization() {
    const { organization } = await createTestOrganization(module);
    const join = async (...roles: Role[]) => {
      const { id } = await module
        .get<AuthService>(AuthService)
        .createUserWithPassword(fakeUser());
      await repository(Member).insert({
        userId: id,
        organizationId: organization.id,
        roles,
      });
      const token = { userId: id, organizationId: organization.id };
      return { userId: id, token: await signer.sign(token) };
    };
    return { id: organization.id, join };
  }

  const send = async (
    token: string | undefined,
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    body?: object
  ) => {
    const test = request[method](path);
    if (token) {
      void test.set('Authorization', `Bearer ${token}`);
    }
    return await (body ? test.send(body) : test);
  };

  describe('changing or deleting a record that is not there', () => {
    it.each([
      ['patch', { title: 'New' }],
      ['delete', undefined],
    ] as const)('%s answers 404', async (method, body) => {
      const mine = await createOrganization();
      const theirs = await createOrganization();
      const writer = await mine.join('writer');
      const other = await theirs.join('writer');
      const create = async (token: string) =>
        (await send(token, 'post', '/clear_page', { title: 'Old' })).body.item
          .id as string;
      const deleted = await create(writer.token);
      expect(
        (await send(writer.token, 'delete', `/clear_page/${deleted}`)).status
      ).toBe(200);
      const elsewhere = await create(other.token);

      for (const id of [nowhere, deleted, elsewhere]) {
        const answer = await send(
          writer.token,
          method,
          `/clear_page/${id}`,
          body
        );
        expect(answer.status).toBe(404);
        // the same for each, so that it doesn't say which ones exist elsewhere
        expect(answer.body.message).toBe("there is no such 'ClearPage'");
      }
      expect(await repository(ClearPage).findOneBy({ id: elsewhere })).toEqual(
        expect.objectContaining({ title: 'Old' })
      );
    });

    it('still changes and deletes one that is there', async () => {
      const { token } = await (await createOrganization()).join('writer');
      const { body } = await send(token, 'post', '/clear_page', {
        title: 'Old',
      });
      const path = `/clear_page/${body.item.id}`;
      const changed = await send(token, 'patch', path, { title: 'New' });
      expect(changed.status).toBe(200);
      expect(changed.body.items).toMatchObject([{ title: 'New' }]);
      const gone = await send(token, 'delete', path);
      expect(gone.status).toBe(200);
      expect(gone.body.items).toHaveLength(1);
    });
  });

  it.each([
    ['patch', { text: 'Changed' }],
    ['delete', undefined],
  ] as const)(
    '%s answers 401 for a record that the person can see and not change',
    async (method, body) => {
      const organization = await createOrganization();
      const [alice, bob] = [
        await organization.join('guest'),
        await organization.join('guest'),
      ];
      const { body: created } = await send(
        alice.token,
        'post',
        '/clear_review',
        { authorId: alice.userId, text: 'Good' }
      );
      const path = `/clear_review/${created.item.id}`;
      expect((await send(bob.token, 'get', path)).body.item.text).toBe('Good');

      const answer = await send(bob.token, method, path, body);

      expect(answer.status).toBe(401);
      expect(answer.body.message).toMatch(
        /^user is not authorized to (update|delete) this 'ClearReview'$/
      );
      expect((await send(bob.token, 'get', path)).body.item.text).toBe('Good');
    }
  );

  describe('a token whose person or organization is gone', () => {
    const routes = [
      ['get', '/clear_page'],
      ['get', '/auth/me'],
      ['get', '/organization/member'],
      ['post', '/clear_page'],
    ] as const;

    const expectRefused = async (token: string) => {
      for (const [method, path] of routes) {
        const { status, body } = await send(token, method, path);
        expect([path, status, body.message]).toEqual([
          path,
          401,
          'Unauthorized',
        ]);
      }
      // a public route doesn't need a token, so an old one doesn't matter
      expect((await send(token, 'get', '/clear-health')).status).toBe(200);
    };

    it('is refused after the person was removed from the organization', async () => {
      const organization = await createOrganization();
      const owner = await organization.join('owner');
      const writer = await organization.join('writer');
      expect((await send(writer.token, 'get', '/clear_page')).status).toBe(200);
      const path = `/organization/member/${writer.userId}`;
      expect((await send(owner.token, 'delete', path)).status).toBe(200);

      await expectRefused(writer.token);
    });

    it('is refused after the account was deleted', async () => {
      const organization = await createOrganization();
      const writer = await organization.join('writer');
      const account = await signer.sign({ userId: writer.userId });
      expect((await send(account, 'delete', '/auth/me')).status).toBe(200);

      await expectRefused(writer.token);
      await expectRefused(account);
    });

    it("is refused when it is public and there isn't such an organization", async () => {
      await expectRefused(await signer.sign({ organizationId: 'org_nowhere' }));
    });
  });

  it("gives no public token for an organization that isn't there", async () => {
    const { status, body } = await send(
      undefined,
      'post',
      '/organization/org_nowhere/token'
    );
    expect(status).toBe(404);
    expect(body).toMatchObject({ message: 'there is no such organization' });

    const organization = await createOrganization();
    const given = await send(
      undefined,
      'post',
      `/organization/${organization.id}/token`
    );
    expect(given.status).toBe(201);
    expect(
      (await send(given.body.accessToken, 'get', '/clear_page')).status
    ).toBe(200);
  });

  it('says so when a member accepts another invitation', async () => {
    const organization = await createOrganization();
    const owner = await organization.join('owner');
    const writer = await organization.join('writer');
    const { body: invitation } = await send(
      owner.token,
      'post',
      '/organization/invitation',
      { roles: ['guest'] }
    );
    const path = `/organization/invitation/${invitation.token}`;

    const answer = await send(writer.token, 'post', `${path}/claim`);

    expect(answer.status).toBe(409);
    expect(answer.body.message).toBe(
      'this person is already a member of the organization'
    );
    // it is still there for the person it was meant for, and nothing changed
    expect((await send(undefined, 'get', path)).body.token).toBe(
      invitation.token
    );
    const member = await module
      .get<OrganizationService>(OrganizationService)
      .getMember(writer.userId, organization.id);
    expect(member.roles).toEqual(['writer']);
  });
});

describe('clear answers in an app that lets people join as guests', () => {
  const { module, request, signer } = useTestingModule(async () => {
    const module = await createTestingModule({ guestRole: 'guest' });
    return { module, signer: module.get(JwtSignerService) };
  });

  it("nobody can join an organization that isn't there", async () => {
    const { id } = await module
      .get<AuthService>(AuthService)
      .createUserWithPassword(fakeUser());
    const { status, body } = await request
      .post('/organization/org_nowhere/token')
      .set('Authorization', `Bearer ${await signer.sign({ userId: id })}`)
      .send({ joinAsGuestIfNotMember: true });
    expect(status).toBe(404);
    expect(body.message).toBe('there is no such organization');
  });
});

describe('before the first account is made', () => {
  const { module, request } = useTestingModule(async () => ({
    module: await createTestingModule({
      typeormOptions: { type: 'better-sqlite3', database: ':memory:' },
      objectStorage: false,
    }),
  }));

  it('there is no public token yet', async () => {
    expect(
      await module.get(DataSource).getRepository(Organization).count()
    ).toBe(0);
    expect((await request.post('/organization/token')).status).toBe(404);
  });
});

describe('the description of the API', () => {
  const schemaOf = async (socialProviders?: SocialProvider[]) => {
    const module = await createTestingModule({
      typeormOptions: { type: 'better-sqlite3', database: ':memory:' },
      objectStorage: false,
      socialProviders,
    });
    const { components } = createSwaggerDocument(module);
    await module.close();
    return components?.schemas ?? {};
  };

  it('has the provider as text, also with no social sign-in', async () => {
    const provider = (schemas: Record<string, unknown>) =>
      (
        schemas['SocialRequestBody'] as {
          properties: { provider: Record<string, unknown> };
        }
      ).properties.provider;

    const none = await schemaOf([]);
    expect(provider(none)).toEqual({ type: 'string' });
    expect(none['SocialProviderName']).toBeUndefined();

    const some = await schemaOf();
    expect(some['SocialProviderName']).toEqual({
      type: 'string',
      enum: ['facebook'],
    });
  });
});
