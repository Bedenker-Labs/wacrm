'use client';

import { useEffect } from 'react';

/**
 * Registers the service worker (/sw.js) once per page load so Web Push
 * can be delivered when the app is closed. Mounted in the root layout
 * so it also runs on the login page (after signing in, the same
 * registration is reused by the push card).
 */
export function PwaRegister() {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.error('[pwa] service worker registration failed:', err);
      });
    };
    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
      return () => window.removeEventListener('load', register);
    }
  }, []);
  return null;
}
