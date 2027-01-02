import { Type, UnauthorizedException } from '@nestjs/common';
import { Allow, IsBoolean, IsOptional, IsString } from 'class-validator';
import {
  Column,
  DataSource,
  Entity,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
  SelectQueryBuilder,
  Unique,
} from 'typeorm';
import {
  Acl,
  CaliobaseEntity,
  EntityAcl,
  Member,
  ObjectStorageObject,
  Organization,
  OrganizationService,
  PolicyStatements,
  PrimaryGeneratedPrefixedNanoIdColumn,
  QueryProperty,
  RelationController,
  Role,
  User,
} from '.';
import { JwtSignerService } from './auth/jwt-signer.service';
import { createEntityModule } from './entity-module/createEntityModule';
import { CaliobaseEntitiesModule } from './entity-module/entities-module.module';
import {
  createGuestUser,
  createTestOrganization,
  createTestingModule,
  createTestUserWithRole,
  useTestingModule,
} from './test/createTestingModule';
import { fakeUser } from './test/fakeUser';
import { whatIsInserted } from './test/whatIsInserted';

/**
 * Every test here uses two organizations, "A" and "B", real requests and
 * PostgreSQL. Each only works with its own records.
 */

const managers: PolicyStatements<unknown>[number] = {
  effect: 'allow',
  action: '*',
  users: { role: 'manager' },
};
const publicRead: PolicyStatements<unknown>[number] = {
  effect: 'allow',
  action: ['get', 'list'],
};

@CaliobaseEntity<Picture>({
  entity: { name: 'sep_picture' },
  controller: { name: 'sep-picture' },
  accessPolicy: [managers, publicRead],
})
class Picture {
  @PrimaryGeneratedPrefixedNanoIdColumn('seppic')
  id!: string;

  @Column()
  @IsString()
  @QueryProperty()
  title!: string;

  @Column({ nullable: true })
  @IsString()
  @IsOptional()
  galleryId?: string;

  @Allow()
  @IsOptional()
  @ManyToOne(() => Gallery, (gallery) => gallery.pictures)
  gallery?: unknown;
}

@CaliobaseEntity<Gallery>({
  entity: { name: 'sep_gallery' },
  controller: { name: 'sep-gallery' },
  accessPolicy: [managers, publicRead],
})
class Gallery {
  @PrimaryGeneratedPrefixedNanoIdColumn('sepgal')
  id!: string;

  @Column()
  @IsString()
  title!: string;

  @Allow()
  @IsOptional()
  @OneToMany(() => Picture, (picture) => picture.gallery, { cascade: true })
  pictures?: Picture[];
}

@CaliobaseEntity<Staff>({
  entity: { name: 'sep_staff' },
  controller: { name: 'sep-staff' },
  accessPolicy: [managers, publicRead],
})
class Staff {
  @PrimaryGeneratedPrefixedNanoIdColumn('sepstaff')
  id!: string;

  @Column()
  @IsString()
  name!: string;

  @Column({ nullable: true })
  @IsString()
  @IsOptional()
  pictureId?: string;

  @Allow()
  @IsOptional()
  @ManyToOne(() => Picture, { eager: true })
  picture?: Picture;

  @Column({ nullable: true })
  @IsString()
  @IsOptional()
  fileId?: string;

  @ManyToOne(() => ObjectStorageObject, { eager: true })
  file?: ObjectStorageObject;
}

/** Editors of a page may use tags, and only managers may change them. */
@CaliobaseEntity<Tag>({
  entity: { name: 'sep_tag' },
  controller: { name: 'sep-tag' },
  accessPolicy: [
    managers,
    { effect: 'allow', action: ['get', 'list'], items: { hidden: false } },
  ],
})
class Tag {
  @PrimaryGeneratedPrefixedNanoIdColumn('septag')
  id!: string;

  @Column()
  @IsString()
  title!: string;

  @Column({ default: false })
  @IsBoolean()
  @IsOptional()
  hidden!: boolean;
}

@Unique('sep_page_slug', ['organizationId', 'slug'])
@CaliobaseEntity<Page>({
  entity: { name: 'sep_page' },
  controller: { name: 'sep-page', defaultFindParams: { relations: ['tags'] } },
  accessPolicy: [
    { effect: 'allow', action: '*', users: { role: 'writer' } },
    { effect: 'allow', action: ['get', 'list'], items: { published: true } },
  ],
})
class Page {
  @PrimaryGeneratedPrefixedNanoIdColumn('seppage')
  id!: string;

  // provided by caliobase
  organizationId!: string;

  @Column()
  @IsString()
  title!: string;

  @Column()
  @IsString()
  @QueryProperty()
  slug!: string;

  @Column({ default: false })
  @IsBoolean()
  @IsOptional()
  published!: boolean;

  @Column({ nullable: true })
  @IsString()
  @IsOptional()
  createdById?: string;

  @ManyToOne(() => User)
  createdBy?: User;

  @Allow()
  @IsOptional()
  @RelationController()
  @QueryProperty()
  @ManyToMany(() => Tag, { cascade: true })
  @JoinTable({ name: 'sep_page_tags' })
  tags?: Tag[];
}

@CaliobaseEntity<Ministry>({
  entity: { name: 'sep_ministry' },
  controller: { name: 'sep-ministry' },
  accessPolicy: [managers, publicRead],
})
class Ministry {
  @PrimaryGeneratedPrefixedNanoIdColumn('sepmin')
  id!: string;

  @Column()
  @IsString()
  title!: string;

  @RelationController()
  @OneToMany(() => Leader, (leader) => leader.ministry)
  leaders?: unknown[];
}

@CaliobaseEntity<Leader>({
  entity: { name: 'sep_leader' },
  controller: { name: 'sep-leader' },
  accessPolicy: [
    managers,
    { effect: 'allow', action: ['get', 'list'], items: { listed: true } },
  ],
})
class Leader {
  @PrimaryGeneratedPrefixedNanoIdColumn('seplead')
  id!: string;

  @Column()
  @IsString()
  name!: string;

  @Column({ default: true })
  @IsBoolean()
  @IsOptional()
  listed!: boolean;

  @Column({ nullable: true })
  @IsString()
  @IsOptional()
  ministryId?: string;

  @ManyToOne(() => Ministry, (ministry) => ministry.leaders)
  ministry?: Ministry;
}

/** A record type whose key is chosen by whoever creates it. */
@CaliobaseEntity<Setting>({
  entity: { name: 'sep_setting' },
  controller: { name: 'sep-setting' },
  accessPolicy: [managers, publicRead],
})
class Setting {
  @PrimaryColumn()
  @IsString()
  @IsOptional()
  key!: string;

  @Column()
  @IsString()
  value!: string;
}

@CaliobaseEntity<Shared>({
  entity: { name: 'sep_shared' },
  controller: { name: 'sep-shared' },
})
class Shared {
  @PrimaryGeneratedPrefixedNanoIdColumn('sepshared')
  id!: string;

  @Column()
  @IsString()
  title!: string;

  @EntityAcl(Shared)
  acl!: Acl<Shared>;
}

/** Lets a request send the owner too. */
@CaliobaseEntity<Loose>({
  entity: { name: 'sep_loose' },
  controller: { name: 'sep-loose' },
  accessPolicy: [managers, publicRead],
})
class Loose {
  @PrimaryGeneratedPrefixedNanoIdColumn('seploose')
  @IsString()
  @IsOptional()
  id!: string;

