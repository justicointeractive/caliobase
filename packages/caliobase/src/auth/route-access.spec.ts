import {
  Body,
  Controller,
  ExecutionContext,
  Get,
  Inject,
  Module,
  Param,
  Post,
  Put,
  Request,
  Type,
  UnauthorizedException,
} from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { GuardsConsumer } from '@nestjs/core/guards/guards-consumer';
import { GuardsContextCreator } from '@nestjs/core/guards/guards-context-creator';
import { IsString } from 'class-validator';
import { Column, DataSource } from 'typeorm';
import { CaliobaseEntity } from '../entity-module/decorators/CaliobaseEntity.decorator';
import { PrimaryGeneratedPrefixedNanoIdColumn } from '../entity-module/decorators/PrimaryGeneratedPrefixedNanoIdColumn.decorator';
import { RequestUser } from '../entity-module/RequestUser';
import { createEntityModule } from '../entity-module/createEntityModule';
import { Role } from '../entity-module/roles';
import {
  createTestingModule,
  createTestOrganization,
  useTestingModule,
} from '../test/createTestingModule';
import { fakeUser } from '../test/fakeUser';
import { whatIsInserted } from '../test/whatIsInserted';
import { AuthService } from './auth.service';
import { ChecksOwnToken, Public, RequireRoleOrHigher } from './decorators';
import { Member } from './entities/member.entity';
import { JwtSignerService } from './jwt-signer.service';
import { OrganizationService } from './organization.service';

@Controller('bookings')
class BookingsController {
  @Get()
  list() {
    return 'ok';
  }

  @Post()
  add(@Body() body: unknown) {
    return { body };
  }

  @Get('opening-hours')
  @Public()
  openingHours(@Request() { user }: RequestUser) {
    return { userId: user?.user?.id ?? null };
  }

  @Get('shared/:token')
  @ChecksOwnToken()
  shared(@Param('token') token: string, @Request() { user }: RequestUser) {
    if (token !== 'right') {
      throw new UnauthorizedException('wrong link');
    }
    return { user: user ?? null };
  }

  @Post('send')
  @RequireRoleOrHigher('manager')
  send() {
    return 'ok';
  }

  @Get('members')
  @RequireRoleOrHigher('guest')
  members() {
    return 'ok';
  }
}

@Controller('pages')
@Public()
class PagesController {
  @Get()
  list() {
    return 'ok';
  }

  @Put()
  @RequireRoleOrHigher('writer')
  save() {
    return 'ok';
  }
}

@Controller('reports')
@RequireRoleOrHigher('owner')
class ReportsController {
  @Get()
  list() {
    return 'ok';
  }

  @Get('summary')
  @Public()
  summary() {
    return 'ok';
  }
}

@CaliobaseEntity<RouteNote>({
  entity: { name: 'route_access_note' },
  controller: {
    name: 'route-note',
    extend(ControllerClass, ServiceClass) {
      class NoteController extends ControllerClass {
        constructor(
          @Inject(ServiceClass) service: InstanceType<typeof ServiceClass>
        ) {
          super(service);
        }

        @Post(':id/refresh')
        refresh() {
          return 'ok';
        }

        @Get('latest/title')
        @Public()
        latest() {
          return 'ok';
        }
      }
      return NoteController;
    },
  },
  accessPolicy: [
    { effect: 'allow', action: '*', users: { role: 'writer' } },
    { effect: 'allow', action: ['get', 'list'] },
  ],
})
class RouteNote {
  @PrimaryGeneratedPrefixedNanoIdColumn('rnote')
  id!: string;

  @Column()
  @IsString()
  title!: string;
}

// what Nest's @WebSocketGateway() and @SubscribeMessage() save
const gateway = (): ClassDecorator =>
  Reflect.metadata('websockets:is_gateway', true);

@gateway()
class ChatGateway {
  ask() {
    return 'ok';
  }

  @RequireRoleOrHigher('owner')
  clear() {
    return 'ok';
  }

  @Public()
  ping() {
    return 'ok';
  }
}

@gateway()
@Public()
class ScoreGateway {
  score() {
    return 'ok';
  }
}

@Module({
  controllers: [BookingsController, PagesController, ReportsController],
  providers: [ChatGateway, ScoreGateway],
})
class RoutesModule {}

const callers = [
  'nobody',
  'public', // the organization's public token
  'account', // signed up, and not a member
  'no role',
  'guest',
  'moderator',
  'writer',
  'manager',
  'owner',
] as const;
type Caller = typeof callers[number];
const from = (caller: Caller) => callers.slice(callers.indexOf(caller));
const anyone = from('nobody');
const staff = from('moderator');

