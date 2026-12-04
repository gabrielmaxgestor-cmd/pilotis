import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  getFirestore,
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const emulated = import.meta.env.MODE === 'e2e';
const app = initializeApp(emulated ? {
  apiKey: 'demo-api-key', appId: 'demo-app', projectId: 'demo-pilotis', authDomain: 'localhost',
} : firebaseConfig);

let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    {
      // Local emulators can buffer streaming responses on Windows.
      ...(emulated ? { experimentalForceLongPolling: true } : {}),
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId,
  );
} catch {
  dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = dbInstance;
export const auth = getAuth(app);
if (emulated) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(error: unknown, operation: OperationType, path: string | null): never {
  const code = (error as { code?: string } | null)?.code;
  if (!code && error instanceof Error) throw error;
  const collection = path?.split('/')[0] ?? 'registro';
  console.error('Firestore', { operation, collection, code });
  if (code === 'permission-denied') {
    throw new Error('O Firebase recusou a operação. Confira a conta e as regras publicadas no banco da empresa. Código: FS-PERMISSION.');
  }
  throw new Error('Não foi possível acessar os dados. Tente novamente. Código: FS-ACCESS.');
}