  @Column()
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  organizationId!: string;
}

describe('separation between organizations', () => {
  const { module, a, b, signer, request } = useTestingModule(async () => {
    const module = await createTestingModule({
      objectStorage: true,
      imports: [
        Picture,
        Gallery,
        Staff,
        Tag,
        Page,
        Leader,
        Ministry,
        Setting,
        Shared,
        Loose,
      ].map((type) => createEntityModule(type as Type<object>)),
    });
    return {
      module,
      a: await createTestOrganization(module),
      b: await createTestOrganization(module),
      signer: module.get(JwtSignerService),
    };
  });

  const as = async (payload: { userId?: string; organizationId?: string }) => {
    const token = await signer.sign(payload);
    const call =
      (method: 'get' | 'post' | 'put' | 'patch' | 'delete') =>
      async (path: string, body?: object) => {
        const test = request[method](path).set(
          'Authorization',
          `Bearer ${token}`
        );
        const { status, body: json } = await (body ? test.send(body) : test);
        return { status, body: json };
      };
    return {
      get: call('get'),
      post: call('post'),
      put: call('put'),
      patch: call('patch'),
      delete: call('delete'),
    };
  };
  type Client = Awaited<ReturnType<typeof as>>;

  let ownerA: Client, ownerB: Client, publicA: Client, publicB: Client;
  const db = () => module.get(DataSource);
  const count = (type: Type<object>, where: object) =>
    db().getRepository(type).countBy(where);
  const made = async (client: Client, path: string, body: object) => {
    const response = await client.post(path, body);
    expect(response).toMatchObject({ status: 201 });
    return response.body.item;
  };
  let n = 0;
  const unique = (name: string) => `${name}-${Date.now()}-${n++}`;
  const newPage = (client: Client, body: object = {}) =>
    made(client, '/sep-page', {
      title: 'About',
      slug: unique('about'),
      ...body,
    });

  beforeAll(async () => {
    ownerA = await as({
      userId: a.owner.user.id,
      organizationId: a.organization.id,
    });
    ownerB = await as({
      userId: b.owner.user.id,
      organizationId: b.organization.id,
    });
    publicA = await as({ organizationId: a.organization.id });
    publicB = await as({ organizationId: b.organization.id });
  });

  describe("each organization's own records", () => {
    it("B can't read A's record", async () => {
      const page = await newPage(ownerA, { published: true });
      const { body } = await ownerB.get(`/sep-page/${page.id}`);
      expect(body.item ?? null).toBeNull();
    });

    it("B can't list A's records", async () => {
      const page = await newPage(ownerA, { published: true });
      const { body } = await ownerB.get(`/sep-page?slug=${page.slug}`);
      expect(body).toMatchObject({ items: [], count: 0 });
    });

    it("B can't change A's record", async () => {
      const page = await newPage(ownerA);
      const { status } = await ownerB.patch(`/sep-page/${page.id}`, {
        title: 'Changed',
      });
      expect(status).toBe(404);
      expect(await count(Page, { id: page.id, title: 'About' })).toBe(1);
    });

    it("B can't delete A's record", async () => {
      const page = await newPage(ownerA);
      const { status } = await ownerB.delete(`/sep-page/${page.id}`);
      expect(status).toBe(404);
      expect(await count(Page, { id: page.id })).toBe(1);
    });

    it('a record belongs to the organization that creates it', async () => {
      const slug = unique('in-a');
      await ownerB.post('/sep-page', {
        title: 'x',
        slug,
        organizationId: a.organization.id,
        organization: { id: a.organization.id },
      });
      expect(
        await count(Page, { slug, organizationId: a.organization.id })
      ).toBe(0);
    });

    it("the public can't see a draft or change a page", async () => {
      const draft = await newPage(ownerA);
      const live = await newPage(ownerA, { published: true });
      const read = await publicA.get(`/sep-page/${draft.id}`);
      expect(read.body.item ?? null).toBeNull();
      expect(
        (await publicA.patch(`/sep-page/${live.id}`, { title: 'x' })).status
      ).toBe(401);
      expect(await count(Page, { id: live.id, title: 'About' })).toBe(1);
    });

    it('both can use the same address when it is unique per organization', async () => {
      const slug = unique('about');
      await newPage(ownerA, { slug });
      await newPage(ownerB, { slug });
      expect(await count(Page, { slug })).toBe(2);
    });
  });

  describe('1. a record type with no access rule', () => {
    it('stops the app from starting, and names every such type', async () => {
      @CaliobaseEntity({ controller: { name: 'sep-forgotten' } })
      class Forgotten {
        @PrimaryGeneratedPrefixedNanoIdColumn('sepforgot')
        id!: string;
      }
      @CaliobaseEntity({ controller: { name: 'sep-forgotten-too' } })
      class ForgottenToo {
        @PrimaryGeneratedPrefixedNanoIdColumn('sepforgot2')
        id!: string;
      }

      expect(() => createEntityModule(Forgotten)).toThrow(
        /'Forgotten' has no access rule/
      );
      await expect(
        CaliobaseEntitiesModule.forRootAsync({
          controllerEntities: [Forgotten, Page, ForgottenToo],
          otherEntities: [],
          profileEntities: { OrganizationProfile: null, UserProfile: null },
        })
      ).rejects.toThrow(/'Forgotten', 'ForgottenToo'/);
    });

    it("stops the app when a type listed at its parent's address has none", () => {
      @CaliobaseEntity<Parent>({
        controller: { name: 'sep-parent' },
        accessPolicy: [publicRead],
      })
      class Parent {
        @PrimaryGeneratedPrefixedNanoIdColumn('sepparent')
        id!: string;

        @RelationController()
        @OneToMany(() => Child, (child) => child.parent)
        children!: unknown[];
      }
      @Entity()
      class Child {
        @PrimaryGeneratedPrefixedNanoIdColumn('sepchild')
        id!: string;

        @ManyToOne(() => Parent)
        parent!: Parent;
      }
      expect(() => createEntityModule(Parent)).toThrow(
        /'Child'.*Parent\.children/
      );
    });

    it('keeps a type that shares by acl working for its own members', async () => {
      const shared = await made(ownerA, '/sep-shared', { title: 'Budget' });
      expect(
        (await ownerA.get(`/sep-shared/${shared.id}`)).body.item
      ).toMatchObject({ title: 'Budget' });
      expect(
        (await ownerA.patch(`/sep-shared/${shared.id}`, { title: 'Budget 2' }))
          .body.items
      ).toHaveLength(1);
      expect(
        (await ownerB.get(`/sep-shared/${shared.id}`)).body.item ?? null
      ).toBeNull();
      expect(
        (await ownerB.patch(`/sep-shared/${shared.id}`, { title: 'x' })).status
      ).toBe(404);
      expect(
        (await ownerA.get(`/sep-shared/${shared.id}`)).body.item
      ).toMatchObject({ title: 'Budget 2' });
    });

    it('does not let a public token use acl records', async () => {
      const shared = await made(ownerA, '/sep-shared', { title: 'Budget' });
      await publicA.patch(`/sep-shared/${shared.id}`, { title: 'Changed' });
      expect(await count(Shared, { id: shared.id, title: 'Budget' })).toBe(1);
      expect((await publicA.get(`/sep-shared/${shared.id}`)).status).toBe(401);
      expect((await publicA.post('/sep-shared', { title: 'x' })).status).toBe(
        401
      );
      await publicA.delete(`/sep-shared/${shared.id}`);
      expect(await count(Shared, { id: shared.id })).toBe(1);
    });

    it("does not let a guest change their organization's acl records", async () => {
      const shared = await made(ownerA, '/sep-shared', { title: 'Budget' });
      const { user } = await createGuestUser(module, a.organization);
      const guest = await as({
        userId: user?.id,
        organizationId: a.organization.id,
      });
      await guest.patch(`/sep-shared/${shared.id}`, { title: 'Changed' });
      expect(await count(Shared, { id: shared.id, title: 'Budget' })).toBe(1);
    });
  });

  describe("2. linking to another organization's record", () => {
    it("refuses a staff record with A's picture ID, and saves nothing", async () => {
      const picture = await made(ownerA, '/sep-picture', { title: 'A' });
      const name = unique('staff');
      const { status } = await ownerB.post('/sep-staff', {
        name,
        pictureId: picture.id,
      });
      expect(status).toBe(404);
      expect(await count(Staff, { name })).toBe(0);
    });

    it.each([
      ['an object', (id: string) => ({ picture: { id } })],
      ['a bare ID', (id: string) => ({ picture: id })],
    ])("refuses A's picture given as %s", async (_, link) => {
      const picture = await made(ownerA, '/sep-picture', { title: 'A' });
      const name = unique('staff');
      const { status } = await ownerB.post('/sep-staff', {
        name,
        ...link(picture.id),
      });
      expect(status).toBe(404);
      expect(await count(Staff, { name })).toBe(0);
    });

    it('gives the same answer for a picture that does not exist', async () => {
      const picture = await made(ownerA, '/sep-picture', { title: 'A' });
      const post = (pictureId: string) =>
        ownerB.post('/sep-staff', { name: 'x', pictureId });
      expect(await post('seppic_none')).toEqual(await post(picture.id));
    });

    it("refuses to change a link to A's picture", async () => {
      const picture = await made(ownerA, '/sep-picture', { title: 'A' });
      const own = await made(ownerB, '/sep-picture', { title: 'B' });
      const staff = await made(ownerB, '/sep-staff', {
        name: 'x',
        pictureId: own.id,
      });
      for (const body of [
        { pictureId: picture.id },
        { picture: { id: picture.id } },
      ]) {
        expect(
          (await ownerB.patch(`/sep-staff/${staff.id}`, body)).status
        ).toBe(404);
      }
      expect(await count(Staff, { id: staff.id, pictureId: own.id })).toBe(1);
    });

    it("refuses a link to A's uploaded file", async () => {
      const file = await db()
        .getRepository(ObjectStorageObject)
        .save({
          id: unique('blob'),
          organization: { id: a.organization.id },
          key: 'k',
          cdnUrl: 'u',
          contentLength: 1,
          contentType: 'text/plain',
          status: 'ready',
        });
      const { status } = await ownerB.post('/sep-staff', {
        name: 'x',
        fileId: file.id,
      });
      expect(status).toBe(404);
    });

    it('refuses a link to a user outside the organization', async () => {
      const slug = unique('by');
      const response = await ownerB.post('/sep-page', {
        title: 'x',
        slug,
        createdById: a.owner.user.id,
      });
      expect(response.status).toBe(404);
      expect(await count(Page, { slug })).toBe(0);
      await newPage(ownerB, { createdById: b.owner.user.id });
    });

    it("refuses A's tag in a many-to-many list, on create and change", async () => {
      const tag = await made(ownerA, '/sep-tag', { title: 'A tag' });
      const slug = unique('tagged');
      expect(
        (
          await ownerB.post('/sep-page', {
            title: 'x',
            slug,
            tags: [{ id: tag.id }],
          })
        ).status
      ).toBe(404);
      expect(await count(Page, { slug })).toBe(0);

      const page = await newPage(ownerB);
      expect(
        (
          await ownerB.patch(`/sep-page/${page.id}`, {
            tags: [{ id: tag.id }],
          })
        ).status
      ).toBe(404);
      expect(
        await db().query('select * from sep_page_tags where "sepTagId" = $1', [
          tag.id,
        ])
      ).toEqual([]);
    });

    it("a nested save keeps to its own organization's tags", async () => {
      const tag = await made(ownerA, '/sep-tag', { title: 'A tag' });
      await ownerB.post('/sep-page', {
        title: 'x',
        slug: unique('nested'),
        tags: [{ id: tag.id, title: 'Changed' }],
      });
      expect(await count(Tag, { id: tag.id, title: 'A tag' })).toBe(1);
    });

    it("a nested save keeps to its own organization's pictures", async () => {
      const picture = await made(ownerA, '/sep-picture', { title: 'A' });
      const title = unique('gallery');
      expect(
        (
          await ownerB.post('/sep-gallery', {
            title,
            pictures: [{ id: picture.id }],
          })
        ).status
      ).toBe(404);
      expect(await count(Gallery, { title })).toBe(0);
      const { galleryId } = await db()
        .getRepository(Picture)
        .findOneByOrFail({ id: picture.id });
      expect(galleryId).toBeNull();
    });

    const links = (...pages: Page[]) =>
      db().query('select * from sep_page_tags where "sepPageId" = any($1)', [
        pages.map(({ id }) => id),
      ]);
    const tagAddress = (page: { id: string }, tag: { id: string }) =>
      `/sep-page/${page.id}/tags/${tag.id}`;

    it("only an organization's own writers can link and unlink at the address", async () => {
      const page = await newPage(ownerA, { published: true });
      const tag = await made(ownerA, '/sep-tag', { title: 'A tag' });
      const address = tagAddress(page, tag);
      const member = async (roles: Role[]) => {
        const { member } = await createTestUserWithRole(
          module,
          a.owner.member,
          roles
        );
        return await as({
          userId: member.userId,
          organizationId: a.organization.id,
        });
      };
      const callers: [string, Client | null, number][] = [
        ['a stranger', null, 401],
        ["A's public token", publicA, 401],
        ["A's guest", await member(['guest']), 401],
        [
          "A's moderator, whom the rule leaves out",
          await member(['moderator']),
          401,
        ],
        ["B's owner", ownerB, 404],
        ["B's public token", publicB, 401],
      ];
      for (const [who, client, refused] of callers) {
        for (const method of ['post', 'delete'] as const) {
          if (method === 'delete') {
            await ownerA.post(address);
          }
          const before = await links(page);
          const { status } = client
            ? await client[method](address)
            : await request[method](address);
          expect([who, method, status]).toEqual([who, method, refused]);
          expect(await links(page)).toEqual(before);
          await ownerA.delete(address);
        }
      }

      for (const client of [ownerA, await member(['writer'])]) {
        expect((await client.post(address)).status).toBe(201);
        expect(await links(page)).toHaveLength(1);
        expect((await client.delete(address)).status).toBe(200);
        expect(await links(page)).toHaveLength(0);
      }
    });

    it("can't link another organization's tag there, in any direction", async () => {
      const tagA = await made(ownerA, '/sep-tag', { title: 'A tag' });
      const tagB = await made(ownerB, '/sep-tag', { title: 'B tag' });
      const pageA = await newPage(ownerA);
      const pageB = await newPage(ownerB);
      for (const [page, tag] of [
        [pageB, tagA],
        [pageA, tagB],
        [pageA, tagA],
        [pageB, { id: 'septag_none' }],
        [{ id: 'seppage_none' }, tagB],
      ]) {
        const { status } = await ownerB.post(tagAddress(page, tag));
        expect(status).toBe(404);
      }
      expect(await links(pageA, pageB)).toEqual([]);
    });

    it('can link a tag twice there, and unlink one that is not linked', async () => {
      const page = await newPage(ownerA);
      const tag = await made(ownerA, '/sep-tag', { title: 'A tag' });
      const address = tagAddress(page, tag);
      for (let i = 0; i < 2; i++) {
        expect((await ownerA.post(address)).status).toBe(201);
        expect(await links(page)).toHaveLength(1);
      }
      for (let i = 0; i < 2; i++) {
        expect((await ownerA.delete(address)).status).toBe(200);
        expect(await links(page)).toHaveLength(0);
      }
    });

    it("hides A's record behind a link that already exists", async () => {
      const picture = await made(ownerA, '/sep-picture', { title: 'A' });
      const tag = await made(ownerA, '/sep-tag', { title: 'A tag' });
      const staff = await made(ownerB, '/sep-staff', { name: 'x' });
      const page = await newPage(ownerB, { published: true });
      await db()
        .getRepository(Staff)
        .update({ id: staff.id }, { pictureId: picture.id });
      await db().query('insert into sep_page_tags values ($1, $2)', [
        page.id,
        tag.id,
      ]);

      for (const client of [ownerB, publicB]) {
        expect(
          (await client.get(`/sep-staff/${staff.id}`)).body.item.picture
        ).toBeNull();
        expect(
          (await client.get(`/sep-page/${page.id}`)).body.item.tags
        ).toEqual([]);
      }

      // and saving the record leaves the hidden links as they were
      await ownerB.patch(`/sep-staff/${staff.id}`, { name: 'y' });
      await ownerB.patch(`/sep-page/${page.id}`, { title: 'y' });
      expect(
        await count(Staff, { id: staff.id, name: 'y', pictureId: picture.id })
      ).toBe(1);
      expect(
        await db().query('select * from sep_page_tags where "sepPageId" = $1', [
          page.id,
        ])
      ).toHaveLength(1);
    });

    it('still shows and keeps a linked record that has no owner', async () => {
      // a server job made the picture and the link, straight in the database
      const picture = await db()
        .getRepository(Picture)
        .save({ id: unique('seppic'), title: 'Cover' });
      const tag = await db()
        .getRepository(Tag)
        .save({ id: unique('septag'), title: 'Old tag' });
      const staff = await made(ownerB, '/sep-staff', { name: 'x' });
      const page = await newPage(ownerB, { published: true });
      await db()
        .getRepository(Staff)
        .update({ id: staff.id }, { pictureId: picture.id });
      await db().query('insert into sep_page_tags values ($1, $2)', [
        page.id,
        tag.id,
      ]);

      const get = async (client: Client, path: string) =>
        (await client.get(path)).body.item;
      const staffPath = `/sep-staff/${staff.id}`;
      const pagePath = `/sep-page/${page.id}`;
      for (const client of [ownerB, publicB]) {
        expect((await get(client, staffPath)).picture.title).toBe('Cover');
        expect((await get(client, pagePath)).tags).toMatchObject([
          { title: 'Old tag' },
        ]);
      }

      // an editor sends the whole record back
      for (const path of [staffPath, pagePath]) {
        const { id, organizationId, file, fileId, createdById, ...body } =
          await get(ownerB, path);
        expect((await ownerB.patch(path, body)).status).toBe(200);
        expect([id, organizationId, file, fileId, createdById]).toBeTruthy();
      }
      expect((await get(ownerB, staffPath)).picture.title).toBe('Cover');
      expect((await get(ownerB, pagePath)).tags).toHaveLength(1);

      // but nobody can make a new link to it, or read it by itself
      const name = unique('staff');
      for (const client of [ownerA, ownerB]) {
        expect(
          (await client.post('/sep-staff', { name, pictureId: picture.id }))
            .status
        ).toBe(404);
        expect(
          (await client.get(`/sep-picture/${picture.id}`)).body.item ?? null
        ).toBeNull();
      }
      expect(await count(Staff, { name })).toBe(0);
    });

    it('filters only look at linked records that show', async () => {
      const tag = await made(ownerA, '/sep-tag', { title: unique('secret') });
      const page = await newPage(ownerB, { published: true });
      await db().query('insert into sep_page_tags values ($1, $2)', [
        page.id,
        tag.id,
      ]);
      const { body } = await ownerB.get(
        `/sep-page?tags.title=${encodeURIComponent(tag.title)}`
      );
      expect(body).toMatchObject({ items: [], count: 0 });
    });

    it("still links, replaces and clears an organization's own records", async () => {
      const [one, two] = [
        await made(ownerB, '/sep-picture', { title: '1' }),
        await made(ownerB, '/sep-picture', { title: '2' }),
      ];
      const staff = await made(ownerB, '/sep-staff', {
        name: 'x',
        picture: one,
      });
      const picture = async () =>
        (await ownerB.get(`/sep-staff/${staff.id}`)).body.item.picture?.title;
      expect(await picture()).toBe('1');
      await ownerB.patch(`/sep-staff/${staff.id}`, { picture: two });
      expect(await picture()).toBe('2');
      await ownerB.patch(`/sep-staff/${staff.id}`, {
        picture: null,
        pictureId: null,
      });
      expect(await picture()).toBeUndefined();

      const tag = await made(ownerB, '/sep-tag', { title: 'B tag' });
      const page = await newPage(ownerB, { tags: [tag, { title: 'new tag' }] });
      const tags = async () =>
        (await ownerB.get(`/sep-page/${page.id}`)).body.item.tags
          .map((t: Tag) => t.title)
          .sort();
      expect(await tags()).toEqual(['B tag', 'new tag']);
      // a record made through its parent belongs to the same organization
      expect(
        (await ownerB.get('/sep-tag')).body.items.map((t: Tag) => t.title)
      ).toContain('new tag');
      await ownerB.patch(`/sep-page/${page.id}`, {
        tags: [{ ...tag, title: 'B tag, renamed' }],
      });
      expect(await tags()).toEqual(['B tag, renamed']);
      await ownerB.patch(`/sep-page/${page.id}`, { tags: [] });
      expect(await tags()).toEqual([]);
    });

    it("a nested save follows the linked type's own rule", async () => {
      const { member } = await createTestUserWithRole(module, b.owner.member, [
        'writer',
      ]);
      const writer = await as({
        userId: member.userId,
        organizationId: b.organization.id,
      });
      const tag = await made(ownerB, '/sep-tag', { title: 'B tag' });

      // a writer may use a tag, and can't rename or add one
      const page = await newPage(writer, { tags: [tag] });
      expect(page.tags).toMatchObject([{ id: tag.id }]);
      const renamed = { tags: [{ id: tag.id, title: 'Renamed' }] };
      for (const { status } of [
        await writer.patch(`/sep-page/${page.id}`, renamed),
        await writer.post('/sep-page', {
          title: 'x',
          slug: unique('p'),
          ...renamed,
        }),
      ]) {
        expect(status).toBe(401);
      }
      expect(await count(Tag, { id: tag.id, title: 'B tag' })).toBe(1);
      const title = unique('tag');
      expect(
        (
          await writer.post('/sep-page', {
            title: 'x',
            slug: unique('p'),
            tags: [{ title }],
          })
        ).status
      ).toBe(401);
      expect(await count(Tag, { title })).toBe(0);
    });
  });

  describe('3. loading linked records', () => {
    it('only asks for linked records that the type allows', async () => {
      const page = await newPage(ownerA, {
        published: true,
        createdById: a.owner.user.id,
      });
      for (const client of [publicA, ownerA]) {
        for (const query of [
          'relations=createdBy',
          'relations=tags&relations=createdBy',
          'relations=entity.createdBy',
          'relations=organization',
        ]) {
          for (const path of [`/sep-page/${page.id}`, '/sep-page']) {
            const response = await client.get(`${path}?${query}`);
            expect(response.status).toBe(400);
            expect(JSON.stringify(response.body)).not.toContain(
              a.owner.user.email
            );
          }
        }
      }
    });

    it('allows the links a type loads by itself, or lists', async () => {
      const page = await newPage(ownerA, { published: true });
      const staff = await made(ownerA, '/sep-staff', { name: 'x' });
      for (const path of [
        `/sep-page/${page.id}?relations=tags`,
        `/sep-page/${page.id}?relations=entity.tags`,
        `/sep-staff/${staff.id}?relations=picture&relations=file`,
      ]) {
        expect((await publicA.get(path)).body.item).toBeTruthy();
      }
    });

    it("leaves out linked records that their own rule doesn't show", async () => {
      const open = await made(ownerA, '/sep-tag', { title: 'open' });
      const hidden = await made(ownerA, '/sep-tag', {
        title: 'hidden',
        hidden: true,
      });
      const page = await newPage(ownerA, {
        published: true,
        tags: [open, hidden],
      });
      const titles = async (client: Client) =>
        (await client.get(`/sep-page/${page.id}`)).body.item.tags
          .map((t: Tag) => t.title)
          .sort();
      expect(await titles(publicA)).toEqual(['open']);
      expect(await titles(ownerA)).toEqual(['hidden', 'open']);
      expect(
        (await publicA.get('/sep-page?tags.title=hidden')).body.items
      ).toEqual([]);
    });
  });

  describe("4. listing children at their parent's address", () => {
    it("B, and B's public token, can't list or read A's leaders", async () => {
      const ministry = await made(ownerA, '/sep-ministry', { title: 'A' });
      const leader = await made(
        ownerA,
        `/sep-ministry/${ministry.id}/leaders`,
        {
          name: 'Alice',
        }
      );
      for (const client of [ownerB, publicB]) {
        for (const path of ['', `/${leader.id}`]) {
          const response = await client.get(
            `/sep-ministry/${ministry.id}/leaders${path}`
          );
          expect(response.status).toBe(404);
          expect(JSON.stringify(response.body)).not.toContain('Alice');
        }
      }
    });

    it("the child's own rule decides what the public sees", async () => {
      const ministry = await made(ownerA, '/sep-ministry', { title: 'A' });
      const address = `/sep-ministry/${ministry.id}/leaders`;
      await made(ownerA, address, { name: 'Alice' });
      const bob = await made(ownerA, address, { name: 'Bob', listed: false });
      const names = async (client: Client) =>
        (await client.get(address)).body.items
          .map((l: Leader) => l.name)
          .sort();
      expect(await names(publicA)).toEqual(['Alice']);
      expect(await names(ownerA)).toEqual(['Alice', 'Bob']);
      expect((await publicA.get(`${address}/${bob.id}`)).status).toBe(404);
      expect((await ownerA.get(`${address}/${bob.id}`)).body.item.name).toBe(
        'Bob'
      );
    });

    it("B and the public can't add, change or remove A's leaders there", async () => {
      const ministry = await made(ownerA, '/sep-ministry', { title: 'A' });
      const address = `/sep-ministry/${ministry.id}/leaders`;
      const leader = await made(ownerA, address, { name: 'Alice' });
      for (const client of [ownerB, publicB, publicA]) {
        const name = unique('added');
        expect((await client.post(address, { name })).status).toBeGreaterThan(
          399
        );
        expect(await count(Leader, { name })).toBe(0);
        await client.patch(`${address}/${leader.id}`, { name: 'Changed' });
        await client.delete(`${address}/${leader.id}`);
        expect(await count(Leader, { id: leader.id, name: 'Alice' })).toBe(1);
      }
      expect(
        (await ownerA.patch(`${address}/${leader.id}`, { name: 'Alicia' })).body
          .items
      ).toHaveLength(1);
      expect(
        (await ownerA.delete(`${address}/${leader.id}`)).body.items
      ).toHaveLength(1);
      expect(await count(Leader, { id: leader.id })).toBe(0);
    });

    it("B can't read or change who A shares a record with", async () => {
      const shared = await made(ownerA, '/sep-shared', { title: 'x' });
      const address = `/sep-shared/${shared.id}/acl/${a.organization.id}`;
      const level = async () =>
        (
          await db().query(
            'select access from shared_acl where "objectId" = $1',
            [shared.id]
          )
        ).map((row: { access: string }) => row.access);
      for (const client of [ownerB, publicB, publicA]) {
        expect((await client.get(address)).status).toBe(401);
        expect((await client.patch(address, { access: 'guest' })).status).toBe(
          401
        );
        expect((await client.delete(address)).status).toBe(401);
        expect((await client.post(address, { access: 'owner' })).status).toBe(
          401
        );
      }
      expect(await level()).toEqual(['owner']);
      expect((await ownerA.get(address)).body.items).toHaveLength(1);
    });

    it('an organization keeps its own level on a shared record', async () => {
      const shared = await made(ownerA, '/sep-shared', { title: 'x' });
      await db().query(
        `insert into shared_acl ("objectId", "organizationId", access) values ($1, $2, 'manager')`,
        [shared.id, b.organization.id]
      );
      const own = `/sep-shared/${shared.id}/acl/${b.organization.id}`;
      const theirs = `/sep-shared/${shared.id}/acl/${a.organization.id}`;
      expect((await ownerB.patch(own, { access: 'owner' })).status).toBe(401);
      expect((await ownerB.post(own, { access: 'owner' })).status).not.toBe(
        201
      );
      expect((await ownerB.patch(theirs, { access: 'guest' })).status).toBe(
        401
      );
      expect((await ownerB.delete(theirs)).status).toBe(401);
      expect(
        await db().query(
          'select "organizationId", access from shared_acl where "objectId" = $1 order by access',
          [shared.id]
        )
      ).toEqual([
        { organizationId: b.organization.id, access: 'manager' },
        { organizationId: a.organization.id, access: 'owner' },
      ]);
    });
  });

  describe('5. uploads', () => {
    const file = {
      fileName: 'bulletin.pdf',
      contentType: 'application/pdf',
      contentLength: 5,
    };

    const sendParts = async (upload: {
      uploadId: string;
      parts: { url: string; method: string; part: number }[];
    }) => ({
      uploadId: upload.uploadId,
      parts: await Promise.all(
        upload.parts.map(async ({ url, method, part }) => ({
          part,
          etag:
            (await fetch(url, { method, body: 'hello' })).headers.get('etag') ??
            '',
        }))
      ),
    });

    it("B can't get an upload address for A's file, or finish A's upload", async () => {
      const { body } = await ownerA.post('/object-storage', file);
      const completion = await sendParts(body.upload);
      const address = `/object-storage/${body.object.id}`;

      const refresh = { uploadId: body.upload.uploadId, parts: [1] };
      expect(
        (await ownerB.post(`${address}/refresh-urls`, refresh)).status
      ).toBe(404);
      expect(
        (await ownerB.post(`${address}/complete`, completion)).status
      ).toBe(404);
      expect(
        await count(ObjectStorageObject, {
          id: body.object.id,
          status: 'pending',
        })
      ).toBe(1);

      expect(
        (await ownerA.post(`${address}/refresh-urls`, refresh)).status
      ).toBe(201);
      expect(
        (await ownerA.post(`${address}/complete`, completion)).body.status
      ).toBe('ready');
    });

    it("a guest of A can't start or finish an upload", async () => {
      const { body } = await ownerA.post('/object-storage', file);
      const { user } = await createGuestUser(module, a.organization);
      const guest = await as({
        userId: user?.id,
        organizationId: a.organization.id,
      });
      const address = `/object-storage/${body.object.id}`;
      for (const [path, request] of [
        ['/object-storage', file],
        [
          `${address}/refresh-urls`,
          { uploadId: body.upload.uploadId, parts: [1] },
        ],
        [`${address}/complete`, { uploadId: 'x', parts: [] }],
      ] as const) {
        expect((await guest.post(path, request)).status).toBe(401);
      }
    });

    it('an upload belongs to the organization that starts it', async () => {
      const { body } = await ownerB.post('/object-storage', {
        ...file,
        organization: { id: a.organization.id },
        organizationId: a.organization.id,
        uploadedBy: { id: a.owner.user.id },
      });
      expect(body.object.key.startsWith(`${b.organization.id}/`)).toBe(true);
      expect(
        await count(ObjectStorageObject, {
          id: body.object.id,
          organization: { id: b.organization.id },
          uploadedBy: { id: b.owner.user.id },
        })
      ).toBe(1);
    });

    it('6. two files with the same name on the same day both stay', async () => {
      const uploads = [
        (await ownerA.post('/object-storage', file)).body,
        (await ownerA.post('/object-storage', file)).body,
      ];
      const [first, second] = uploads.map(({ object }) => object);
      expect(first.key).not.toEqual(second.key);
      expect(first.cdnUrl).not.toEqual(second.cdnUrl);
      for (const { key } of [first, second]) {
        expect(key).toMatch(
          new RegExp(
            `^${a.organization.id}/\\d{4}/\\d\\d/\\d\\d/.+/bulletin.pdf$`
          )
        );
      }
    });

    it("a file stays in its organization's folder, whatever its name", async () => {
      const { body } = await ownerB.post('/object-storage', {
        ...file,
        fileName: `../../../../../${a.organization.id}/logo.png`,
      });
      expect(body.object.key).not.toContain('..');
      expect(body.object.key.startsWith(`${b.organization.id}/`)).toBe(true);
    });
  });

  describe('7. creating a record whose key is already used', () => {
    it('creating it again is a 409, and changes nothing', async () => {
      const key = unique('theme');
      await made(ownerA, `/sep-setting/${key}`, { value: 'A' });
      const { status } = await ownerB.post(`/sep-setting/${key}`, {
        value: 'B',
      });
      expect(status).toBe(409);
      const { body } = await ownerA.get(`/sep-setting/${key}`);
      expect(body.item.value).toBe('A');
    });

    it("PUT to another organization's key is a 409", async () => {
      const key = unique('theme');
      await made(ownerA, `/sep-setting/${key}`, { value: 'A' });
      expect(
        (await ownerB.put(`/sep-setting/${key}`, { value: 'B' })).status
      ).toBe(409);
      const { body } = await ownerA.get(`/sep-setting/${key}`);
      expect(body.item.value).toBe('A');
    });

    it('a record keeps its key', async () => {
      const [keyA, keyB] = [unique('a'), unique('b')];
      await made(ownerA, `/sep-setting/${keyA}`, { value: 'A' });
      await made(ownerB, `/sep-setting/${keyB}`, { value: 'B' });
      for (const method of ['patch', 'put'] as const) {
        expect(
          (
            await ownerB[method](`/sep-setting/${keyB}`, {
              key: keyA,
              value: 'B',
            })
          ).status
        ).toBe(400);
      }
      const { body } = await ownerA.get(`/sep-setting/${keyA}`);
      expect(body.item.value).toBe('A');
    });

    it('a create never changes a record of the same organization either', async () => {
      const key = unique('theme');
      await made(ownerA, `/sep-setting/${key}`, { value: 'first' });
      expect(
        (await ownerA.post(`/sep-setting/${key}`, { value: 'second' })).status
      ).toBe(409);
      expect(await count(Setting, { key, value: 'first' })).toBe(1);
      // PUT is still the way to do that
      expect(
        (await ownerA.put(`/sep-setting/${key}`, { value: 'second' })).status
      ).toBe(200);
      expect(await count(Setting, { key, value: 'second' })).toBe(1);
    });

    it('refuses even when nothing in the record would change', async () => {
      const key = unique('theme');
      const path = `/sep-setting/${key}`;
      await made(ownerA, path, { value: 'same' });
      expect((await ownerA.post(path, { value: 'same' })).status).toBe(409);
    });

    it('is a 409 when the key is used at the same moment', async () => {
      const key = unique('race');
      await made(ownerA, `/sep-setting/${key}`, { value: 'A' });
      const look = jest
        .spyOn(SelectQueryBuilder.prototype, 'getExists')
        .mockResolvedValueOnce(false);
      try {
        const { status } = await ownerB.post(`/sep-setting/${key}`, {
          value: 'B',
        });
        expect(look).toHaveBeenCalledTimes(1);
        expect(status).toBe(409);
      } finally {
        look.mockRestore();
      }
      const { body } = await ownerA.get(`/sep-setting/${key}`);
      expect(body.item.value).toBe('A');
    });

    it('lets one through when two create at the same moment', async () => {
      for (let i = 0; i < 8; i++) {
        const key = unique('race');
        const results = await Promise.all(
          [ownerA, ownerB].map((client, c) =>
            client.post(`/sep-setting/${key}`, { value: 'AB'[c] })
          )
        );
        const won = results.findIndex(({ status }) => status === 201);
        expect(results.filter(({ status }) => status === 201)).toHaveLength(1);
        expect(
          await count(Setting, {
            key,
            value: 'AB'[won],
            organization: { id: [a, b][won].organization.id },
          } as object)
        ).toBe(1);
      }
    });

    it('an ID or owner in the request follows the same rules', async () => {
      const own = await made(ownerA, '/sep-loose', { title: 'A' });
      expect(
        (await ownerB.post('/sep-loose', { id: own.id, title: 'B' })).status
      ).toBe(409);
      const mine = await made(ownerB, '/sep-loose', { title: 'B' });
      for (const organizationId of [a.organization.id, b.organization.id]) {
        const isMine = organizationId === b.organization.id;
        const body = { title: isMine ? 'B2' : 'x', organizationId };
        const path = `/sep-loose/${mine.id}`;
        expect((await ownerB.post('/sep-loose', body)).status).toBe(
          isMine ? 201 : 404
        );
        expect((await ownerB.patch(path, body)).status).toBe(
          isMine ? 200 : 404
        );
      }
      expect(await count(Loose, { title: 'x' })).toBe(0);
      expect(
        await count(Loose, {
          id: mine.id,
          title: 'B2',
          organization: { id: b.organization.id },
        } as object)
      ).toBe(1);
      expect(await count(Loose, { id: own.id, title: 'A' })).toBe(1);
    });
  });

  describe('8. creating organizations, people and members', () => {
    const signUp = async () => {
      const details = fakeUser();
      const { body } = await request.post('/auth/user/create').send(details);
      return { details, userId: body.user.id as string };
    };

    it("signing up can't create an organization when that is off", async () => {
      const { userId } = await signUp();
      const person = await as({ userId });
      const organizations = await whatIsInserted(
        db(),
        Organization,
        async () => {
          const { status } = await person.post('/organization', {
            profile: { name: 'Mine' },
          });
          expect(status).toBe(403);
        }
      );
      expect(organizations).toEqual([]);
      expect(await count(Member, { userId })).toBe(0);
    });

    it('an invitation still works for someone who just signed up', async () => {
      const { body: invitation } = await ownerA.post(
        '/organization/invitation',
        { roles: ['writer'] }
      );
      const { userId } = await signUp();
      const person = await as({ userId });
      const { status, body } = await person.post(
        `/organization/invitation/${invitation.token}/claim`
      );
      expect(status).toBe(201);
      expect(body).toMatchObject({
        organizationId: a.organization.id,
        roles: ['writer'],
      });
    });

    it('signing up always makes a new account', async () => {
      const details = fakeUser();
      await request.post('/auth/user/create').send({
        ...details,
        id: a.owner.user.id,
        emailVerified: true,
      });
      await request.post('/auth/user/createWithoutPassword').send({
        ...fakeUser(),
        id: a.owner.user.id,
      });
      expect(
        await count(User, { id: a.owner.user.id, email: a.owner.user.email })
      ).toBe(1);
      expect(
        await count(User, { email: details.email, emailVerified: true })
      ).toBe(0);
    });

    it('changing a member changes only their roles', async () => {
      const { user } = await createGuestUser(module, b.organization);
      await ownerB.patch(`/organization/member/${user?.id}`, {
        roles: ['owner'],
        organizationId: a.organization.id,
        organization: { id: a.organization.id },
      });
      expect(
        await count(Member, {
          userId: user?.id,
          organizationId: a.organization.id,
        })
      ).toBe(0);
      expect(
        (
          await ownerB.patch(`/organization/member/${user?.id}`, {
            roles: ['moderator'],
          })
        ).body.roles
      ).toEqual(['moderator']);
      expect(
        (
          await ownerB.patch(`/organization/member/${user?.id}`, {
            roles: ['admin'],
          })
        ).status
      ).toBe(400);
    });

    it("B's owner can't see, change or remove A's members", async () => {
      const path = `/organization/member/${a.owner.user.id}`;
      for (const call of [
        () => ownerB.get(path),
        () => ownerB.patch(path, { roles: ['guest'] }),
        () => ownerB.delete(path),
      ]) {
        expect((await call()).status).toBeGreaterThan(399);
      }
      expect(
        (await ownerB.get('/organization/member')).body.map(
          (m: Member) => m.organizationId
        )
      ).not.toContain(a.organization.id);
      expect(
        await count(Member, {
          userId: a.owner.user.id,
          organizationId: a.organization.id,
        })
      ).toBe(1);
    });

    it("B's owner can't see or revoke A's machine tokens", async () => {
      const { body } = await ownerA.post('/machine-auth/tokens', {
        name: 'site',
        roles: ['guest'],
      });
      const { id } = body.machineAccessToken;
      expect(
        (await ownerB.get('/machine-auth/tokens')).body.map(
          (t: { id: string }) => t.id
        )
      ).not.toContain(id);
      expect((await ownerB.delete(`/machine-auth/tokens/${id}`)).status).toBe(
        400
      );

      // and A's token opens only A
      const { body: exchanged } = await request
        .post('/machine-auth/exchange')
        .set('Authorization', `Bearer ${body.token}`);
      const page = await newPage(ownerB, { published: true });
      const read = await request
        .get(`/sep-page/${page.id}`)
        .set('Authorization', `Bearer ${exchanged.accessToken}`);
      expect(read.body.item ?? null).toBeNull();
    });

    it('a password reset needs its token', async () => {
      const { details } = await signUp();
      await request
        .post('/auth/user/password/emailResetToken')
        .send({ email: details.email });
      const response = await request
        .post('/auth/user/password/resetWithToken')
        .send({ password: 'another' });
      expect(response.status).toBe(401);
      const { status } = await request
        .post('/auth/user/login')
        .send({ email: details.email, password: details.password });
      expect(status).toBe(201);
    });
  });

  it('an organization made by server code ignores that setting', async () => {
    const organization = await module
      .get(OrganizationService)
      .createOrganization(a.owner.user.id, { profile: null });
    expect(organization.id).toBeTruthy();
  });
});

