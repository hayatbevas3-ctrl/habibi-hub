import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App.tsx';
import './index.css';
import './lib/api.ts';
import { testConnection } from './lib/sanctuaryAuth.ts';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import { attemptChunkRecoveryReload } from './lib/lazyWithRetry.ts';

// Recover cleanly if Vite dev deps or production chunks rotate while a tab is open
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    attemptChunkRecoveryReload();
  });
}

// Initialize connectivity test
testConnection();

// Register Service Worker ONLY on Web (skip inside Capacitor APK/AAB WebView so native notifications & local bundle never collide)
const isNativeCapacitor =
  typeof window !== 'undefined' &&
  (Boolean((window as any).Capacitor?.isNativePlatform?.()) ||
    Boolean((window as any).AndroidAudioBridge) ||
    window.location.href.startsWith('capacitor://'));

if ('serviceWorker' in navigator) {
  if (isNativeCapacitor) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    }).catch(() => {});
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').then(async (registration) => {
        try {
          if ('periodicSync' in registration) {
            const status = await (navigator as any).permissions.query({ name: 'periodic-background-sync' });
            if (status.state === 'granted') {
              await (registration as any).periodicSync.register('sanctuary-prayer-alarm-check', {
                minInterval: 15 * 60 * 1000,
              });
            }
          }
          if ('sync' in registration) {
            await (registration as any).sync.register('sanctuary-alarm-sync');
          }
        } catch {}
      }).catch(registrationError => {
        console.log('SW registration failed: ', registrationError);
      });
    });

    const triggerDueAlarmCheck = () => {
      navigator.serviceWorker.ready.then((registration) => {
        registration.active?.postMessage({ type: 'CHECK_DUE_ALARMS' });
      }).catch(() => {});
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') triggerDueAlarmCheck();
    });
    window.addEventListener('focus', triggerDueAlarmCheck);
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <HashRouter>
        <App />
      </HashRouter>
    </ErrorBoundary>
  </StrictMode>,
);
