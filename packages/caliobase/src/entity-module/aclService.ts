import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ObjectLiteral, Repository } from 'typeorm';
import { AclItem } from '../auth/entities/acl.entity';
import { ICaliobaseServiceOptions } from './ICaliobaseService';
import { hasSomeRole } from './getPolicyFromStatements';
import { Role, Roles } from './roles';

type Where = { objectId?: string; organizationId?: string };

/**
 * Who a record is shared with. The level that the acl gives an organization
 * says what its people can do here: any of them can read the list, and managers
 * of an organization with the manager level can change it. Nobody can give, or
 * take away, a level above their organization's own.
 */
export function aclService(repository: Repository<AclItem<unknown>>) {
  async function getOwnLevel(
    { objectId }: Where,
    { organization, user }: ICaliobaseServiceOptions,
    minimum: Role
  ) {
    const own =
      objectId != null &&
      organization != null &&
      hasSomeRole(user, Roles.fromMiniumLevel(minimum))
        ? await repository.findOneBy({
            objectId,
            organizationId: organization.id,
          })
        : null;
    if (!own || !Roles.fromMiniumLevel(minimum).includes(own.access)) {
      throw new UnauthorizedException();
    }
    return own.access;
  }

  function assertNotAbove(own: Role, ...levels: (Role | undefined)[]) {
    const grantable = Roles.fromMaxLevel(own);
    if (levels.some((level) => level != null && !grantable.includes(level))) {
      throw new UnauthorizedException(
        `this organization's level on the record is '${own}'`
      );
    }
  }

  return {
    async create(create: ObjectLiteral, options: ICaliobaseServiceOptions) {
      const own = await getOwnLevel(create, options, 'manager');
      assertNotAbove(own, create['access']);
      const key = {
        objectId: create['objectId'],
        organizationId: options.organization?.id,
      };
      if (await repository.existsBy(key)) {
        throw new ConflictException(
          'this record is already shared with this organization'
        );
      }
      return await repository.save(
        repository.create({ ...key, access: create['access'] })
      );
    },

    async findAll(
      { where }: { where: Where },
      options: ICaliobaseServiceOptions
    ) {
      await getOwnLevel(where, options, 'guest');
      const items = await repository.findBy(where);
      return { items, total: items.length };
    },

    async findOne(
      { where }: { where: Where },
      options: ICaliobaseServiceOptions
    ) {
      await getOwnLevel(where, options, 'guest');
      return await repository.findOneBy(where);
    },

    async update(
      where: Where,
      { access }: { access?: Role },
      options: ICaliobaseServiceOptions
    ) {
      const own = await getOwnLevel(where, options, 'manager');
      const items = await repository.findBy(where);
      assertNotAbove(own, access, ...items.map((item) => item.access));
      for (const item of items) {
        item.access = access ?? item.access;
        await repository.save(item);
      }
      return items;
    },

    async remove(where: Where, options: ICaliobaseServiceOptions) {
      const own = await getOwnLevel(where, options, 'manager');
      const items = await repository.findBy(where);
      assertNotAbove(own, ...items.map((item) => item.access));
      return await repository.remove(items);
    },
  };
}
