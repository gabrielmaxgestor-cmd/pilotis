import { useState } from 'react';
import type { PilotisDataState, FinancialTransaction } from '../types/pilotis';

export type FinancialDefaults = { paymentMethod?: string; projectId?: string; creditor?: string };
function milliseconds(value: unknown, date = '') {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') return value.toMillis() as number;
  return Date.parse(date) || 0;
}
const normalized = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export function suggestExpenseCategory(description: string, history: FinancialTransaction[]) {
  const text = normalized(description);
  if (text.length < 3) return undefined;
  const rows = history.filter((row) => row.entryKind === 'expense' && !['Estorno', 'Estornado'].includes(row.status));
  const exact = rows.find((row) => normalized(row.description) === text);
  return (exact || rows.find((row) => normalized(row.description).includes(text) || text.includes(normalized(row.description)) && normalized(row.description).length >= 3))?.category;
}
export function useFinancialDefaults(uid: string, data: PilotisDataState) {
  const key = 'pilotis:financial-defaults:' + uid;
  const [saved, setSaved] = useState<FinancialDefaults>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '{}');
      return Object.fromEntries(['paymentMethod', 'projectId', 'creditor'].filter((field) => typeof value?.[field] === 'string').map((field) => [field, value[field]]));
    } catch { return {}; }
  });
  const history = [...data.transactions].filter((row) => !['Estorno', 'Estornado'].includes(row.status))
    .sort((a, b) => milliseconds(b.createdAt, b.date) - milliseconds(a.createdAt, a.date));
  const projectId = saved.projectId || history.find((row) => row.projectId)?.projectId;
  const defaults: FinancialDefaults = {
    paymentMethod: saved.paymentMethod || history.find((row) => row.paymentMethod?.trim())?.paymentMethod || '',
    projectId: projectId === 'Empresa' || data.projects.some((row) => row.id === projectId) ? projectId : '',
    creditor: saved.creditor || [...data.debts].sort((a, b) => milliseconds(b.createdAt) - milliseconds(a.createdAt))[0]?.creditor || '',
  };
  function remember(values: FinancialDefaults) {
    setSaved((before) => {
      const next = { ...before, ...values };
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* The operation remains valid if storage is unavailable. */ }
      return next;
    });
  }
  return { defaults, remember, history };
}
