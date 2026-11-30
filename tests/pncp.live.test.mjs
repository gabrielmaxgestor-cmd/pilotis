import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { withEmulatorDb } from './helpers/emulatorDb.mjs';

test('busca salva retorna edital real do PNCP e Acompanhar persiste prazos e habilitação', {
  skip: process.env.PILOTIS_LIVE_PNCP !== '1' || !process.env.FIRESTORE_EMULATOR_HOST,
}, async (context) => {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { connectFirestoreEmulator, doc, getDocFromServer, getFirestore, terminate } = await import('firebase/firestore');
  const { default: express } = await import('express');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  assert.ok(host === '127.0.0.1' || host === 'localhost');
  const config = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
  const app = initializeApp({ projectId: 'demo-pilotis' }, 'pncp-live');
  const db = getFirestore(app, config.firestore[0].database);
  const uid = 'pncp-' + randomUUID();
  const email = 'gabrielmaxgestor@gmail.com';
  const actor = 'Sócio';
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: uid, email, email_verified: true } });
  context.after(async () => { await terminate(db); await deleteApp(app); });
  const { createRecord, followPncpNotice, createPncpRouter } = await withEmulatorDb(db, async () => ({
    ...await import('../src/services/pilotisService.ts'), ...await import('../src/server/pncpRoutes.ts'),
  }));
  const api = express();
  api.use('/api/pncp', createPncpRouter({ authorizedEmail: email,
    verifyToken: async (token) => ({ uid, email, email_verified: token === 'local-test' }) }));
  const listener = api.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => listener.once('listening', resolve).once('error', reject));
  context.after(() => new Promise((resolve) => listener.close(resolve)));
  const filters = { label: 'Obras em São Paulo', keywords: 'obra, construção, reforma', locations: 'SP',
    minValue: 1, maxValue: null };
  const searchId = await createRecord('pncpSearches', uid, actor, filters, 'Busca de aceite PNCP');
  const saved = (await getDocFromServer(doc(db, 'pncpSearches', searchId))).data();
  let notice;
  for (let page = 1; page <= 10 && !notice; page++) {
    const response = await fetch('http://127.0.0.1:' + listener.address().port + '/api/pncp/search', {
      method: 'POST', headers: { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ filter: saved, page }),
    });
    const result = await response.json();
    assert.equal(response.status, 200, result.error);
    notice = result.items.find((item) => item.openingDate && item.closingDate);
    if (!result.more) break;
  }
  assert.ok(notice, 'Nenhum edital vigente com os filtros no PNCP');
  const followed = await followPncpNotice(uid, actor, notice);
  const tender = (await getDocFromServer(doc(db, 'tenders', followed.id))).data();
  for (const key of ['agency', 'objectTitle', 'estimatedValue', 'openingDate', 'openingTime', 'closingDate', 'closingTime']) {
    assert.equal(tender[key], notice[key], key);
  }
  assert.equal(tender.pncpNumber, notice.number);
  assert.equal(tender.status, 'Acompanhando');
  assert.deepEqual(tender.qualificationChecklist, { fiscal: false, labor: false, technical: false, financial: false });
  assert.equal((await followPncpNotice(uid, actor, notice)).created, false);
  context.diagnostic(JSON.stringify(notice));
});
