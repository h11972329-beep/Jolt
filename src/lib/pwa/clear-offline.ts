/** Asks the service worker to drop stored dashboard pages: someone else may use this device next. */
export function clearOfflinePages(): void {
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "clear-cache" });
  } catch {}
}
