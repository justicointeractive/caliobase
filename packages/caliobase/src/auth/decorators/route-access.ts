import {
  CustomDecorator,
  ExecutionContext,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, Roles } from '../../entity-module/roles';
import { assert } from '../../lib/assert';
import { CaliobaseRequestUser } from '../jwt.strategy';
import { CHECKS_OWN_TOKEN, IS_PUBLIC } from './public.decorator';
import { ALLOWED_ROLES } from './role.decorator';

const CHECK_CALLER = Symbol('check_caller');

/** Throws unless the route is for this person. */
export type CheckCaller = (user: CaliobaseRequestUser) => void;

/**
 * For Caliobase's own routes that need more than a role, such as the one in a
 * record type's access rule. An app marks its routes instead.
 */
export const CheckedBy = (check: CheckCaller): CustomDecorator<symbol> =>
  SetMetadata(CHECK_CALLER, check);

/** For Caliobase's own routes that look at the token themselves. */
export const AnyCaliobaseToken = () => CheckedBy(() => undefined);

/** For a person's own account, whether or not they are a member. */
export const AnyAccount = () =>
  CheckedBy((user) => {
    assert(user.user, UnauthorizedException);
    assertNotMachine(user);
  });

/** A machine's pass is for an hour, so it can't get or give lasting access. */
export function assertNotMachine(user?: { machine?: boolean } | null) {
  assert(
    !user?.machine,
    UnauthorizedException,
    "a machine's pass can't do this. Exchange the machine token for a new one"
  );
}

export type RouteAccess =
  | { for: 'anyone' }
  | { for: 'its own token' }
  | { for: 'roles'; roles: Role[] }
  | { for: 'checked'; check: CheckCaller };

/** A route is for staff unless it, or else its controller, is marked. */
export function getRouteAccess(
  reflector: Reflector,
  context: Pick<ExecutionContext, 'getHandler' | 'getClass'>
): RouteAccess {
  for (const target of [context.getHandler(), context.getClass()]) {
    // the strictest first, in case one has several marks
    const roles = reflector.get<Role[] | undefined>(ALLOWED_ROLES, target);
    if (roles) {
      return { for: 'roles', roles };
    }
    const check = reflector.get<CheckCaller | undefined>(CHECK_CALLER, target);
    if (check) {
      return { for: 'checked', check };
    }
    if (reflector.get(CHECKS_OWN_TOKEN, target)) {
      return { for: 'its own token' };
    }
    if (reflector.get(IS_PUBLIC, target)) {
      return { for: 'anyone' };
    }
  }
  return { for: 'roles', roles: Roles.fromMiniumLevel('moderator') };
}
