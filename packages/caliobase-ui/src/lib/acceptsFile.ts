/**
 * Checks a file against an `<input type="file">` accept list, such as
 * `.pdf,image/*`. Dropped files need this because browsers only apply the list
 * in their own file window.
 */
export function acceptsFile(
  { name, type }: Pick<File, 'name' | 'type'>,
  accept: string
) {
  const accepted = accept
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== '');

  return (
    accepted.length === 0 ||
    accepted.some((entry) => {
      if (entry.startsWith('.')) {
        return name.toLowerCase().endsWith(entry);
      }
      if (entry.endsWith('/*')) {
        return type.toLowerCase().startsWith(entry.slice(0, -1));
      }
      return type.toLowerCase() === entry;
    })
  );
}
