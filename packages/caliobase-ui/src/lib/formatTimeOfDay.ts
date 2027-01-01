const timeOfDay = /^(\d{2}):(\d{2})/;

/** Formats `18:30` or `18:30:00` in the reader's own style, such as `6:30 PM`. */
export function formatTimeOfDay(value: string, locale?: string) {
  const match = timeOfDay.exec(value);
  if (!match) {
    return value;
  }
  const date = new Date(2000, 0, 1, Number(match[1]), Number(match[2]));
  return date.toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
  });
}
