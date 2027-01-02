import { Type, UnauthorizedException } from '@nestjs/common';
import { CheckedBy } from '../../auth/decorators/route-access';
import { assert } from '../../lib/assert';
import { getPolicyFromStatements } from '../getPolicyFromStatements';
import { EntityActions } from '../roles';
import { CaliobaseEntity } from './CaliobaseEntity.decorator';

/**
 * The record type's access rule says who can use the route. This only looks at
 * who is asking. Which records they can use is up to the service.
 */
export const FollowsAccessRule = (
  entityType: Type<unknown>,
  action: EntityActions
) =>
  CheckedBy((user) => {
    const isShared =
      CaliobaseEntity.get(entityType)?.organizationOwner === false;
    assert(
      isShared || user.organization,
      UnauthorizedException,
      "the access token isn't for an organization"
    );
    getPolicyFromStatements({
      entityType,
      action,
      user,
      organization: isShared ? null : user.organization,
    });
  });
