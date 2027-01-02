/**
 * Makes a button large enough for a finger on a touch screen, and leaves it as
 * it is with a mouse.
 */
export const touchTarget =
  '[@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:min-w-[44px]';

/** A touch screen without room for a table, or any narrow window. */
export const phoneQuery =
  '(max-width: 767.98px), (max-width: 1023.98px) and (pointer: coarse)';
