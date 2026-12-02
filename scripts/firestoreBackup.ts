import { initializeApp } from 'firebase-admin/app';
import { DocumentReference, GeoPoint, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { readFileSync, createWriteStream, createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGzip, createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const config = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const projectId = process.env.BACKUP_PROJECT_ID || config.projectId;
const databaseId = process.env.BACKUP_DATABASE_ID || config.firestoreDatabaseId;
initializeApp({ projectId });
const db = getFirestore(databaseId);

// Tagged values also preserve maps containing keys that look like type markers.
export function encode(value: any): any {
  if (value instanceof Timestamp) return ['timestamp', value.seconds, value.nanoseconds];
  if (value instanceof GeoPoint) return ['geo', value.latitude, value.longitude];
  if (value instanceof DocumentReference) return ['ref', value.path];
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return ['bytes', Buffer.from(value).toString('base64')];
  if (Array.isArray(value)) return ['array', value.map(encode)];
  if (value && typeof value === 'object') return ['map', Object.entries(value).map(([key, item]) => [key, encode(item)])];
  if (typeof value === 'number' && !Number.isFinite(value)) return ['number', String(value)];
  return ['value', value];
}

export function decode(value: any): any {
  const [type, item, extra] = value;
  switch (type) {
    case 'timestamp': return new Timestamp(item, extra);
    case 'geo': return new GeoPoint(item, extra);
    case 'ref': return db.doc(item);
    case 'bytes': return Buffer.from(item, 'base64');
    case 'array': return item.map(decode);
    case 'map': return Object.fromEntries(item.map(([key, data]) => [key, decode(data)]));
    case 'number': return Number(item);
    case 'value': return item;
    default: throw Error('Tipo inválido no backup.');
  }
}

async function* documents(collections: FirebaseFirestore.CollectionReference[]): AsyncGenerator<string> {
  for (const collection of collections) {
    // listDocuments includes missing ancestor documents with existing subcollections.
    for (const ref of await collection.listDocuments()) {
      const snapshot = await ref.get();
      if (snapshot.exists) yield JSON.stringify({ path: ref.path, data: encode(snapshot.data()) }) + '\n';
      yield* documents(await ref.listCollections());
    }
  }
}

export async function backup() {
  const bucketName = process.env.BACKUP_BUCKET;
  if (!bucketName) throw Error('Configure BACKUP_BUCKET.');
  const directory = await mkdtemp(join(tmpdir(), 'pilotis-backup-'));
  try {
    const filename = join(directory, 'backup.jsonl.gz');
    const header = JSON.stringify({ format: 'pilotis-firestore-v1', projectId, databaseId, createdAt: new Date().toISOString() }) + '\n';
    async function* content() { yield header; yield* documents(await db.listCollections()); }
    await pipeline(Readable.from(content()), createGzip(), createWriteStream(filename));
    const destination = 'firestore-json/' + new Date().toISOString().replaceAll(':', '-') + '.jsonl.gz';
    await getStorage().bucket(bucketName).upload(filename, {
      destination, preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { contentType: 'application/gzip', cacheControl: 'no-store' },
    });
    console.log(JSON.stringify({ status: 'backup-complete', destination }));
  } finally { await rm(directory, { recursive: true, force: true }); }
}

async function restore(file: string, apply: boolean) {
  let count = 0;
  async function walk(write: boolean) {
    const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
    let first = true;
    try {
      for await (const line of lines) {
        const row = JSON.parse(line);
        if (first) {
          if (row.format !== 'pilotis-firestore-v1') throw Error('Formato inválido.');
          first = false;
          continue;
        }
        if (typeof row.path !== 'string' || row.path.split('/').length % 2 || row.path.split('/').some((part) => !part)) {
          throw Error('Caminho inválido.');
        }
        const data = decode(row.data);
        if (write) await db.doc(row.path).set(data);
        else count++;
      }
      if (first) throw Error('Backup vazio.');
    } finally { lines.close(); }
  }
  await walk(false);
  if (apply) await walk(true);
  console.log(JSON.stringify({ status: apply ? 'restore-complete' : 'restore-validated', documents: count }));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const mode = process.argv[2];
  if (mode === 'backup') await backup();
  else if (mode === 'restore' && process.argv[3]) {
    if (!process.env.BACKUP_PROJECT_ID || !process.env.BACKUP_DATABASE_ID) throw Error('Informe explicitamente o projeto e o banco de restauração.');
    await restore(process.argv[3], process.argv.includes('--apply'));
  } else throw Error('Use backup ou restore ARQUIVO [--apply].');
}
