import { readAiData, toTurn, type AiStore, type StoredAiTurn } from './aiStore.ts';
import type { CompanySettings } from '../types/pilotis.ts';

type Value = {
  stringValue?: string; timestampValue?: string; referenceValue?: string;
  integerValue?: string; doubleValue?: number; booleanValue?: boolean; nullValue?: null;
  arrayValue?: { values?: Value[] }; mapValue?: { fields?: Record<string, Value> };
};
type Document = { name: string; fields?: Record<string, Value> };

function decode(value: Value): unknown {
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('booleanValue' in value) return value.booleanValue;
  if (value.arrayValue) return (value.arrayValue.values ?? []).map(decode);
  if (value.mapValue) return fields(value.mapValue.fields);
  return value.stringValue ?? value.timestampValue ?? value.referenceValue ?? null;
}

function fields(source: Record<string, Value> = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(source).map(([key, value]) => [key, decode(value)]));
}

function encode(value: unknown): Value {
  if (value == null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number' && Number.isFinite(value)) return Number.isInteger(value)
    ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (typeof value === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(value)
    .filter(([, item]) => item !== undefined).map(([key, item]) => [key, encode(item)])) } };
  throw new Error('Valor incompatível com o histórico da IA.');
}

class FirestoreRestError extends Error {
  constructor(readonly status: number) { super('Falha no acesso autenticado ao Firestore.'); }
}

export function createAiRestStore(target: { projectId: string; databaseId: string }, token: string, uid: string): AiStore {
  const database = `projects/${target.projectId}/databases/${target.databaseId}`;
  const origin = process.env.FIRESTORE_EMULATOR_HOST
    ? `http://${process.env.FIRESTORE_EMULATOR_HOST}` : 'https://firestore.googleapis.com';
  const base = `${origin}/v1/${database}/documents`;
  const historyPath = `conversasIA/${encodeURIComponent(uid)}/mensagens`;
  const owns = (owner: string) => { if (owner !== uid) throw new Error('Histórico indisponível para esta sessão.'); };
  async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
    const response = await fetch(base + path, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20_000), cache: 'no-store',
    });
    if (!response.ok) throw new FirestoreRestError(response.status);
    return response.json() as Promise<T>;
  }
  async function document(path: string) {
    try { return await request<Document>('/' + path); }
    catch (error) { if (error instanceof FirestoreRestError && error.status === 404) return undefined; throw error; }
  }
  async function query(parent: string, structuredQuery: object) {
    const result = await request<Array<{ document?: Document }>>(parent + ':runQuery', 'POST', { structuredQuery });
    return result.flatMap((row) => row.document ? [row.document] : []);
  }
  const find: AiStore['find'] = async (owner, id) => {
    owns(owner);
    const row = await document(`${historyPath}/${encodeURIComponent(id)}`);
    return row && toTurn(id, fields(row.fields) as StoredAiTurn, uid);
  };
  return {
    async read(owner, topics) {
      owns(owner);
      return readAiData({
        settings: async () => {
          const row = await document(`companySettings/${encodeURIComponent(uid)}`);
          return row ? fields(row.fields) as unknown as CompanySettings : undefined;
        },
        async rows<T>(collection: string, required: boolean, selectedFields?: string[]) {
          if (!required) return [];
          const result: T[] = [];
          let cursor: string | undefined;
          for (;;) {
            const page = await query('', {
              from: [{ collectionId: collection }],
              where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: uid } } },
              orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }], limit: 200,
              ...(selectedFields ? { select: { fields: selectedFields.map((fieldPath) => ({ fieldPath })) } } : {}),
              ...(cursor ? { startAt: { values: [{ referenceValue: cursor }], before: false } } : {}),
            });
            result.push(...page.map((row) => ({ ...fields(row.fields), id: row.name.split('/').at(-1) } as T)));
            if (page.length < 200) return result;
            cursor = page[page.length - 1].name;
          }
        },
      }, uid, topics);
    },
    async history(owner) {
      owns(owner);
      const rows = await query(`/conversasIA/${encodeURIComponent(uid)}`, {
        from: [{ collectionId: 'mensagens' }], orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: 80,
      });
      return rows.map((row) => toTurn(row.name.split('/').at(-1)!, fields(row.fields) as StoredAiTurn, uid))
        .filter((turn): turn is NonNullable<typeof turn> => Boolean(turn)).reverse();
    },
    find,
    async save(owner, id, turn) {
      owns(owner);
      try {
        const row = await request<Document>(`/${historyPath}/${encodeURIComponent(id)}?currentDocument.exists=false`, 'PATCH', {
          fields: encode(turn).mapValue!.fields,
        });
        return toTurn(id, fields(row.fields) as StoredAiTurn, uid)!;
      } catch (error) {
        if (error instanceof FirestoreRestError && [400, 403, 409].includes(error.status)) {
          const previous = await find(owner, id);
          if (previous) return previous;
        }
        throw error;
      }
    },
  };
}
