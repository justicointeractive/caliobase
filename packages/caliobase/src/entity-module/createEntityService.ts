import {
  BadRequestException,
  ConflictException,
  Injectable,
  Type,
  UnauthorizedException,
} from '@nestjs/common';
import {
  DataSource,
  DeepPartial,
  EntityManager,
  EntityMetadata,
  FindOptionsWhere,
  ObjectLiteral,
  QueryFailedError,
} from 'typeorm';
import { CaliobaseFindOptions, RenameClass, ToFindOptions } from '.';
import { CaliobaseRequestUser, Organization } from '../auth';
import { getAclEntity } from '../auth/acl/getAclEntityAndProperty';
import {
  ICaliobaseService,
  ICaliobaseServiceOptions,
  ICaliobaseServiceType,
} from './ICaliobaseService';
import {
  checkLinkedRecords,
  setOwner,
  withoutOwner,
} from './checkLinkedRecords';
import { AccessPolicies } from './decorators/AccessPolicies.decorator';
import { entityServiceQueryBuilder } from './entityServiceQueryBuilder';
import {
  changedFirst,
  claimVersions,
  deleteIfMatch,
  getVersionProperty,
  IfMatch,
  saveVersioned,
  VersionedWork,
} from './entityVersion';
import { getPolicyFromStatements } from './getPolicyFromStatements';
import { insertOnly } from './insertOnly';
import { SaveContext } from './linkedRecords';
import { assertCanMatchRule, assertMatchesRule } from './matchesRule';
import { isUnrestricted } from './organizationScope';
import { EntityActions, Roles } from './roles';

export function createEntityService<
  TEntity extends ObjectLiteral,
  TCreate extends DeepPartial<TEntity>,
  TUpdate extends DeepPartial<TEntity>
