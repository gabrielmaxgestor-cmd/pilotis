import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApiApp } from '../../../server';

test('health e erro forçado geram evento técnico sem dados sensíveis', async () => {
  const events: string[] = [];
  const original = console.error;
  console.error = (line) => events.push(String(line));
  const app = createApiApp({ authorizedCompanyEmail: 'test@example.invalid',
    verifyIdToken: async () => ({ email: 'test@example.invalid', email_verified: true, uid: 'test' }) });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  try {
    assert.deepEqual(await (await fetch(base + '/health')).json(), { status: 'ok' });
    const response = await fetch(base + '/api/support/test-error', {
      method: 'POST', headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'PRIVATE CUSTOMER', amount: 12345 }),
    });
    assert.equal(response.status, 500);
    const { code } = await response.json();
    assert.ok(events.some((line) => JSON.parse(line).incidentCode === code));
    const frontend = await fetch(base + '/api/incidents', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'render', code: crypto.randomUUID(), error: 'PRIVATE CUSTOMER 12345' }),
    });
    assert.equal(frontend.status, 202);
    assert.equal(events.length, 2);
    assert.ok(events.every((line) => !/PRIVATE|12345|secret|example/.test(line)));
  } finally {
    console.error = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
