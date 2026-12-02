import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CompanySettings, FinancialTransaction, Installment, PilotisDataState } from '../../types/pilotis';
import { getInvoiceReceipts, pendingInvoiceReceipts, receivedWithoutInvoiceTotal } from '../complianceWorkflows';
import { calcularPainelDashboard } from '../dashboard';
import { calcularResumoConformidade } from '../pilotisAdapters';
import { daysWithoutInvoice, safeInvoiceUrl, validateReceiptInvoice } from '../receiptInvoices';

test('recebimento com parcela é contado uma vez e emissão remove valor e alerta nos módulos', () => {
  const date = '2026-11-28';
  const parcel = { id: 'parcel', transactionId: 'tx', projectId: 'Empresa', label: '01', amount: 50.25,
    status: 'Recebida', invoiceStatus: 'A emitir', receivedDate: '2026-11-25' } as Installment;
  const tx = { id: 'tx', installmentId: 'parcel', projectId: 'Empresa', amount: 50.25,
    invoiceStatus: 'A emitir', date: '2026-11-24', entryKind: 'income', status: 'Recebido', description: 'Parcela 01' } as FinancialTransaction;
  const forecast: FinancialTransaction = { ...tx, id: 'forecast', installmentId: '', status: 'A vencer', isForecast: true, amount: 100 };
  const data: PilotisDataState = { settings: { invoiceAlertDays: 3 } as CompanySettings,
    installments: [parcel], transactions: [tx, forecast], clients: [], quotes: [], projects: [],
    stages: [], debts: [], dailyLogs: [], employees: [], allocations: [], pops: [], complianceItems: [], tenders: [],
    warrantyCalls: [], auditLogs: [] };
  assert.equal(receivedWithoutInvoiceTotal(data.transactions, data.installments), 50.25);
  assert.equal(calcularResumoConformidade([], data.transactions, date, data.installments).receitaSemNotaPendente, 50.25);
  const before = calcularPainelDashboard(data, date);
  assert.equal(before.receivedWithoutInvoice, 50.25);
  assert.ok(before.alerts.some((row) => row.categoria === 'notaFiscal' && row.referenciaId === 'parcel'));
  assert.ok(!calcularPainelDashboard(data, '2026-11-27').alerts.some((row) => row.categoria === 'notaFiscal'));

  const invoiceDetails = { number: '0009', issuedDate: date, url: 'https://example.invalid/nota-0009' };
  parcel.invoiceStatus = tx.invoiceStatus = 'Emitida';
  parcel.invoiceDetails = tx.invoiceDetails = invoiceDetails;
  assert.deepEqual(getInvoiceReceipts(data.transactions, data.installments)[0].invoiceDetails, invoiceDetails);
  assert.deepEqual(pendingInvoiceReceipts(getInvoiceReceipts(data.transactions, data.installments)), []);
  assert.equal(receivedWithoutInvoiceTotal(data.transactions, data.installments), 0);
  assert.equal(calcularResumoConformidade([], data.transactions, date, data.installments).receitaSemNotaPendente, 0);
  const after = calcularPainelDashboard(data, date);
  assert.equal(after.receivedWithoutInvoice, 0);
  assert.ok(!after.alerts.some((row) => row.categoria === 'notaFiscal'));
  assert.equal(receivedWithoutInvoiceTotal([forecast], []), null);
});

test('número preserva zeros à esquerda e links ou datas inválidos são recusados', () => {
  const today = '2026-11-28';
  assert.equal(safeInvoiceUrl('javascript:alert(1)'), '');
  assert.equal(safeInvoiceUrl('https://login:senha@example.invalid'), '');
  assert.equal(safeInvoiceUrl('https://example.invalid/emissor'), 'https://example.invalid/emissor');
  assert.deepEqual(validateReceiptInvoice({ number: ' 001 ', issuedDate: '', url: '' }, today),
    { number: '001', issuedDate: '', url: '' });
  assert.throws(() => validateReceiptInvoice({ number: '', issuedDate: '', url: '' }, today), /número/);
  assert.throws(() => validateReceiptInvoice({ number: '01', issuedDate: '2026-11-29', url: '' }, today), /data/);
  assert.equal(daysWithoutInvoice(today, today, 0), 0);
  assert.equal(daysWithoutInvoice('2026-11-29', today, 0), null);
});
