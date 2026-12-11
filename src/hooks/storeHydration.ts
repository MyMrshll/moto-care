/** Observe failures before automatic hydration, without changing persisted data. */
let hydrationFailed = false;
const listeners = new Set<() => void>();

function setHydrationFailed(failed: boolean) {
  hydrationFailed = failed;
  listeners.forEach((listener) => listener());
}

export function hasStoreHydrationFailed(): boolean {
  return hydrationFailed;
}

export function subscribeStoreHydration(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// Zustand swallows hydration errors and does not emit onFinishHydration for them.
// Register this callback in persist options, before the initial storage read.
export function trackStoreHydration() {
  setHydrationFailed(false);
  return (state: unknown, error?: unknown) => {
    if (state === undefined || error !== undefined) setHydrationFailed(true);
  };
}
