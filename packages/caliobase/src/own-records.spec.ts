import { Type } from '@nestjs/common';
import {
  Allow,
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
} from 'class-validator';
import {
  Column,
  DataSource,
  JoinTable,
  LessThanOrEqual,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
} from 'typeorm';
import {
  AuthService,
  CaliobaseEntity,
  IgnoreOtherPeople,
  MachineAuthService,
  Member,
  PrimaryGeneratedPrefixedNanoIdColumn,
  RelationController,
  Role,
  User,
} from '.';
import { JwtSignerService } from './auth/jwt-signer.service';
import { createEntityModule } from './entity-module/createEntityModule';
import {
  createTestingModule,
  createTestOrganization,
  useTestingModule,
} from './test/createTestingModule';
import { fakeUser } from './test/fakeUser';

const staff = {
  effect: 'allow' as const,
  action: '*' as const,
  users: { role: 'moderator' as const },
};
const own = {
  effect: 'allow' as const,
  action: '*' as const,
  items: ({ user }: { user: { user: User | null } }) => ({
    userId: user.user?.id,
  }),
};

@CaliobaseEntity<Follow>({
  entity: { name: 'own_follow' },
  controller: { name: 'own-follow' },
  accessPolicy: [staff, own],
})
class Follow {
  @PrimaryColumn()
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user!: User;

  @PrimaryColumn()
  showId!: string;

  @Column()
  @IsBoolean()
  notify!: boolean;
}

/** As an app does for people's names: outside of any organization. */
@CaliobaseEntity<Nickname>({
  entity: { name: 'own_nickname' },
  controller: { name: 'own-nickname' },
  accessPolicy: [own],
  organizationOwner: false,
})
class Nickname {
  @PrimaryColumn()
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user!: User;

  @Column()
  @IsString()
  name!: string;
}

@CaliobaseEntity<Phone>({
  entity: { name: 'own_phone' },
  controller: { name: 'own-phone' },
  accessPolicy: [staff, { effect: 'allow', action: ['create', 'update'] }],
})
class Phone {
  @PrimaryGeneratedPrefixedNanoIdColumn('ownphone')
  id!: string;

  @Column()
  @IsString()
  platform!: string;

  @Column({ nullable: true })
  @IsString()
  @IsOptional()
  @IgnoreOtherPeople()
  userId?: string;

  @Allow()
  @IsOptional()
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  user?: User;
}

/** Anyone in the organization can add one, and it has to be live already. */
@CaliobaseEntity<Comment>({
  entity: { name: 'own_comment' },
  controller: { name: 'own-comment' },
  accessPolicy: [
    staff,
    {
      effect: 'allow',
      action: ['create', 'get', 'list'],
      users: { role: 'guest' },
      items: () => ({ from: LessThanOrEqual('2026'), hidden: false }),
    },
  ],
})
class Comment {
  @PrimaryGeneratedPrefixedNanoIdColumn('owncom')
  id!: string;

  @Column()
  @IsString()
  from!: string;

  @Column({ default: false })
  @IsBoolean()
  @IsOptional()
  hidden!: boolean;

  @Column({ nullable: true })
  @IsString()
  @IsOptional()
  authorId?: string;

  @ManyToOne(() => User)
  author?: User;
}

@CaliobaseEntity<Page>({
  entity: { name: 'own_page' },
  controller: { name: 'own-page' },
  accessPolicy: [staff],
})
class Page {
  @PrimaryGeneratedPrefixedNanoIdColumn('ownpage')
  id!: string;

  @Column()
  @IsString()
  title!: string;

  @Allow()
  @IsOptional()
  @RelationController()
  @OneToMany(() => Block, (block) => block.page, { cascade: true, eager: true })
  blocks?: Block[];

  @Allow()
  @IsOptional()
  @ManyToMany(() => Label, { cascade: true, eager: true })
  @JoinTable({ name: 'own_page_labels' })
  labels?: Label[];
}

/** Moderators can't change or see a block that is for managers. */
@CaliobaseEntity<Block>({
  entity: { name: 'own_block' },
  controller: { name: 'own-block' },
  accessPolicy: [
    { effect: 'allow', action: '*', users: { role: 'manager' } },
    {
      effect: 'allow',
      action: ['get', 'list'],
      users: { role: 'moderator' },
      items: { secret: false },
    },
    {
      effect: 'allow',
      action: ['create', 'update', 'delete'],
      users: { role: 'moderator' },
      items: { secret: false, locked: false },
    },
  ],
})
class Block {
  @PrimaryColumn()
  pageId!: string;

