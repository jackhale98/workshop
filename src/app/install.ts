/**
 * Install to home screen + offline play. Registers the service worker (built by vite.config.ts) on
 * the deployed site, and keeps the browser's install prompt so the Paperwork screen can offer it.
 */
import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallPrompt | null = null;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());

export function initInstall() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallPrompt; notify(); });
  window.addEventListener('appinstalled', () => { deferred = null; notify(); });
  // only on the real site: file:// and the dev server don't get a worker
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => { /* offline play just won't be available */ });
  }
}

export type InstallState = 'installed' | 'prompt' | 'ios' | 'unavailable';

function state(): InstallState {
  if (typeof window === 'undefined') return 'unavailable';
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (standalone) return 'installed';
  if (deferred) return 'prompt';
  if (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  return 'unavailable';
}

export function useInstall(): InstallState {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, state, () => 'unavailable');
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const d = deferred;
  await d.prompt();
  const { outcome } = await d.userChoice;
  deferred = null; notify();
  return outcome === 'accepted';
}
