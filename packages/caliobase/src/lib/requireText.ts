import { BadRequestException } from '@nestjs/common';

/**
 * Checks that a value from a request is text before it is used to find
 * something.
 */
export function requireText(
  value: unknown,
  name: string,
  error: new (message: string) => Error = BadRequestException
): asserts value is string {
  if (typeof value !== 'string' || value === '') {
    throw new error(`${name} is required`);
  }
}

/**
 * Passes on the conditions of a search, and refuses one with an undefined
 * value. Use it for every search in code that handles accounts.
 *
 * TypeORM can do this itself from 0.3.27, with `invalidWhereValuesBehavior`.
 * That is a setting of the site's own connection, so it isn't Caliobase's to
 * change: it would also apply to the site's own searches.
 */
export function everyValue<T extends object>(where: T): T {
  for (const [name, value] of Object.entries(where)) {
    if (value === undefined) {
      throw new TypeError(`a search can't leave out '${name}'`);
    }
    if (value && Object.getPrototypeOf(value) === Object.prototype) {
      everyValue(value);
    }
  }
  return where;
}
