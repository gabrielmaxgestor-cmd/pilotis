import assert from 'node:assert/strict';
import { test } from 'node:test';
import { receiptState, synchronizeReceiptView } from '../receiptState';
import { receiptSynchronization } from '../receiptSynchronization';
import { resolveReceiptInvoiceTarget } from '../receiptInvoices';
import type { FinancialTransaction, Installment } from '../../types/pilotis';
const parcel = { id: 'parcel', ownerUid: 'company', projectId: 'site', amount: 100, receivedDate: '2026-11-20', dueDate: '2026-11-20',
  status: 'Recebida', transactionId: 'tx', invoiceStatus: 'A emitir', label: '1' } as Installment;
const transaction = { id: 'tx', ownerUid: 'company', projectId: 'site', amount: 90, date: '2026-11-19', dueDate: '2026-11-20',
  entryKind: 'income', status: 'Recebido', isForecast: false, installmentId: 'parcel', invoiceStatus: 'Emitida',
  invoiceDetails: { number: '23', issuedDate: '2026-11-20', url: '' } } as FinancialTransaction;

test('a leitura usa o mesmo valor, data, nota e estado sem alterar as fontes', () => {
  const raw = { transactions: [transaction], installments: [parcel] };
  const view = synchronizeReceiptView(raw);
  assert.equal(view.transactions[0].amount, 90); assert.equal(view.installments[0].amount, 90);
  assert.equal(view.transactions[0].date, view.installments[0].receivedDate);
  assert.equal(view.installments[0].invoiceStatus, 'Emitida');
  assert.deepEqual(view.installments[0].invoiceDetails, transaction.invoiceDetails);
  assert.equal(raw.transactions[0].amount, 90); assert.equal(raw.installments[0].invoiceStatus, 'A emitir');
  const undone = synchronizeReceiptView({ transactions: [{ ...transaction, status: 'Estornado' }], installments: [{ ...parcel, status: 'A vencer', transactionId: '' }] });
  assert.equal(undone.installments[0].status, 'A vencer');
});
test('o plano espelha correção e recria lançamento ausente sem duplicar parcela', () => {
  const row = { installment: parcel, installmentId: parcel.id, transactionId: '', transaction: undefined };
  const plan = receiptSynchronization(row, 'new-tx', { amount: 125, date: '2026-11-21' });
  assert.equal(plan.installmentPatch.transactionId, 'new-tx');
  assert.equal(plan.newTransaction.amount, plan.installmentPatch.amount);
  assert.equal(plan.newTransaction.date, plan.installmentPatch.receivedDate);
  assert.equal(plan.newTransaction.installmentId, parcel.id);
});
test('vínculo reverso ou referência removida é recomposto; outra obra é recusada', async () => {
  const result = await resolveReceiptInvoiceTarget('company', { installmentId: parcel.id }, {
    installment: async () => ({ ...parcel, transactionId: 'missing' }),
    transaction: async (id) => id === 'tx' ? transaction : undefined,
    transactionsForInstallment: async () => [transaction],
  });
  assert.equal(result.transactionId, 'tx');
  await assert.rejects(resolveReceiptInvoiceTarget('company', { installmentId: parcel.id }, {
    installment: async () => parcel, transaction: async () => ({ ...transaction, projectId: 'another' }),
  }), /outro recebimento/);
  const changed = { ...transaction, updatedAt: { toMillis: () => 20 } };
  assert.equal(receiptState(changed, parcel).amount, 90);
  assert.equal(receiptState(changed, { ...parcel, updatedAt: { toMillis: () => 30 } }).amount, 100);
});
