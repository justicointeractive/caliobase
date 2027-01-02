import { randomUUID } from 'crypto';
import { EventEmitter, once } from 'events';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Allow, IsOptional, IsString } from 'class-validator';
import {
  Column,
  DataSource,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  VersionColumn,
} from 'typeorm';
import { CaliobaseEntity, createEntityModule, PolicyStatements } from '..';
import { JwtSignerService } from '../auth/jwt-signer.service';
import {
  createTestingModule,
  createTestOrganization,
  useTestingModule,
} from '../test/createTestingModule';
import { claimVersions } from './entityVersion';

const databases: {
  name: string;
  itWhenSimultaneous: jest.It;
  typeormOptions?: TypeOrmModuleOptions;
}[] = [
  { name: 'PostgreSQL', itWhenSimultaneous: it },
  {
    // TypeORM shares one SQLite connection, so transactions can't overlap.
    name: 'SQLite',
    itWhenSimultaneous: it.skip,
    typeormOptions: { type: 'better-sqlite3', database: ':memory:' },
  },
];

const accessPolicy: PolicyStatements<object> = [
  { effect: 'allow', action: '*' },
];

describe.each(databases)(
  'saving from an older copy on $name',
  ({ itWhenSimultaneous, typeormOptions }) => {
    const afterUpdate = jest.fn();
    const afterRemove = jest.fn();

    const { app, entities, module, request } = useTestingModule(async () => {
      @CaliobaseEntity({ controller: { name: 'version_topic' }, accessPolicy })
      class VersionTopic {
        @PrimaryGeneratedColumn()
        id!: number;

        @Column()
        @IsString()
        title!: string;
      }

      @CaliobaseEntity({
        controller: { name: 'versioned_page' },
        accessPolicy,
        subscribers: [{ afterUpdate, afterRemove }],
      })
      class VersionedPage {
        @PrimaryGeneratedColumn()
        id!: number;

        @VersionColumn()
        version!: number;

        @Column()
        @IsString()
        title!: string;

        @Column({ nullable: true })
        @IsString()
        @IsOptional()
        body?: string;

        @ManyToMany(() => VersionTopic, { eager: true })
        @JoinTable()
        @Allow()
        @IsOptional()
        @ApiPropertyOptional()
        topics?: VersionTopic[];

        @ManyToOne(() => VersionTopic)
        @Allow()
        @IsOptional()
        @ApiPropertyOptional()
        mainTopic?: VersionTopic;
      }

      @CaliobaseEntity({
        controller: { name: 'versioned_setting' },
        accessPolicy,
      })
      class VersionedSetting {
        @PrimaryColumn()
        name!: string;

        @VersionColumn()
        version!: number;

        @Column()
        @IsString()
        value!: string;
      }

      @CaliobaseEntity({
        controller: { name: 'versioned_choice' },
        accessPolicy: [
          {
            effect: 'allow',
            action: '*',
            items: ({ user }) => ({ userId: user.user?.id }),
          },
        ],
      })
      class VersionedChoice {
        @PrimaryColumn()
        userId!: string;

        @VersionColumn()
        version!: number;

        @Column()
        @IsString()
        value!: string;
      }

      @CaliobaseEntity({
        controller: { name: 'unversioned_page' },
        accessPolicy,
      })
      class UnversionedPage {
        @PrimaryGeneratedColumn()
        id!: number;

        @Column()
        @IsString()
        title!: string;
      }

      return {
        entities: { VersionedPage },
        module: await createTestingModule({
          typeormOptions,
          objectStorage: false,
          imports: [
            createEntityModule(VersionTopic),
            createEntityModule(VersionedPage),
            createEntityModule(VersionedSetting),
            createEntityModule(VersionedChoice),
            createEntityModule(UnversionedPage),
          ],
        }),
      };
    });

    let authorization: string;
    let userId: string;

    beforeAll(async () => {
      // Keep one server open, so that requests can arrive together.
      await app.listen(0);
      const { owner, organization } = await createTestOrganization(module);
      const token = await module.get(JwtSignerService).sign({
        userId: owner.user.id,
        organizationId: organization.id,
      });
      authorization = `Bearer ${token}`;
      userId = owner.user.id;
    });

    afterAll(() => {
      app.getHttpServer().close();
    });

    async function create(path: string, body: object) {
      const response = await request
        .post(path)
        .set({ authorization })
        .send(body)
        .expect(201);
      return {
        url: `${path}/${response.body.item.id}`,
        tag: response.headers['etag'],
        item: response.body.item,
      };
    }

    const read = (url: string) => request.get(url).set({ authorization });

    function save(url: string, body: object, ifMatch?: string) {
      return request
        .patch(url)
        .set({ authorization, ...(ifMatch && { 'if-match': ifMatch }) })
        .send(body);
    }

    function remove(url: string, ifMatch?: string) {
      return request
        .delete(url)
        .set({ authorization, ...(ifMatch && { 'if-match': ifMatch }) });
    }

    it('accepts a save from the current copy and returns a new tag', async () => {
      const { url, tag } = await create('/versioned_page', { title: 'First' });
      expect(tag).toMatch(/^"1\.[\w-]{16}"$/);

      const opened = await read(url).expect(200);
      const saved = await save(
        url,
        { title: 'Second' },
        opened.headers['etag']
      ).expect(200);
      expect(saved.headers['access-control-expose-headers']).toBe('ETag');

      await save(url, { title: 'Third' }, saved.headers['etag']).expect(200);
      expect((await read(url)).body.item.title).toBe('Third');
    });

    it('refuses a save from an older copy and keeps the newer one', async () => {
      const { url, tag } = await create('/versioned_page', { title: 'First' });
      await save(url, { title: 'Newer' }, tag).expect(200);

      await save(url, { title: 'Older', body: 'Lost?' }, tag).expect(412);

      expect((await read(url)).body.item).toMatchObject({
        title: 'Newer',
        body: null,
      });
    });

    itWhenSimultaneous(
      'accepts exactly one of many saves that arrive together',
      async () => {
        const { url, tag } = await create('/versioned_page', {
          title: 'First',
        });

        const saves = await Promise.all(
          Array.from({ length: 8 }, (_, i) =>
            save(url, { title: `Editor ${i}` }, tag)
          )
        );

        const accepted = saves.filter((response) => response.status === 200);
        expect(accepted).toHaveLength(1);
        expect(
          saves.filter((response) => response.status === 412)
        ).toHaveLength(7);
        expect((await read(url)).body.item.title).toBe(
          accepted[0].body.items[0].title
        );
      }
    );

    itWhenSimultaneous(
      'lets one of two saves continue when both read the same version',
      async () => {
        const { item } = await create('/versioned_page', { title: 'First' });
        const { VersionedPage } = entities;

        const first = new EventEmitter();
        const second = new EventEmitter();

        const claim = (editor: EventEmitter) =>
          module.get(DataSource).transaction(async (manager) => {
            const page = await manager
              .getRepository(VersionedPage)
              .findOneByOrFail({ id: item.id });
            editor.emit('read');
            await bothHaveRead;
            const stale = await claimVersions(
              manager,
              VersionedPage,
              [page],
              [1]
            );
            return stale ? 'refused' : 'accepted';
          });

        const bothHaveRead = Promise.all([
          once(first, 'read'),
          once(second, 'read'),
        ]);

        const outcomes = await Promise.all([claim(first), claim(second)]);
        expect(outcomes.sort()).toEqual(['accepted', 'refused']);
      }
    );

    itWhenSimultaneous(
      'never goes back to an earlier version when clients send no tag',
      async () => {
        const { url, tag } = await create('/versioned_page', {
          title: 'First',
        });

        const saves = await Promise.all(
          Array.from({ length: 5 }, (_, i) =>
            save(url, { title: `Script ${i}` })
          )
        );

        expect(saves.map(({ status }) => status)).toEqual([
          200, 200, 200, 200, 200,
        ]);
        const versions = saves.map(({ body }) => body.items[0].version);
        expect(new Set(versions).size).toBe(5);
        expect((await read(url)).body.item.version).toBe(Math.max(...versions));
        await save(url, { title: 'Older' }, tag).expect(412);
      }
    );

    it('notices a change that only touches linked records', async () => {
      const topic = await create('/version_topic', { title: 'Music' });
      const { url, tag } = await create('/versioned_page', { title: 'First' });
      await save(url, { topics: [{ id: topic.item.id }] }).expect(200);

      await save(url, { topics: [] }, tag).expect(412);

      expect((await read(url)).body.item.topics).toHaveLength(1);
    });

    it('changes the tag when a linked record changes', async () => {
      const topic = await create('/version_topic', { title: 'Music' });
      const { url } = await create('/versioned_page', {
        title: 'First',
        topics: [{ id: topic.item.id }],
      });
      const before = await read(url);
      await save(topic.url, { title: 'Choir' }).expect(200);

      const after = await read(url).set({
        'if-none-match': before.headers['etag'],
      });

      expect(after.status).toBe(200);
      expect(after.body.item.topics[0].title).toBe('Choir');
      await save(url, { title: 'Second' }, before.headers['etag']).expect(200);
    });

    it('refuses to save a record that was deleted', async () => {
      const { url, tag } = await create('/versioned_page', { title: 'First' });
      await request.delete(url).set({ authorization }).expect(200);

      await save(url, { title: 'Second' }, tag).expect(412);
    });

    it('tells subscribers about each save and delete once', async () => {
      const { url, tag } = await create('/versioned_page', { title: 'First' });
      afterUpdate.mockClear();
      afterRemove.mockClear();

      const saved = await save(url, { title: 'Second' }, tag).expect(200);
      expect(afterUpdate).toHaveBeenCalledTimes(1);
      expect(afterUpdate.mock.calls[0][0].entity).toMatchObject({
        title: 'Second',
      });

      await remove(url, saved.headers['etag']).expect(200);
      expect(afterUpdate).toHaveBeenCalledTimes(1);
      expect(afterRemove).toHaveBeenCalledTimes(1);
    });

    it('refuses to delete a record that changed', async () => {
      const { url, tag } = await create('/versioned_page', { title: 'First' });
      const saved = await save(url, { title: 'Newer' }, tag).expect(200);

      await remove(url, tag).expect(412);
      expect((await read(url)).body.item.title).toBe('Newer');

      await remove(url, saved.headers['etag']).expect(200);
      expect((await read(url)).body.item).toBeNull();
      await remove(url, saved.headers['etag']).expect(412);
    });

    it('deletes without comparing when a client sends no tag', async () => {
      const { url, tag } = await create('/versioned_page', { title: 'First' });
      await save(url, { title: 'Newer' }, tag).expect(200);

      const deleted = await remove(url).expect(200);
      expect(deleted.body.items).toHaveLength(1);
      const again = await remove(url).expect(200);
      expect(again.body.items).toHaveLength(0);
    });

    itWhenSimultaneous(
      'never deletes a save that arrives together',
      async () => {
        const { url, tag } = await create('/versioned_page', {
          title: 'First',
        });

        const [saved, deleted] = await Promise.all([
          save(url, { title: 'Second' }, tag),
          remove(url, tag),
        ]);

        expect([saved.status, deleted.status].sort()).toEqual([200, 412]);
        const { item } = (await read(url)).body;
        expect(item?.title).toBe(saved.status === 200 ? 'Second' : undefined);
      }
    );

    it('refuses to delete a record that others use', async () => {
      const topic = await create('/version_topic', { title: 'Music' });
      const page = await create('/versioned_page', {
        title: 'First',
        mainTopic: { id: topic.item.id },
      });

      await remove(topic.url).expect(409);
      expect((await read(topic.url)).body.item.title).toBe('Music');

      await remove(page.url).expect(200);
      await remove(topic.url).expect(200);
    });

    it.each([
      ['a tag that a proxy marked weak', (tag: string) => `W/${tag}`, 200],
      ['one matching tag in a list', (tag: string) => `"9.a", ${tag}`, 200],
      ['any stored version', () => '*', 200],
      ['a tag from before versions were on', () => 'W/"1b-abcdef"', 412],
    ])('handles %s', async (_name, toIfMatch, status) => {
      const { url, tag } = await create('/versioned_page', { title: 'First' });
      await save(url, { title: 'Second' }, toIfMatch(tag)).expect(status);
    });

    it('protects records that are saved with PUT', async () => {
      const url = `/versioned_setting/theme-${randomUUID()}`;
      const put = (value: string, ifMatch?: string) =>
        request
          .put(url)
          .set({ authorization, ...(ifMatch && { 'if-match': ifMatch }) })
          .send({ value });

      await put('blue', '*').expect(412);
      const created = await put('blue').expect(200);
      await put('green', created.headers['etag']).expect(200);
      await put('red', created.headers['etag']).expect(412);
      expect((await read(url)).body.item.value).toBe('green');
    });

    it('keeps the version when a save is refused for another reason', async () => {
      const { url, tag } = await create('/versioned_page', { title: 'First' });

      const body = { title: 'Second', mainTopic: { id: 999_999_999 } };
      await save(url, body, tag).expect(404);
      await save(url, { title: 7 }, tag).expect(400);

      await save(url, { title: 'Third' }, tag).expect(200);
    });

    it("notices when people post their own record's address again", async () => {
      const url = `/versioned_choice/${userId}`;
      const post = (value: string) =>
        request.post(url).set({ authorization }).send({ value }).expect(201);
      const first = await post('tea');
      const second = await post('coffee');

      await save(url, { value: 'water' }, first.headers['etag']).expect(412);
      await save(url, { value: 'water' }, second.headers['etag']).expect(200);
    });

    it('leaves entities without a version column as they were', async () => {
      const { url, tag } = await create('/unversioned_page', {
        title: 'First',
      });
      expect(tag).toMatch(/^W\//);

      await save(url, { title: 'Second' }).expect(200);
      await save(url, { title: 'Third' }, '"1.a"').expect(200);
      expect((await read(url)).body.item.title).toBe('Third');
    });
  }
);
