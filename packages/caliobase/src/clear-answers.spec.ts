import { Controller, Get, Inject, Module } from '@nestjs/common';
import { IsString } from 'class-validator';
import {
  Column,
  DataSource,
  PrimaryGeneratedColumn,
  VersionColumn,
} from 'typeorm';
import {
  AuthService,
  CaliobaseRequestUser,
  Member,
  Organization,
  OrganizationService,
  Public,
  SocialProvider,
} from './auth';
import { JwtSignerService } from './auth/jwt-signer.service';
import {
  CaliobaseEntity,
  createEntityModule,
  getIfMatch,
  Role,
} from './entity-module';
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

/** The example in the README, under "Upgrading from 0.9". */
const SameRouteAs =
  (original: object): MethodDecorator =>
  (_target, _name, { value }) => {
    for (const key of Reflect.getMetadataKeys(original)) {
      const metadata = Reflect.getMetadata(key, original);
      Reflect.defineMetadata(key, metadata, value as object);
    }
  };

/** Registered by an installed app, which makes it again when `items` is empty. */
function createPhone({ keepsEmptyAnswer }: { keepsEmptyAnswer: boolean }) {
  @CaliobaseEntity<Phone>({
    entity: { name: 'clear_phone' },
    controller: {
      name: 'clear_phone',
      extend: keepsEmptyAnswer
        ? (ControllerClass, ServiceClass) => {
            class PhoneController extends ControllerClass {
              constructor(
                @Inject(ServiceClass) service: InstanceType<typeof ServiceClass>
              ) {
                super(service);
              }

              @SameRouteAs(ControllerClass.prototype.update)
              override async update(
                { id }: Partial<Phone>,
                changes: Partial<Phone>,
                request: { user: CaliobaseRequestUser }
              ) {
                const { user } = request;
                const options = {
                  user,
                  organization: user.organization,
                  ifMatch: getIfMatch(request),
                };
                return {
                  items: await this.service.update({ id }, changes, options),
                };
              }
            }
            return PhoneController;
          }
        : undefined,
    },
    accessPolicy: [
      { effect: 'allow', action: '*', users: { role: 'moderator' } },
      { effect: 'allow', action: ['get'], users: { role: 'guest' } },
      {
        effect: 'allow',
        action: ['create', 'update'],
        users: { role: 'guest' },
        items: ({ user }) => ({ userId: user.user?.id }),
      },
    ],
  })
  class Phone {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column()
    @IsString()
    userId!: string;

    @Column()
    @IsString()
    language!: string;

    @VersionColumn()
    version!: number;
  }
  return Phone;
}

const Phone = createPhone({ keepsEmptyAnswer: true });

/** An address like a real one, of nothing. */
const nowhere = '00000000-0000-4000-8000-000000000000';

