import assert from 'node:assert/strict';
import { once } from 'node:events';

// Import the deployed entry point with native Node, without the tsx development loader.
const { default: app } = await import('../api/index.ts');
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(origin + '/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  const chat = await fetch(origin + '/api/ai/chat');
  assert.equal(chat.status, 401);
  assert.match(chat.headers.get('content-type'), /application\/json/);
  assert.equal((await chat.json()).error, 'Autenticação obrigatória.');
  console.log('API compilada inicia no Node e responde a saúde e autenticação.');
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
