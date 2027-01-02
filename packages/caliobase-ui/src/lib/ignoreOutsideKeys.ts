/**
 * Keeps Editor.js from acting on keys that are pressed in other fields. It
 * treats them as its own while one of its blocks is current, which is the case
 * as soon as it loads. Tab then opens its menu instead of moving on.
 *
 * Its handler runs on the document, before any field's own. So the key code it
 * reads is hidden on the way there and put back right after it.
 */
export function ignoreOutsideKeys(
  editorElement: HTMLElement,
  editorIsReady: Promise<void>
) {
  const hideKeyCode = (event: KeyboardEvent) => {
    const { target } = event;
    if (
      target instanceof Element &&
      target !== document.body &&
      !editorElement.contains(target)
    ) {
      Object.defineProperty(event, 'keyCode', { value: 0, configurable: true });
    }
  };
  const restoreKeyCode = (event: KeyboardEvent) => {
    Reflect.deleteProperty(event, 'keyCode');
  };

  let isStopped = false;
  window.addEventListener('keydown', hideKeyCode, true);
  editorIsReady
    .then(() => {
      if (!isStopped) {
        document.addEventListener('keydown', restoreKeyCode, true);
      }
    })
    .catch((err) => console.error(err));

  return () => {
    isStopped = true;
    window.removeEventListener('keydown', hideKeyCode, true);
    document.removeEventListener('keydown', restoreKeyCode, true);
  };
}
