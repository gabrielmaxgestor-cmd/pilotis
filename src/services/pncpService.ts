import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type { AuditMeta } from '../types/pilotis';
import type { PncpFilters, PncpMunicipality, PncpSearchPage } from '../domain/pncp';

export interface SavedPncpSearch extends AuditMeta, PncpFilters {
  id: string;
  label: string;
}

export const SAVED_PNCP_SEARCH_LIMIT = 50;

export function subscribePncpSearches(uid: string, onItems: (items: SavedPncpSearch[]) => void, onError: () => void) {
  return onSnapshot(query(collection(db, 'pncpSearches'), where('ownerUid', '==', uid), limit(SAVED_PNCP_SEARCH_LIMIT)),
    (snapshot) => onItems(snapshot.docs.map((row) => ({ ...row.data(), id: row.id } as SavedPncpSearch))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))), onError);
}

async function pncpRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Entre novamente para consultar o PNCP.');
  const response = await fetch('/api/pncp/' + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + token, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    cache: 'no-store',
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    const failure = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(failure?.error || 'A consulta está indisponível. Tente novamente em alguns minutos.');
  }
  return response.json();
}

export function searchPncp(filter: PncpFilters, page: number) {
  return pncpRequest<PncpSearchPage>('search', { method: 'POST', body: JSON.stringify({ filter, page }) });
}

export function loadPncpMunicipalities(state: string, signal: AbortSignal) {
  return pncpRequest<{ items: PncpMunicipality[] }>('municipalities?uf=' + encodeURIComponent(state), { signal });
}
