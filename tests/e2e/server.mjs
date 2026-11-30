import { initializeApp } from 'firebase-admin/app';
import { createServer } from 'vite';
import { createApiApp } from '../../server.ts';

if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' || process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') {
  throw new Error('Inicie Auth e Firestore com firebase emulators:exec --project demo-pilotis.');
}
initializeApp({ projectId: 'demo-pilotis' });
process.env.STORAGE_EMULATOR_HOST = 'http://127.0.0.1:9199';
const app = createApiApp();
const vite = await createServer({ mode: 'e2e', server: { middlewareMode: true, hmr: false } });
app.use(vite.middlewares);
app.listen(4183, '127.0.0.1');
