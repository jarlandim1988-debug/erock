import type { PageLife } from './socket-transport.ts';

/** A página do navegador, como o transporte precisa enxergá-la. */
export const browserPage: PageLife = {
  get hidden() {
    return document.visibilityState === 'hidden';
  },
  watch(listener) {
    document.addEventListener('visibilitychange', listener);
    window.addEventListener('pageshow', listener);
    window.addEventListener('online', listener);
    return () => {
      document.removeEventListener('visibilitychange', listener);
      window.removeEventListener('pageshow', listener);
      window.removeEventListener('online', listener);
    };
  },
};
