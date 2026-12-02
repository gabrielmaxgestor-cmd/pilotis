import express from 'express';
import { randomUUID } from 'node:crypto';

export type IncidentKind = 'render' | 'browser' | 'promise' | 'server' | 'forced';
const kinds: IncidentKind[] = ['render', 'browser', 'promise', 'server', 'forced'];

// Only fixed technical categories and generated IDs enter the monitoring sink.
export function reportIncident(kind: IncidentKind, code: string = randomUUID()) {
  const event = {
    severity: 'ERROR',
    '@type': 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent',
    serviceContext: { service: 'pilotis' },
    message: 'Pilotis incident ' + kind,
    incidentCode: code,
  };
  console.error(JSON.stringify(event));
  return code;
}

export function monitoringRouter() {
  const router = express.Router();
  let hits = 0;
  let windowStart = Date.now();
  router.post('/', express.json({ limit: '1kb' }), (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (Date.now() - windowStart >= 60_000) { hits = 0; windowStart = Date.now(); }
    if (++hits > 30) { res.status(429).json({ error: 'Tente novamente em um minuto.' }); return; }
    const { kind, code } = req.body ?? {};
    if (!kinds.includes(kind) || kind === 'server' || kind === 'forced' ||
        typeof code !== 'string' || !/^[a-f0-9-]{36}$/.test(code)) {
      res.sendStatus(400); return;
    }
    reportIncident(kind, code);
    res.status(202).json({ code });
  });
  return router;
}
