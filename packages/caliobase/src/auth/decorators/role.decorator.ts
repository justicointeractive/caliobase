import { CustomDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, Roles } from '../../entity-module/roles';

export const ALLOWED_ROLES = Symbol('allowed_roles');

/** Members with this role, or a higher one, can use the route. */
export const RequireRoleOrHigher = (role: Role): CustomDecorator<symbol> =>
  SetMetadata(ALLOWED_ROLES, Roles.fromMiniumLevel(role));

export const GetAllowedRoles = (
  reflector: Reflector,
  context: ExecutionContext
) =>
  reflector.getAllAndOverride(ALLOWED_ROLES, [
    context.getHandler(),
    context.getClass(),
  ]) as Role[] | undefined;