>(
  entityType: Type<TEntity>,
  findManyOptions: Type<ToFindOptions<TEntity>>,
  createDto: Type<TCreate>,
  updateDto: Type<TUpdate>
): ICaliobaseServiceType<TEntity, TCreate, TUpdate> {
  const AclEntity = getAclEntity(entityType);

  const policyStatements = AccessPolicies.get(entityType);

  function getUserPolicy(
    action: EntityActions,
    user: CaliobaseRequestUser,
    organization: Pick<Organization, 'id'> | null
  ) {
    return getPolicyFromStatements<TEntity>({
      entityType,
      action,
      policyStatements,
      organization,
      user,
    });
  }

  /** The `items` of this person's rules. None if the action isn't allowed. */
  function getStatementItems(
    action: EntityActions,
    user: CaliobaseRequestUser,
    organization: Pick<Organization, 'id'> | null
  ) {
    try {
      const { itemFilters } = getUserPolicy(action, user, organization);
      return itemFilters.filter((items) => !isUnrestricted(items));
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        return [];
      }
      throw error;
    }
  }

  @Injectable()
  @RenameClass(entityType)
  class CaliobaseServiceClass
    implements ICaliobaseService<TEntity, TCreate, TUpdate>
  {
    public static Entity = entityType;

    public static CreateDto = createDto;

    public static UpdateDto = updateDto;

    public static FindManyOptions = findManyOptions;

    constructor(private dataSource: DataSource) {}

    async create(createDto: TCreate, options: ICaliobaseServiceOptions) {
      return await this.save(undefined, async (manager) => {
        const own = await this.findOwn(manager, createDto, options);
        const stale =
          own && (await claimVersions(manager, entityType, [own], undefined));
        if (stale) {
          return stale;
        }
        return own
          ? await this.change(manager, own, createDto, options)
          : await this.insert(manager, createDto, options);
      });
    }

    private async save<T>(
      ifMatch: IfMatch | undefined,
      work: VersionedWork<T>
    ) {
      return await saveVersioned(this.dataSource, ifMatch, work).catch(
        (error) => rethrowConflict(error, entityType.name)
      );
    }

    /**
     * The saved record with the same key, if a rule's `items` say that it is this
     * person's own. They can send it again. No other create changes a record.
     */
    private async findOwn(
      manager: EntityManager,
      createDto: DeepPartial<TEntity>,
      { organization, user }: ICaliobaseServiceOptions
    ) {
      getUserPolicy('create', user, organization);

      const { primaryColumns } = manager.getRepository(entityType).metadata;
      const key: ObjectLiteral = {};
      for (const column of primaryColumns) {
        const value = column.getEntityValue(createDto);
        if (column.isGenerated || value == null) {
          return null;
        }
        Object.assign(key, column.createValueMap(value));
      }

      const itemFilters = getStatementItems('update', user, organization);
      if (itemFilters.length === 0) {
        return null;
      }
      return await entityServiceQueryBuilder(
        entityType,
        manager,
        { where: key as FindOptionsWhere<TEntity> },
        { organization, user, policy: { effect: 'allow', itemFilters } }
      ).getOne();
    }

    private async insert(
      manager: EntityManager,
      createDto: DeepPartial<TEntity>,
      { organization, user }: ICaliobaseServiceOptions
    ) {
      const policy = getUserPolicy('create', user, organization);

      const entityRepository = manager.getRepository(entityType);
      const { metadata } = entityRepository;

      const record = entityRepository.create(
        withoutOwner(
          createDto as ObjectLiteral,
          metadata,
          organization
        ) as DeepPartial<TEntity>
      );
      const context: SaveContext = {
        manager,
        organization,
        user,
        afterSave: [],
      };
      setOwner(record, metadata, organization);
      assertCanMatchRule(record, metadata, policy);
      await checkLinkedRecords(record, metadata, context);

      const created: TEntity = await insertOnly(manager, metadata, record);
      await assertMatchesRule(created, metadata, policy, context);
      await runAll(context.afterSave);

      if (AclEntity != null && organization) {
        const aclEntityRepository = manager.getRepository(AclEntity);
        await aclEntityRepository.save(
          aclEntityRepository.create({
            access: 'owner',
            object: created as TEntity,
            organization: organization,
          })
        );
      }

      return created;
    }

    async findAll(
      findOptions: CaliobaseFindOptions<TEntity>,
      { organization, user }: ICaliobaseServiceOptions
    ) {
      const policy = getUserPolicy('list', user, organization);

      return await this.dataSource.transaction(async (manager) => {
        const [items, total] = await entityServiceQueryBuilder(
          entityType,
          manager,
          findOptions,
          { organization, user, policy }
        ).getManyAndCount();
        return { items, total };
      });
    }

    async findOne(
      findOptions: CaliobaseFindOptions<TEntity>,
      { organization, user }: ICaliobaseServiceOptions
    ) {
      const policy = getUserPolicy('get', user, organization);

      return await this.dataSource.transaction(async (manager) => {
        return await entityServiceQueryBuilder(
          entityType,
          manager,
          findOptions,
          { organization, user, policy }
        ).getOne();
      });
    }

    async upsert(
      where: FindOptionsWhere<TEntity>,
      createDto: TUpdate,
      { organization, user, ifMatch }: ICaliobaseServiceOptions
    ) {
      const policy = getUserPolicy('update', user, organization);

      return await this.save(ifMatch, async (manager) => {
        const found = await entityServiceQueryBuilder(
          entityType,
          manager,
          { where },
          {
            organization,
            user,
            policy,
            aclAccessLevels: Roles.fromMiniumLevel('writer'),
          }
        ).getOne();
        const stale = await claimVersions(
          manager,
          entityType,
          found ? [found] : [],
          ifMatch
        );
        if (stale) {
          return stale;
        }
        if (found) {
          return await this.change(manager, found, createDto, {
            organization,
            user,
          });
        }
        if (ifMatch != null && getVersionProperty(entityType)) {
          throw changedFirst();
        }
        assertSameKey(
          manager.connection.getMetadata(entityType),
          where as ObjectLiteral,
          createDto
        );
        return await this.insert(
          manager,
          { ...createDto, ...where } as DeepPartial<TEntity>,
          { organization, user }
        );
      });
    }

    async update(
      where: FindOptionsWhere<TEntity>,
      updateDto: TUpdate,
      { organization, user, ifMatch }: ICaliobaseServiceOptions
    ) {
      const policy = getUserPolicy('update', user, organization);

      return await this.save(ifMatch, async (manager) => {
        const allFound = await entityServiceQueryBuilder(
          entityType,
          manager,
          { where },
          {
            organization,
            user,
            policy,
            aclAccessLevels: Roles.fromMiniumLevel('writer'),
          }
        ).getMany();
        const stale = await claimVersions(
          manager,
          entityType,
          allFound,
          ifMatch
        );
        if (stale) {
          return stale;
        }
        for (const found of allFound) {
          await this.change(manager, found, updateDto, { organization, user });
        }
        return allFound;
      });
    }

    private async change(
      manager: EntityManager,
      found: TEntity,
      updateDto: DeepPartial<TEntity>,
      { organization, user }: ICaliobaseServiceOptions
    ) {
      const { metadata } = manager.getRepository(entityType);
      assertSameKey(metadata, found, updateDto);

      const changes = withoutOwner(
        updateDto as ObjectLiteral,
        metadata,
        organization
      );
      const context: SaveContext = {
        manager,
        organization,
        user,
        afterSave: [],
      };
      await checkLinkedRecords(changes, metadata, context, {
        existing: found,
      });

      const notLoaded = setAsideLinkedRecords(found, metadata, changes);
      Object.assign(found, changes);
      await manager
        .getRepository(entityType)
        .save(found as TEntity & ObjectLiteral);
      await runAll(context.afterSave);
      return Object.assign(found, notLoaded);
    }

    async remove(
      where: FindOptionsWhere<TEntity>,
      { organization, user, ifMatch }: ICaliobaseServiceOptions
    ) {
      const policy = getUserPolicy('delete', user, organization);

      return await deleteIfMatch(this.dataSource, ifMatch, async (manager) => {
        const allFound = await entityServiceQueryBuilder(
          entityType,
          manager,
          { where },
          {
            organization,
            user,
            policy,
            aclAccessLevels: Roles.fromMiniumLevel('writer'),
          }
        ).getMany();
        // Without If-Match there is nothing to compare, so delete as before.
        if (ifMatch != null) {
          const stale = await claimVersions(
            manager,
            entityType,
            allFound,
            ifMatch
          );
          if (stale) {
            return stale;
          }
        }
        for (const found of allFound) {
          await manager.getRepository(entityType).remove(found);
        }
        return allFound;
      });
    }
  }

  return CaliobaseServiceClass;
}

