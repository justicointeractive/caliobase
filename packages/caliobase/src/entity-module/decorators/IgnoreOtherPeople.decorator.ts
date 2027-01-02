import { Type } from '@nestjs/common';

const KEY = Symbol('caliobase:ignore-other-people');

/**
 * For a link to a person, such as `userId`. Only staff can name someone else. Put
 * this on the property to save the record without the name that another person
 * sent, instead of refusing the request.
 */
export const IgnoreOtherPeople =
  (): PropertyDecorator => (prototype, property) => {
    const properties = Reflect.getMetadata(KEY, prototype.constructor) ?? [];
    Reflect.defineMetadata(
      KEY,
      [...properties, property],
      prototype.constructor
    );
  };

export function ignoresOtherPeople(
  entityType: Type<unknown>,
  properties: string[]
) {
  const marked: unknown[] = Reflect.getMetadata(KEY, entityType) ?? [];
  return properties.some((property) => marked.includes(property));
}
