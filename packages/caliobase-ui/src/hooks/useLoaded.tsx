import { useCallback } from 'react';
import { useAsyncEffectState } from 'use-async-effect-state';

type Loaded<T> = { value?: T; error?: unknown };

/** Loads something, and keeps the error when that fails. */
export function useLoaded<T>(
  load: (signal: AbortSignal) => Promise<T>,
  deps: unknown[]
) {
  const [loaded, setLoaded, { reload }] = useAsyncEffectState<
    undefined,
    Loaded<T>
  >(
    undefined,
    async (signal) => {
      try {
        return { value: await load(signal) };
      } catch (error) {
        return signal.aborted ? {} : { error };
      }
    },
    deps
  );

  const loadAgain = useCallback(() => {
    setLoaded(undefined);
    reload();
  }, [reload, setLoaded]);

  return { ...loaded, reload, loadAgain };
}