async function runAll(steps: SaveContext['afterSave']) {
  for (const step of steps) {
    await step();
  }
}

/** Says so when a unique value is already used, in any supported database. */
function rethrowConflict(error: unknown, name: string): never {
  const { code, message }: { code?: unknown; message?: string } =
    (error instanceof QueryFailedError && error.driverError) || {};
  if (
    code === '23505' ||
    code === 'ER_DUP_ENTRY' ||
    (String(code).startsWith('SQLITE_CONSTRAINT') &&
      String(message).includes('UNIQUE'))
  ) {
    throw new ConflictException(
      `'${name}', or a record inside it, has a value that is already used`
    );
  }
  throw error;
}

/**
 * Linked records that this person can't see are missing from a loaded record.
 * Saving it like that would remove those links, so only save the ones being
 * changed. Returns the ones set aside.
 */
function setAsideLinkedRecords(
  found: ObjectLiteral,
  { relations }: EntityMetadata,
  changes: ObjectLiteral
) {
  const aside: ObjectLiteral = {};
  for (const { propertyName, isManyToMany, isOneToMany } of relations) {
    const value = found[propertyName];
    if (
      value !== undefined &&
      (value === null || isManyToMany || isOneToMany) &&
      changes[propertyName] === undefined
    ) {
      aside[propertyName] = value;
      delete found[propertyName];
    }
  }
  return aside;
}

/** A record keeps its key. */
function assertSameKey(
  { primaryColumns }: EntityMetadata,
  record: ObjectLiteral,
  changes: ObjectLiteral
) {
  for (const column of primaryColumns) {
    const value = column.getEntityValue(changes);
    if (
      value != null &&
      String(value) !== String(column.getEntityValue(record))
    ) {
      throw new BadRequestException(
        `'${column.propertyPath}' can't be changed, because it is the key of the record`
      );
    }
  }
}