describe('organization creation when it is allowed', () => {
  const { module, a, signer, request } = useTestingModule(async () => {
    const module = await createTestingModule({
      allowCreateOwnOrganizations: true,
    });
    return {
      module,
      a: await createTestOrganization(module),
      signer: module.get(JwtSignerService),
    };
  });

  const create = async (userId: string, body: object) =>
    await request
      .post('/organization')
      .set('Authorization', `Bearer ${await signer.sign({ userId })}`)
      .send(body);

  it('a new person can create one', async () => {
    const { body } = await request.post('/auth/user/create').send(fakeUser());
    const response = await create(body.user.id, { profile: { name: 'Mine' } });
    expect(response.status).toBe(201);
    expect(response.body.profile.name).toBe('Mine');
  });

  it('always creates a new one', async () => {
    const { body } = await request.post('/auth/user/create').send(fakeUser());
    const userId = body.user.id;
    await create(userId, {
      id: a.organization.id,
      profile: { name: 'Changed', organizationId: a.organization.id },
    });
    const members = module.get(DataSource).getRepository(Member);
    expect(
      await members.countBy({ userId, organizationId: a.organization.id })
    ).toBe(0);
    const [profile] = await module
      .get(DataSource)
      .query(
        'select name from organization_name_profile where "organizationId" = $1',
        [a.organization.id]
      );
    expect(profile.name).not.toBe('Changed');
  });
});

