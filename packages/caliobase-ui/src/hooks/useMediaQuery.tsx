import { useCallback, useSyncExternalStore } from 'react';

/** Follows a CSS media query, such as `(max-width: 767px)`. */
export function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = matchMedia(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    [query]
  );

  return useSyncExternalStore(
    subscribe,
    () => matchMedia(query)?.matches ?? false
  );
}

/** jsdom, which many sites test their admin in, has no `matchMedia`. */
function matchMedia(query: string) {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia(query)
    : undefined;
}