describe('who can use a route', () => {
  const { module, app, signer, org, request } = useTestingModule(async () => {
    const module = await createTestingModule({
      imports: [RoutesModule, createEntityModule(RouteNote)],
    });
    const { organization } = await createTestOrganization(module);
    return {
      module,
      org: { id: organization.id },
      signer: module.get(JwtSignerService),
    };
  });

  const tokens: Partial<Record<Caller, string>> = {};
  const db = () => module.get(DataSource);

  const signUp = async (roles?: Role[]) => {
    const { id } = await module
      .get<AuthService>(AuthService)
      .createUserWithPassword(fakeUser());
    if (roles) {
      const members = db().getRepository(Member);
      await members.insert({ userId: id, organizationId: org.id, roles });
    }
    return id;
  };

  beforeAll(async () => {
    tokens.public = await signer.sign({ organizationId: org.id });
    tokens.account = await signer.sign({ userId: await signUp() });
    for (const caller of from('no role')) {
      tokens[caller] = await signer.sign({
        userId: await signUp(caller === 'no role' ? [] : [caller as Role]),
        organizationId: org.id,
      });
    }
  });

  const send = async (caller: Caller, route: string, body?: object) => {
    const [method, path] = route.split(' ');
    const test = request[
      method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete'
    ](`/${path}`);
    const token = tokens[caller];
    if (token) {
      void test.set('Authorization', `Bearer ${token}`);
    }
    return await (method === 'GET' ? test : test.send(body ?? {}));
  };

  const whoCanUse = async (route: string, body?: object) => {
    const allowed: Caller[] = [];
    for (const caller of callers) {
      const { status } = await send(caller, route, body);
      if (status !== 401 && status !== 403) {
        allowed.push(caller);
      }
    }
    return allowed;
  };

  describe("an app's own route", () => {
    it.each<[string, readonly Caller[]]>([
      ['GET bookings', staff],
      ['POST bookings', staff],
      ['GET bookings/opening-hours', anyone],
      ['GET bookings/shared/right', anyone],
      ['POST bookings/send', from('manager')],
      ['GET bookings/members', from('guest')],
      // marked on the controller, and on the route
      ['GET pages', anyone],
      ['PUT pages', from('writer')],
      ['GET reports', ['owner']],
      ['GET reports/summary', anyone],
      // added with `controller.extend`
      ['POST route-note/none/refresh', staff],
      ['GET route-note/latest/title', anyone],
    ])('%s', async (route, expected) => {
      expect(await whoCanUse(route)).toEqual(expected);
    });

    it('is the same however the address is written', async () => {
      for (const route of ['GET bookings/', 'GET BOOKINGS', 'GET bookings?x']) {
        expect(await whoCanUse(route)).toEqual(staff);
      }
    });

    it('a public one knows who sent a token', async () => {
      const { body } = await send('owner', 'GET bookings/opening-hours');
      expect(body.userId).toEqual(expect.stringMatching(/^user_/));
      const nobody = await send('nobody', 'GET bookings/opening-hours');
      expect(nobody.body.userId).toBeNull();
    });

    it("one that checks its own token isn't given Caliobase's", async () => {
      const { body } = await send('owner', 'GET bookings/shared/right');
      expect(body).toEqual({ user: null });
      const wrong = await send('owner', 'GET bookings/shared/wrong');
      expect(wrong.body.message).toBe('wrong link');
      const { status } = await request
        .get('/bookings/shared/right')
        .set('Authorization', 'Bearer something-of-its-own');
      expect(status).toBe(200);
    });
  });

  describe("Caliobase's own routes", () => {
    const routes = (): string[] =>
      [...module.get(ModulesContainer).values()]
        .flatMap(({ controllers }) => [...controllers.values()])
        .map(({ metatype }) => metatype as Type)
        .filter((type) =>
          [
            'auth',
            'organization',
            'root',
            'machine-auth',
            'object-storage',
          ].includes(Reflect.getMetadata('path', type))
        )
        .flatMap((type) =>
          Object.getOwnPropertyNames(type.prototype)
            .map((name) => type.prototype[name])
            .filter((handler) => Reflect.hasMetadata('method', handler))
            .map((handler) => {
              const method = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'][
                Reflect.getMetadata('method', handler)
              ];
              const path = Reflect.getMetadata('path', handler);
              return `${method} ${[Reflect.getMetadata('path', type), path]
                .filter((part) => part && part !== '/')
                .join('/')}`;
            })
        );

    it('are for staff or a higher role, except these', async () => {
      const open: string[] = [];
      for (const route of routes()) {
        // an open one can still refuse, but not for the person's role
        const { body } = await send('public', route.replace(/:\w+/g, 'none'));
        if (!String(body?.message).startsWith('only members')) {
          open.push(route);
        }
      }
      expect(open.sort()).toEqual(
        [
          'GET root',
          'POST root',
          'POST auth/social/authUrl',
          'GET auth/social/authUrl/return',
          'POST auth/social/authUrl/return',
          'POST auth/social/validate',
          'POST auth/user/create',
          'POST auth/user/createWithoutPassword',
          'GET auth/user/existsWithEmail',
          'POST auth/user/login',
          'POST auth/user/sendOtpByEmail',
          'POST auth/user/loginWithOtp',
          'POST auth/user/password/emailResetToken',
          'POST auth/user/password/resetWithToken',
          'GET auth/me',
          'DELETE auth/me',
          'PATCH auth/me/password',
          'GET auth/me/memberships',
          'POST organization',
          'POST organization/invitation/:token/claim',
          'POST organization/token',
          'POST organization/:id/token',
          'GET organization/invitation/:token',
          'POST machine-auth/exchange',
          'POST machine-auth/oidc/exchange',
        ].sort()
      );
    });

    it('the ones for an account need one', async () => {
      for (const route of [
        'DELETE auth/me',
        'PATCH auth/me/password',
        'GET auth/me/memberships',
        'POST organization',
        'POST organization/invitation/none/claim',
      ]) {
        const body = { currentPassword: 'x', newPassword: 'x', profile: null };
        expect((await send('public', route, body)).status).toBe(401);
      }
    });

    it('a person who only signed up can use their own account', async () => {
      for (const route of ['GET auth/me', 'GET auth/me/memberships']) {
        expect((await send('account', route)).status).toBe(200);
      }
    });

    it.each<[string, readonly Caller[]]>([
      ['POST object-storage', staff],
      ['POST object-storage/none/complete', staff],
      ['POST object-storage/none/refresh-urls', staff],
      ['POST organization/invitation', staff],
      ['GET organization/member', from('manager')],
      ['GET machine-auth/tokens', ['owner']],
    ])('%s', async (route, expected) => {
      expect(await whoCanUse(route)).toEqual(expected);
    });
  });

  it('the account, member and machine routes answer real requests', async () => {
    const call = async (
      route: string,
      token: string | undefined,
      body?: object
    ) => {
      const [method, path] = route.split(' ');
      const test = request[
        method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete'
      ](`/${path}`);
      if (token) {
        void test.set('Authorization', `Bearer ${token}`);
      }
      const { status, body: answer } = await test.send(body);
      expect([route, status]).toEqual([route, method === 'POST' ? 201 : 200]);
      return answer;
    };

    // a new person is invited, joins, and becomes a writer
    const details = fakeUser();
    const signedUp = await call('POST auth/user/create', undefined, details);
    const { id } = signedUp.user;
    const account = signedUp.accessToken;
    const invitation = await call(
      'POST organization/invitation',
      tokens.manager,
      { roles: ['moderator'] }
    );
    const address = `organization/invitation/${invitation.token}`;
    await call(`GET ${address}`, undefined);
    await call(`POST ${address}/claim`, account);
    const memberships = await call('GET auth/me/memberships', account);
    expect(memberships).toMatchObject([{ roles: ['moderator'] }]);
    const member = await call(`POST organization/${org.id}/token`, account);
    expect(await call('GET bookings', member.accessToken)).toBeTruthy();
    await call(`PATCH organization/member/${id}`, tokens.owner, {
      roles: ['writer'],
    });
    const found = await call(`GET organization/member/${id}`, tokens.manager);
    expect(found.roles).toEqual(['writer']);
    const members = await call('GET organization/member', tokens.manager);
    expect(members.map((one: Member) => one.userId)).toContain(id);

    // they change their password, and sign in with it
    await call('PATCH auth/me/password', account, {
      currentPassword: details.password,
      newPassword: 'another one',
    });
    await call('POST auth/user/login', undefined, {
      email: details.email,
      password: 'another one',
    });

    // a machine gets a token, uses it, and loses it
    const made = await call('POST machine-auth/tokens', tokens.owner, {
      name: 'robot',
      roles: ['moderator'],
    });
    const pass = await call('POST machine-auth/exchange', made.token);
    await call('GET bookings', pass.accessToken);
    const listed = await call('GET machine-auth/tokens', tokens.owner);
    const ids = listed.map((token: { id: string }) => token.id);
    expect(ids).toContain(made.machineAccessToken.id);
    const one = `machine-auth/tokens/${made.machineAccessToken.id}`;
    await call(`DELETE ${one}`, tokens.owner);
    const { status } = await request
      .post('/machine-auth/exchange')
      .set('Authorization', `Bearer ${made.token}`);
    expect(status).toBe(401);

    await call(`DELETE organization/member/${id}`, tokens.owner);
    await call('DELETE auth/me', account);
  });

  it.each<[string, readonly Caller[]]>([
    ['GET route-note', from('public').filter((c) => c !== 'account')],
    ['GET route-note/none', from('public').filter((c) => c !== 'account')],
    // refused for who is asking, before anything says what the body lacks
    ['POST route-note', from('writer')],
    ['PATCH route-note/none', from('writer')],
    ['DELETE route-note/none', from('writer')],
  ])("a record type's rule decides first: %s", async (route, expected) => {
    expect(await whoCanUse(route)).toEqual(expected);
  });

  describe('a websocket message', () => {
    /** As Nest does it: without the guards that are for every route. */
    const canSend = async (
      type: Type,
      name: string,
      token?: string,
      handshake: object = { auth: { token }, headers: {} }
    ) => {
      const [moduleKey] = [...module.get(ModulesContainer).entries()].find(
        ([, { metatype }]) => metatype === RoutesModule
      ) as [string, unknown];
      const instance = app.get(type);
      const guards = new GuardsContextCreator(
        (app as unknown as { container: never }).container
      ).create(instance, instance[name], moduleKey);
      try {
        return await new GuardsConsumer().tryActivate(
          guards,
          [{ handshake }, { message: 'hello' }],
          instance,
          instance[name],
          'ws' as ReturnType<ExecutionContext['getType']>
        );
      } catch {
        return false;
      }
    };

    it.each<[string, Type, string, readonly Caller[]]>([
      ['with no mark', ChatGateway, 'ask', staff],
      ['for a role', ChatGateway, 'clear', ['owner']],
      ['that is public', ChatGateway, 'ping', anyone],
      ['of a public gateway', ScoreGateway, 'score', anyone],
    ])('%s', async (_, type, name, expected) => {
      const allowed: Caller[] = [];
      for (const caller of callers) {
        if (await canSend(type, name, tokens[caller])) {
          allowed.push(caller);
        }
      }
      expect(allowed).toEqual(expected);
    });

    it('can have its token in a header', async () => {
      const authorization = `Bearer ${tokens.owner}`;
      for (const [handshake, expected] of [
        [{ headers: { authorization } }, true],
        [{ headers: {} }, false],
        [undefined, false],
      ] as const) {
        expect(
          await canSend(ChatGateway, 'ask', undefined, handshake as object)
        ).toBe(expected);
      }
    });
  });

  it('nobody can join by themselves', async () => {
    const members = await whatIsInserted(db(), Member, async () => {
      const { status, body } = await send(
        'account',
        `POST organization/${org.id}/token`,
        { joinAsGuestIfNotMember: true }
      );
      expect(status).toBe(401);
      expect(body.accessToken).toBeUndefined();
    });
    expect(members).toEqual([]);
  });
});

describe('an app that lets people join as guests', () => {
  const { module, signer, request } = useTestingModule(async () => {
    const module = await createTestingModule({ guestRole: 'guest' });
    return { module, signer: module.get(JwtSignerService) };
  });

  it('makes them one when they ask', async () => {
    const { organization } = await createTestOrganization(module);
    const { id } = await module
      .get<AuthService>(AuthService)
      .createUserWithPassword(fakeUser());
    const token = await signer.sign({ userId: id });
    const members = await whatIsInserted(
      module.get(DataSource),
      Member,
      async () => {
        const { status } = await request
          .post(`/organization/${organization.id}/token`)
          .set('Authorization', `Bearer ${token}`)
          .send({ joinAsGuestIfNotMember: true });
        expect(status).toBe(201);
      }
    );
    expect(members).toMatchObject([{ userId: id }]);
    const member = await module
      .get<OrganizationService>(OrganizationService)
      .getMember(id, organization.id);
    expect(member.roles).toEqual(['guest']);
  });
});
