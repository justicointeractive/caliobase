import { CustomDecorator, SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = Symbol('is_public');

/** Anyone can use the route. `request.user` is set if they send a token. */
export const Public = (): CustomDecorator<symbol> =>
  SetMetadata(IS_PUBLIC, true);

export const CHECKS_OWN_TOKEN = Symbol('checks_own_token');

/**
 * Anyone can use the route, because it checks a token of its own. Caliobase
 * doesn't read the request's token, and `request.user` is never set.
 */
export const ChecksOwnToken = (): CustomDecorator<symbol> =>
  SetMetadata(CHECKS_OWN_TOKEN, true);
