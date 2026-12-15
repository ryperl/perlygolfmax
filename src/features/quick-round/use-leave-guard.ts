import { useEffect } from 'react';

/**
 * While `active`, asks before the page is closed or the in-app route changes, for work that may already be saved
 * but is not yet confirmed. Declining a route change restores the previous route.
 */
export function useLeaveGuard(active: boolean, message: string): void {
  useEffect(() => {
    if (!active) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    const previousHash = window.location.hash;
    const navigate = (event: HashChangeEvent) => {
      if (window.location.hash === previousHash) return;
      if (window.confirm(message)) return;
      event.stopImmediatePropagation();
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${previousHash}`);
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('hashchange', navigate, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('hashchange', navigate, true);
    };
  }, [active, message]);
}
