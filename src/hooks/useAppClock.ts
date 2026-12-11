import { useCallback, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { NavigationContext } from '@react-navigation/native';

/** Clock shared by status screens; refresh can also be used on focus. */
export function useAppClock(): { now: Date; refresh: () => void } {
  const navigation = useContext(NavigationContext);
  const [now, setNow] = useState(() => new Date());
  const refresh = useCallback(() => setNow(new Date()), []);

  useEffect(() => {
    const timer = setInterval(refresh, 60_000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [refresh]);

  useEffect(() => navigation?.addListener('focus', refresh), [navigation, refresh]);

  return { now, refresh };
}
