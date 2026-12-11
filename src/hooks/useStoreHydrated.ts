/** Read persistence readiness and recoverable errors, never a fixed delay. */
import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { hasStoreHydrationFailed, subscribeStoreHydration } from './storeHydration';

export function useStoreHydration() {
  const [hydrated, setHydrated] = useState(() => useAppStore.persist.hasHydrated());
  const [failed, setFailed] = useState(hasStoreHydrationFailed);

  useEffect(() => {
    const refresh = () => {
      setHydrated(useAppStore.persist.hasHydrated());
      setFailed(hasStoreHydrationFailed());
    };
    const stopHydrating = useAppStore.persist.onHydrate(() => setHydrated(false));
    const stopFinished = useAppStore.persist.onFinishHydration(refresh);
    const stopErrors = subscribeStoreHydration(refresh);
    // Hydration may finish or fail between render and subscription.
    refresh();
    return () => {
      stopHydrating();
      stopFinished();
      stopErrors();
    };
  }, []);

  const retry = useCallback(() => {
    if (hasStoreHydrationFailed()) void useAppStore.persist.rehydrate();
  }, []);

  return { hydrated, failed, retry };
}

export function useStoreHydrated(): boolean {
  return useStoreHydration().hydrated;
}