describe('a record type with no access rule and no address of its own', () => {
  @Entity('sep_unruled')
  class Unruled {
    @PrimaryGeneratedPrefixedNanoIdColumn('sepunruled')
    id!: string;

    @Column()
    title!: string;
  }

  const { a, service } = useTestingModule(async () => {
    const unruled = createEntityModule(Unruled);
    const module = await createTestingModule({ imports: [unruled] });
    return {
      module,
      a: await createTestOrganization(module),
      service: module.get<InstanceType<typeof unruled['EntityService']>>(
        unruled.EntityService
      ),
    };
  });

  it('is refused for everyone, and says why', async () => {
    const organization = { id: a.organization.id } as Organization;
    for (const user of [
      { ...a.owner, member: a.owner.member, organization },
      { user: null, member: null, organization },
    ]) {
      const options = { organization, user };
      for (const call of [
        () => service.create({ title: 'x' }, options),
        () => service.findAll({ where: {} }, options),
        () => service.findOne({ where: {} }, options),
        () => service.upsert({ id: 'x' }, { title: 'x' }, options),
        () => service.update({ id: 'x' }, { title: 'x' }, options),
        () => service.remove({ id: 'x' }, options),
      ]) {
        await expect(call()).rejects.toThrow(/'Unruled' has no access rule/);
      }
    }
  });
});