describe('clear answers', () => {
  const { module, request, signer } = useTestingModule(async () => {
    const module = await createTestingModule({
      imports: [
        HealthModule,
        createEntityModule(ClearPage),
        createEntityModule(ClearReview),
        createEntityModule(Phone),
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

  describe('a type that keeps the empty answer', () => {
    async function createPhones() {
      const organization = await createOrganization();
      const register = async () => {
        const { userId, token } = await organization.join('guest');
        const body = { userId, language: 'en' };
        const answer = await send(token, 'post', '/clear_phone', body);
        expect(answer.status).toBe(201);
        return { token, path: `/clear_phone/${answer.body.item.id}` };
      };
      const change = async (token: string | undefined, path: string) => {
        const { status, body } = await send(token, 'patch', path, {
          language: 'fr',
        });
        return { status, body };
      };
      return { organization, register, change };
    }
    const empty = { status: 200, body: { items: [] } };

    it('has no items when the record is not there', async () => {
      const { organization, register, change } = await createPhones();
      const { token, path } = await register();
      const moderator = await organization.join('moderator');
      expect((await send(moderator.token, 'delete', path)).status).toBe(200);
      const elsewhere = await (await createPhones()).register();

      for (const gone of [`/clear_phone/${nowhere}`, path, elsewhere.path]) {
        expect(await change(token, gone)).toEqual(empty);
      }
      const { body } = await send(elsewhere.token, 'get', elsewhere.path);
      expect(body.item.language).toBe('en');
    });

    it('still changes one that is there', async () => {
      const { register, change } = await createPhones();
      const { token, path } = await register();
      const { status, body } = await change(token, path);
      expect(status).toBe(200);
      expect(body.items).toMatchObject([{ language: 'fr' }]);
      expect((await send(token, 'get', path)).body.item.language).toBe('fr');
    });

    it('still refuses someone that the rule refuses, before anything else', async () => {
      const { organization, register } = await createPhones();
      const { token, path } = await register();
      const visitor = await signer.sign({ organizationId: organization.id });
      for (const stranger of [undefined, visitor]) {
        for (const language of ['fr', 5]) {
          const answer = await send(stranger, 'patch', path, { language });
          expect(answer.status).toBe(401);
        }
      }
      expect((await send(token, 'get', path)).body.item.language).toBe('en');
    });

    it("still doesn't change someone else's, and has no items as before", async () => {
      const { register, change } = await createPhones();
      const [alice, bob] = [await register(), await register()];
      expect(await change(bob.token, alice.path)).toEqual(empty);
      const { body } = await send(bob.token, 'get', alice.path);
      expect(body.item.language).toBe('en');
    });

    it("doesn't replace a newer save, and has no items once it is gone", async () => {
      const { organization, register, change } = await createPhones();
      const { token, path } = await register();
      const { etag } = (await send(token, 'get', path)).headers;
      expect((await change(token, path)).status).toBe(200);
      const saveOlder = async () => {
        const { status, body } = await request
          .patch(path)
          .set({ authorization: `Bearer ${token}`, 'if-match': etag })
          .send({ language: 'de' });
        return { status, body };
      };
      expect((await saveOlder()).status).toBe(412);
      expect((await send(token, 'get', path)).body.item.language).toBe('fr');

      const moderator = await organization.join('moderator');
      expect((await send(moderator.token, 'delete', path)).status).toBe(200);
      expect(await saveOlder()).toEqual(empty);
    });

    it('still checks what is sent', async () => {
      const { token, path } = await (await createPhones()).register();
      const { status } = await send(token, 'patch', path, { language: 5 });
      expect(status).toBe(400);
    });

    it('is only for that type, and only for the route that was replaced', async () => {
      const { organization } = await createPhones();
      const { token } = await organization.join('moderator');
      const page = `/clear_page/${nowhere}`;
      const writer = await organization.join('writer');
      expect(
        (await send(writer.token, 'patch', page, { title: 'New' })).status
      ).toBe(404);
      const phone = `/clear_phone/${nowhere}`;
      expect((await send(token, 'delete', phone)).status).toBe(404);
    });
  });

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
  const describeApi = async (
    options: Parameters<typeof createTestingModule>[0]
  ) => {
    const module = await createTestingModule({
      typeormOptions: { type: 'better-sqlite3', database: ':memory:' },
      objectStorage: false,
      ...options,
    });
    const document = createSwaggerDocument(module);
    await module.close();
    return document;
  };
  const schemaOf = async (socialProviders?: SocialProvider[]) =>
    (await describeApi({ socialProviders })).components?.schemas ?? {};

  it('is the same for a type that keeps the empty answer', async () => {
    const describePhone = (keepsEmptyAnswer: boolean) =>
      describeApi({
        imports: [createEntityModule(createPhone({ keepsEmptyAnswer }))],
      });
    const kept = await describePhone(true);
    expect(kept.paths['/clear_phone/{id}'].patch).toMatchObject({
      operationId: 'PhoneController_update',
      security: [{ bearer: [] }],
    });
    expect(kept).toEqual(await describePhone(false));
  });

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
