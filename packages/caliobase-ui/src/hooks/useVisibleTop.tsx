import { useEffect } from 'react';

/**
 * Keeps `--caliobase-visible-top` at the distance between the top of the page's
 * window and the part of it that can be seen. An iPhone slides the page up
 * behind its edge when the keyboard opens, which would take the header along.
 */
export function useVisibleTop() {
  useEffect(() => {
    const viewport = window.visualViewport;
    const { style } = document.documentElement;

    const update = () => {
      const isZoomedIn = (viewport?.scale ?? 1) > 1.01;
      const top = isZoomedIn ? 0 : Math.max(0, viewport?.offsetTop ?? 0);
      style.setProperty('--caliobase-visible-top', `${top}px`);
    };

    update();
    // Keeps the header from covering a field that receives the focus.
    style.scrollPaddingTop = 'calc(var(--caliobase-visible-top) + 6rem)';
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);

    return () => {
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      style.removeProperty('--caliobase-visible-top');
      style.scrollPaddingTop = '';
    };
  }, []);
}