/** Shapes taken from apps that already run on Caliobase. */
describe('record types that apps already have', () => {
  /** An app registers itself here before anyone signs in. */
  @CaliobaseEntity<Device>({
    entity: { name: 'sep_device' },
    controller: { name: 'sep-device' },
    accessPolicy: [
      { effect: 'allow', action: '*', users: { role: 'moderator' } },
      { effect: 'allow', action: ['create', 'update'] },
    ],
  })
  class Device {
    @PrimaryGeneratedPrefixedNanoIdColumn('sepdev')
    id!: string;

    @Column()
    @IsString()
    platform!: string;

    @Column({ nullable: true })
    @IsString()
    @IsOptional()
    userId?: string;

    @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
    user?: User;
  }

  @CaliobaseEntity<Progress>({
    entity: { name: 'sep_progress' },
    controller: { name: 'sep-progress' },
    accessPolicy: [
      {
        effect: 'allow',
        action: '*',
        items: ({ user }) => ({ userId: user.user?.id }),
      },
    ],
  })
  class Progress {
    @PrimaryColumn()
    userId!: string;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    user!: User;

    @PrimaryColumn()
    episodeId!: string;

    @Column()
    @IsString()
    at!: string;
  }

  @CaliobaseEntity<Marker>({
    entity: { name: 'sep_marker' },
    controller: { name: 'sep-marker' },
    accessPolicy: [managers],
  })
  class Marker {
    @PrimaryGeneratedPrefixedNanoIdColumn('sepmark')
    id!: string;

    @Column()
    @IsString()
    label!: string;

    @Allow()
    @IsOptional()
    @OneToMany(() => MarkerPlayer, (player) => player.marker, {
      cascade: true,
      eager: true,
    })
    players?: MarkerPlayer[];
  }

  @CaliobaseEntity<MarkerPlayer>({
    entity: { name: 'sep_marker_player' },
    controller: { name: 'sep-marker-player' },
    accessPolicy: [managers],
  })
  class MarkerPlayer {
    @PrimaryColumn()
    markerId!: string;

    @ManyToOne(() => Marker, (marker) => marker.players, {
      onDelete: 'CASCADE',
      orphanedRowAction: 'delete',
    })
    marker!: unknown;

    @PrimaryColumn()
    @IsString()
    playerId!: string;

    @ManyToOne(() => Player, { eager: true })
    player!: unknown;
  }

  @CaliobaseEntity<Player>({
    entity: { name: 'sep_player' },
    controller: { name: 'sep-player' },
    accessPolicy: [managers],
  })
  class Player {
    @PrimaryGeneratedPrefixedNanoIdColumn('sepplayer')
    id!: string;

    @Column()
    @IsString()
    name!: string;
  }

  const { module, a, b, signer, request } = useTestingModule(async () => {
    const module = await createTestingModule({
      imports: [Device, Progress, Marker, MarkerPlayer, Player].map((type) =>
        createEntityModule(type as Type<object>)
      ),
    });
    return {
      module,
      a: await createTestOrganization(module),
      b: await createTestOrganization(module),
      signer: module.get(JwtSignerService),
    };
  });

  const send = async (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    who: { userId?: string; organizationId: string },
    body?: object
  ) =>
    await request[method](path)
      .set('Authorization', `Bearer ${await signer.sign(who)}`)
      .send(body);
  const ownerOf = ({ owner, organization }: typeof a) => ({
    userId: owner.user.id,
    organizationId: organization.id,
  });

  it('an app can register and update its device without signing in', async () => {
    const visitor = { organizationId: a.organization.id };
    const created = await send('post', '/sep-device', visitor, {
      platform: 'ios',
    });
    expect(created.status).toBe(201);
    const path = `/sep-device/${created.body.item.id}`;
    const updated = await send('patch', path, visitor, { platform: 'android' });
    expect(updated.body.items).toMatchObject([{ platform: 'android' }]);

    // and, once signed in, say whose it is
    const { user } = await createGuestUser(module, a.organization);
    const guest = { ...visitor, userId: user?.id };
    expect(
      (await send('patch', path, guest, { userId: user?.id })).body.items
    ).toMatchObject([{ userId: user?.id }]);

    // but can't read devices, or reach another organization's
    expect((await send('get', '/sep-device', visitor)).status).toBe(401);
    expect((await send('get', path, visitor)).status).toBe(401);
    expect(
      (
        await send(
          'patch',
          path,
          { organizationId: b.organization.id },
          { platform: 'x' }
        )
      ).status
    ).toBe(404);
    expect(
      await module.get(DataSource).getRepository(Device).countBy({
        id: created.body.item.id,
        platform: 'android',
      })
    ).toBe(1);
  });

  it('a person can save their own row again, and nobody else can', async () => {
    const [one, two] = [
      await createGuestUser(module, a.organization),
      await createGuestUser(module, a.organization),
    ].map(({ user }) => ({
      userId: user?.id as string,
      organizationId: a.organization.id,
    }));
    const path = `/sep-progress/${one.userId}/episode`;
    for (const at of ['10', '20']) {
      const { status, body } = await send('put', path, one, { at });
      expect(status).toBe(200);
      expect(body.item.at).toBe(at);
    }
    expect((await send('put', path, two, { at: '99' })).status).toBe(401);
    const visitor = { organizationId: a.organization.id };
    expect((await send('put', path, visitor, { at: '99' })).status).toBe(401);
    expect((await send('get', '/sep-progress', visitor)).body.items).toEqual(
      []
    );
    expect((await send('get', path, one)).body.item.at).toBe('20');
  });

  it("nested rows whose key includes their parent's can be added, kept and removed", async () => {
    const owner = ownerOf(a);
    const player = async (who: typeof owner, name: string) =>
      (await send('post', '/sep-player', who, { name })).body.item.id;
    const [alice, bob] = [
      await player(owner, 'Alice'),
      await player(owner, 'Bob'),
    ];
    const theirs = await player(ownerOf(b), 'Carol');

    const created = await send('post', '/sep-marker', owner, {
      label: 'Goal',
      players: [{ playerId: alice }],
    });
    expect(created.status).toBe(201);
    const path = `/sep-marker/${created.body.item.id}`;
    const names = async () =>
      (await send('get', path, owner)).body.item.players
        .map(({ player }: { player: Player }) => player.name)
        .sort();
    expect(await names()).toEqual(['Alice']);

    const change = (playerIds: string[]) =>
      send('patch', path, owner, {
        players: playerIds.map((playerId) => ({ playerId })),
      });
    expect((await change([alice, bob])).status).toBe(200);
    expect(await names()).toEqual(['Alice', 'Bob']);
    expect((await change([bob])).status).toBe(200);
    expect(await names()).toEqual(['Bob']);
    expect((await change([bob, theirs])).status).toBe(404);
    expect(await names()).toEqual(['Bob']);
  });
});
