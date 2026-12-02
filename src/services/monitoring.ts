export function reportBrowserIncident(kind: 'render' | 'browser' | 'promise') {
  const code = crypto.randomUUID();
  void fetch('/api/incidents', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, code }), keepalive: true,
  }).catch(() => undefined);
  return code;
}

export function installBrowserMonitoring() {
  window.addEventListener('error', () => reportBrowserIncident('browser'));
  window.addEventListener('unhandledrejection', () => reportBrowserIncident('promise'));
}
