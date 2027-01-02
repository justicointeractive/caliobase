import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { hasSomeRole } from '../../entity-module/getPolicyFromStatements';
import { getRouteAccess } from '../decorators/route-access';
import { CaliobaseRequestUser } from '../jwt.strategy';

/** Decides who can use each route, and each websocket message. */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector) {
    super();
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    if (getRouteAccess(this.reflector, context).for === 'its own token') {
      return true;
    }
    return (await super.canActivate(context)) as boolean;
  }

  override getRequest(context: ExecutionContext) {
    if (context.getType<string>() !== 'ws') {
      return super.getRequest(context);
    }
    const { auth, headers } =
      context.switchToWs().getClient<Partial<Socket>>().handshake ?? {};
    return {
      headers: auth?.token
        ? { authorization: `Bearer ${auth.token}` }
        : { authorization: headers?.authorization },
      query: {},
    };
  }

  override handleRequest<
    TUser extends CaliobaseRequestUser = CaliobaseRequestUser
  >(err: Error, user: TUser, info: unknown, context: ExecutionContext): TUser {
    if (err) {
      throw err;
    }

    const access = getRouteAccess(this.reflector, context);
    if (access.for === 'anyone') {
      return user;
    }
    if (!user) {
      throw new UnauthorizedException();
    }
    if (access.for === 'checked') {
      access.check(user);
    } else if (access.for === 'roles' && !hasSomeRole(user, access.roles)) {
      throw new UnauthorizedException(
        `only members with one of these roles can do this: ${access.roles.join(
          ', '
        )}`
      );
    }
    return user;
  }
}

/** The part of a socket.io connection that says who opened it. */
type Socket = {
  handshake: {
    auth?: { token?: unknown };
    headers?: { authorization?: string };
  };
};
