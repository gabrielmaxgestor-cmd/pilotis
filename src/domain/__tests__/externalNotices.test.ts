import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_NOTICE_PREFERENCES, externalNotices, noticeClock, validNoticePreferences } from '../externalNotices';
import type { FinancialTransaction, Installment, PilotisDataState } from '../../types/pilotis';

const date = '2026-11-28';
const due = { id: 'parcel-one', amount: 981.25, label: 'Nome privado', projectId: 'work', dueDate: '2026-11-29', status: 'A vencer' } as Installment;
const data: PilotisDataState = {
  settings: null, transactions: [{ id: 'mirror', entryKind: 'income', amount: 981.25, status: 'A vencer',
    isForecast: true, installmentId: due.id, date: due.dueDate } as FinancialTransaction],
  installments: [due], clients: [], quotes: [], projects: [], employees: [], allocations: [], stages: [],
  complianceItems: [], debts: [], dailyLogs: [], warrantyCalls: [], pops: [], tenders: [], auditLogs: [],
};
const prefs = { ...DEFAULT_NOTICE_PREFERENCES, email: true,
  types: { ...DEFAULT_NOTICE_PREFERENCES.types, cash: false } };

test('um vencimento amanhã produz um único item sem descrição ou valor, com a mesma chave no atraso', () => {
  const rows = externalNotices(data, prefs, date);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'Parcela a receber vence amanhã');
  assert.ok(rows[0].urgent);
  assert.match(rows[0].path, /registro=parcel-one/);
  assert.doesNotMatch(JSON.stringify(rows), /981|Nome privado/);
  assert.equal(externalNotices(data, prefs, '2026-11-30')[0].key, rows[0].key);
  assert.deepEqual(externalNotices(data, { ...prefs, leadDays: 0 }, date), []);
  assert.deepEqual(externalNotices(data, { ...prefs, types: { ...prefs.types, due: false } }, date), []);
  assert.deepEqual(externalNotices({ ...data, installments: [{ ...due, status: 'Recebida' }] }, prefs, date), []);
});

test('usa o horário de Brasília e valida as preferências', () => {
  assert.deepEqual(noticeClock(new Date('2026-11-29T02:30:00Z')), { date: '2026-11-28', time: '23:30', hour: '23' });
  assert.ok(validNoticePreferences(prefs));
  assert.ok(!validNoticePreferences({ ...prefs, time: '25:00' }));
  assert.ok(!validNoticePreferences({ ...prefs, leadDays: -1 }));
});
