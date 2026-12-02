import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

// Use the real confirmation service and Firestore SDK against the isolated emulator.
// Substitute only the app's browser-specific Firebase initialization.
export async function withEmulatorDb(db, load) {
  const root = new URL('../../', import.meta.url);
  const appFirebase = new URL('src/lib/firebase.ts', root).href;
  globalThis.__pilotisRulesTestDb = db;
  const loader = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('.') && context.parentURL?.startsWith(root.href)) {
        const base = new URL(specifier, context.parentURL);
        for (const suffix of ['', '.ts', '/index.ts']) {
          const candidate = base.href + suffix;
          if (candidate.endsWith('.ts') && existsSync(fileURLToPath(candidate))) {
            return { url: candidate, shortCircuit: true };
          }
        }
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (url === appFirebase) {
        return { format: 'module', shortCircuit: true, source:
          'export const db = globalThis.__pilotisRulesTestDb; export const OperationType = {}; export const auth = {}; export function handleFirestoreError(error) { throw error; }' };
      }
      if (url.startsWith(root.href) && url.endsWith('.ts')) {
        const source = readFileSync(fileURLToPath(url), 'utf8');
        return { format: 'module', shortCircuit: true, source: stripTypeScriptTypes(source, { mode: 'transform' }) };
      }
      return next(url, context);
    },
  });
  try {
    return await load();
  } finally {
    loader.deregister();
    delete globalThis.__pilotisRulesTestDb;
  }
}