  @ManyToOne(() => Page, (page) => page.blocks, {
    onDelete: 'CASCADE',
    orphanedRowAction: 'delete',
  })
  page!: unknown;

  @PrimaryColumn()
  @IsString()
  position!: string;

  @Column()
  @IsString()
  text!: string;

  @Column({ type: 'jsonb', default: {} })
  @IsObject()
  @IsOptional()
  style?: object;

  @Column({ default: false })
  @IsBoolean()
  @IsOptional()
  locked!: boolean;

  @Column({ default: false })
  @IsBoolean()
  @IsOptional()
  secret!: boolean;
}

@CaliobaseEntity<Label>({
  entity: { name: 'own_label' },
  controller: { name: 'own-label' },
  accessPolicy: [staff],
})
class Label {
  @PrimaryGeneratedPrefixedNanoIdColumn('ownlabel')
  id!: string;

  @Column()
  @IsString()
  title!: string;
}

type Person = { userId?: string; organizationId?: string };

describe('saving records', () => {
  const { module, org, other, signer, request } = useTestingModule(async () => {
    const module = await createTestingModule({
      imports: [Follow, Nickname, Phone, Comment, Page, Block, Label].map(
        (type) => createEntityModule(type as Type<object>)
      ),
    });
    return {
      module,
      org: await createTestOrganization(module),
      other: await createTestOrganization(module),
      signer: module.get(JwtSignerService),
    };
  });

  const db = () => module.get(DataSource);
  const repository = <T extends object>(type: Type<T>) =>
    db().getRepository<T>(type);

  const send = async (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    who: Person | string,
    body?: object
  ) => {
    const token = typeof who === 'string' ? who : await signer.sign(who);
    const { status, body: json } = await request[method](path)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
    return { status, body: json };
  };

  const join = async (roles: Role[], organization = org.organization) => {
    const { id } = await module
      .get<AuthService>(AuthService)
      .createUserWithPassword(fakeUser());
    const organizationId = organization.id;
    await repository(Member).insert({ userId: id, organizationId, roles });
    return { userId: id, organizationId };
  };

  let alice: Required<Person>;
  let bob: Required<Person>;
  let moderator: Required<Person>;
  let manager: Required<Person>;
  let visitor: Person;
  let machine: string;
  let machineToken: string;

  beforeAll(async () => {
    alice = await join(['guest']);
    bob = await join(['guest']);
    moderator = await join(['moderator']);
    manager = await join(['manager']);
    visitor = { organizationId: org.organization.id };
    const machines = module.get<MachineAuthService>(MachineAuthService);
    const { token } = await machines.createMachineToken(org.owner, {
      name: 'robot',
      roles: ['owner'],
    });
    machineToken = token;
    machine = (await machines.exchangeMachineToken(token)).accessToken;
  });

  describe.each(['follow', 'nickname'] as const)("a person's %s", (kind) => {
    const type: Type<Follow | Nickname> = kind === 'follow' ? Follow : Nickname;
    const [first, second] =
      kind === 'follow'
        ? [{ notify: false }, { notify: true }]
        : [{ name: 'Al' }, { name: 'Ally' }];
    const pathOf = ({ userId }: Required<Person>) =>
      `/own-${kind}/${userId}${kind === 'follow' ? '/show' : ''}`;
    // what an organization doesn't own needs the account's own token
    const as = (person: Person) =>
      kind === 'follow' ? person : { userId: person.userId };
    const saved = ({ userId }: Required<Person>) =>
      repository(type).findOneBy({ userId });

    beforeEach(async () => {
      await repository(type).deleteAll();
    });

    it.each(['post', 'put'] as const)(
      'is theirs to %s again',
      async (method) => {
        for (const values of [first, second]) {
          const { body } = await send(method, pathOf(alice), as(alice), values);
          expect(body.item).toMatchObject({ userId: alice.userId, ...values });
          expect(await saved(alice)).toMatchObject(values);
        }
      }
    );

    it('is theirs to read, change and delete', async () => {
      await send('post', pathOf(alice), as(alice), first);
      const read = await send('get', pathOf(alice), as(alice));
      expect(read.body.item).toMatchObject(first);
      await send('patch', pathOf(alice), as(alice), second);
      expect(await saved(alice)).toMatchObject(second);
      await send('delete', pathOf(alice), as(alice));
      expect(await saved(alice)).toBeNull();
    });

    it("can't be made, changed, read or deleted by anyone else", async () => {
      for (const person of [as(bob), as(visitor), visitor]) {
        for (const method of ['post', 'put'] as const) {
          const { status } = await send(method, pathOf(alice), person, second);
          expect(status).toBe(401);
          expect(await saved(alice)).toBeNull();
        }
      }
      await send('post', pathOf(alice), as(alice), first);
      for (const person of [as(bob), as(visitor), visitor]) {
        for (const method of ['post', 'put', 'patch', 'delete'] as const) {
          await send(method, pathOf(alice), person, second);
          expect(await saved(alice)).toMatchObject(first);
        }
        for (const path of [pathOf(alice), `/own-${kind}`]) {
          const { body } = await send('get', path, person);
          expect(JSON.stringify(body)).not.toContain(alice.userId);
        }
      }
    });

    it("can't be given to someone else", async () => {
      for (const method of ['post', 'put', 'patch'] as const) {
        for (const naming of [
          { userId: alice.userId },
          { user: { id: alice.userId } },
        ]) {
          await send(method, pathOf(bob), as(bob), { ...second, ...naming });
          expect(await saved(alice)).toBeNull();
        }
      }
    });
  });

  it('staff can make a record for someone else', async () => {
    const path = `/own-follow/${alice.userId}/by-staff`;
    for (const method of ['post', 'put'] as const) {
      await repository(Follow).delete({ showId: 'by-staff' });
      const { body } = await send(method, path, moderator, { notify: true });
      expect(body.item).toMatchObject({ userId: alice.userId });
    }
    // it isn't their own, so this is not the way to change it
    const again = await send('post', path, moderator, { notify: false });
    expect(again.status).toBe(409);
  });

  it("a rule's other conditions are for new records too", async () => {
    const post = async (body: object, who = alice) =>
      (await send('post', '/own-comment', who, body)).status;
    // the database fills in `hidden`
    expect(await post({ from: '2025' })).toBe(201);
    const before = await repository(Comment).count();
    expect(await post({ from: '2030' })).toBe(401);
    expect(await post({ from: '2025', hidden: true })).toBe(401);
    expect(await repository(Comment).count()).toBe(before);
    expect(await post({ from: '2030', hidden: true }, moderator)).toBe(201);
  });

  describe('naming a person', () => {
    const comment = (authorId: string) => ({ from: '2025', authorId });

    it('only staff can name someone else', async () => {
      const post = async (who: Person, authorId: string) =>
        (await send('post', '/own-comment', who, comment(authorId))).status;
      expect(await post(alice, alice.userId)).toBe(201);
      expect(await post(bob, alice.userId)).toBe(401);
      expect(await post(moderator, alice.userId)).toBe(201);
    });

    it('a record can be saved without the name instead', async () => {
      const userIdOf = async (id: string) =>
        (await repository(Phone).findOneByOrFail({ id })).userId;
      for (const who of [bob, visitor]) {
        for (const naming of [
          { userId: alice.userId },
          { user: { id: alice.userId } },
          { userId: bob.userId, user: { id: alice.userId } },
        ]) {
          const phone = { platform: 'ios', ...naming };
          const made = await send('post', '/own-phone', who, phone);
          expect(made.status).toBe(201);
          const { id } = made.body.item;
          expect(await userIdOf(id)).not.toBe(alice.userId);
          const path = `/own-phone/${id}`;
          expect((await send('patch', path, who, phone)).status).toBe(200);
          expect(await userIdOf(id)).not.toBe(alice.userId);
        }
      }
    });

    it('a phone keeps its person after they sign out', async () => {
      const made = await send('post', '/own-phone', visitor, {
        platform: 'ios',
      });
      const path = `/own-phone/${made.body.item.id}`;
      const named = { platform: 'ios', userId: bob.userId };
      const signedIn = await send('patch', path, bob, named);
      expect(signedIn.body.items).toMatchObject([{ userId: bob.userId }]);
      const signedOut = await send('patch', path, visitor, { platform: '26' });
      expect(signedOut.body.items).toMatchObject([
        { platform: '26', userId: bob.userId },
      ]);
    });
  });

  describe('a linked record', () => {
    const newPage = async (body: object = {}) => {
      const made = await send('post', '/own-page', manager, {
        title: 'About',
        blocks: [
          { position: '1', text: 'one' },
          { position: '2', text: 'two' },
        ],
        ...body,
      });
      expect(made.status).toBe(201);
      return made.body.item as Page & { blocks: Block[]; labels: Label[] };
    };
    const setOrganization = (pageId: string, id: string | null) =>
      db().query(
        `UPDATE own_block SET "organizationId" = $2 WHERE "pageId" = $1 AND position = '1'`,
        [pageId, id]
      );
    const block = async (pageId: string, position = '1') =>
      (await repository(Block).findOneBy({ pageId, position })) as
        | (Block & { organizationId: string | null })
        | null;
    const patch = (id: string, body: object, who: Person = moderator) =>
      send('patch', `/own-page/${id}`, who, body);
    const blocks = (text: string) => [
      { position: '1', text },
      { position: '2', text: 'two' },
    ];

    it('with no organization gets one when it is changed', async () => {
      const { id } = await newPage();
      await setOrganization(id, null);
      const { status, body } = await patch(id, { blocks: blocks('changed') });
      expect(status).toBe(200);
      expect(body.items[0].blocks).toMatchObject([
        { text: 'changed' },
        { text: 'two' },
      ]);
      expect(await block(id)).toMatchObject({
        text: 'changed',
        organizationId: org.organization.id,
      });
    });

    it("of another organization can't be changed", async () => {
      const { id } = await newPage();
      await setOrganization(id, other.organization.id);
      const { status } = await patch(id, {
        title: 'Changed',
        blocks: blocks('changed'),
      });
      expect(status).toBe(404);
      expect(await block(id)).toMatchObject({ text: 'one' });
      expect(await repository(Page).countBy({ id, title: 'About' })).toBe(1);
      // the same answer, so it doesn't say what is there
      expect((await patch(id, { blocks: blocks('one') })).status).toBe(404);
    });

    it("that the rule's items leave out can't be changed", async () => {
      for (const organizationId of [org.organization.id, null]) {
        const { id } = await newPage();
        await repository(Block).update({ pageId: id }, { locked: true });
        await setOrganization(id, organizationId);
        const change = { title: 'Changed', blocks: blocks('changed') };
        expect((await patch(id, change)).status).toBe(401);
        expect(await block(id)).toMatchObject({ text: 'one' });
        expect(await repository(Page).countBy({ id, title: 'About' })).toBe(1);

        // sent back as it was, it isn't a change
        const [page] = (await patch(id, { title: 'x' })).body.items;
        const same = await patch(id, { title: 'Changed', blocks: page.blocks });
        expect(same.status).toBe(200);
        expect(await block(id)).toMatchObject({ text: 'one', locked: true });
        expect((await patch(id, change, manager)).status).toBe(200);
      }
    });

    it("can't be added or removed against its rule", async () => {
      const { id } = await newPage();
      const locked = { position: '3', text: 'x', locked: true };
      const adding = { blocks: [...blocks('one'), locked] };
      expect((await patch(id, adding)).status).toBe(401);
      expect(await block(id, '3')).toBeNull();

      await repository(Block).update(
        { pageId: id, position: '1' },
        { locked: true }
      );
      const removing = { blocks: [{ position: '2', text: 'two' }] };
      expect((await patch(id, removing)).status).toBe(401);
      expect(await block(id)).not.toBeNull();
      expect((await patch(id, removing, manager)).status).toBe(200);
      expect(await block(id)).toBeNull();
    });

    it('that they cannot see stays, and is not mentioned', async () => {
      const { id } = await newPage();
      await repository(Block).update(
        { pageId: id, position: '2' },
        { secret: true }
      );
      const { body } = await send('get', `/own-page/${id}`, moderator);
      expect(body.item.blocks).toHaveLength(1);
      const saved = await patch(id, {
        blocks: [{ position: '1', text: 'new' }],
      });
      expect(saved.status).toBe(200);
      expect(saved.body.items[0].blocks).toMatchObject([{ text: 'new' }]);
      expect(saved.body.items[0].blocks).toHaveLength(1);
      expect(await block(id)).toMatchObject({ text: 'new' });
      expect(await block(id, '2')).toMatchObject({ text: 'two' });
    });

    it('stays as it is when another organization links to it too', async () => {
      const page = await newPage({ labels: [{ title: 'Shared' }] });
      const labelId = page.labels[0].id;
      await db().query(
        `UPDATE own_label SET "organizationId" = NULL WHERE id = $1`,
        [labelId]
      );
      const rename = { labels: [{ id: labelId, title: 'Ours' }] };
      const theirs = await repository(Page).save(
        repository(Page).create({
          title: 'Theirs',
          organization: { id: other.organization.id },
        } as object)
      );
      const link = [theirs.id, labelId];
      await db().query('INSERT INTO own_page_labels VALUES ($1, $2)', link);
      expect((await patch(page.id, rename)).status).toBe(401);
      await db().query(
        'DELETE FROM own_page_labels WHERE "ownPageId" = $1 AND "ownLabelId" = $2',
        link
      );
      expect((await patch(page.id, rename)).status).toBe(200);
      const label = { id: labelId, title: 'Ours' };
      expect(await repository(Label).countBy(label)).toBe(1);
    });

    it('sent twice in one list is a 409', async () => {
      const { id } = await newPage();
      const twice = [
        { position: '9', text: 'a' },
        { position: '9', text: 'b' },
      ];
      expect((await patch(id, { blocks: twice })).status).toBe(409);
      const made = { title: 'x', blocks: twice };
      expect((await send('post', '/own-page', manager, made)).status).toBe(409);
      expect(await block(id)).toMatchObject({ text: 'one' });
    });

    it("that isn't there is a 404 at its parent's address", async () => {
      const { id } = await newPage();
      for (const method of ['patch', 'delete'] as const) {
        const path = `/own-page/${id}/blocks/none`;
        const body = method === 'patch' ? { text: 'x' } : undefined;
        expect((await send(method, path, moderator, body)).status).toBe(404);
      }
    });
  });

  describe("a machine's pass", () => {
    const organization = () => `/organization/${org.organization.id}`;

    it("can't be exchanged for another token", async () => {
      for (const path of ['/organization', organization()]) {
        const body = { joinAsGuestIfNotMember: true };
        const result = await send('post', `${path}/token`, machine, body);
        expect(result.status).toBe(401);
        expect(result.body.accessToken).toBeUndefined();
        const inAddress = await request
          .post(`${path}/token?authToken=${machine}`)
          .send(body);
        expect(inAddress.status).toBe(401);
      }
      const made = await send('post', '/machine-auth/tokens', machine, {
        name: 'another',
      });
      expect(made.status).toBe(401);
    });

    it("can't let anyone in, or use an account's own routes", async () => {
      const roles = { roles: ['owner'] };
      const member = `/organization/member/${bob.userId}`;
      for (const [method, path, body] of [
        ['post', '/organization/invitation', roles],
        ['patch', member, roles],
        [
          'patch',
          '/auth/me/password',
          { currentPassword: 'x', newPassword: 'x' },
        ],
        ['delete', '/auth/me', undefined],
      ] as const) {
        expect((await send(method, path, machine, body)).status).toBe(401);
      }
      const bobs = { userId: bob.userId, organizationId: bob.organizationId };
      expect((await repository(Member).findOneByOrFail(bobs)).roles).toEqual([
        'guest',
      ]);
    });

    it('works for records, and is replaced with the machine token', async () => {
      const { accessToken } = await module
        .get<MachineAuthService>(MachineAuthService)
        .exchangeMachineToken(machineToken);
      for (const pass of [machine, accessToken]) {
        const body = { title: 'From a machine' };
        expect((await send('post', '/own-page', pass, body)).status).toBe(201);
        expect((await send('get', '/auth/me', pass)).status).toBe(200);
      }
    });

    it("doesn't stop people from getting a token", async () => {
      for (const person of [alice, visitor]) {
        const path = `${organization()}/token`;
        expect((await send('post', path, person)).status).toBe(201);
      }
    });
  });
});
