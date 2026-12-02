import type { FinancialTransaction, Installment, InvoiceStatus, ReceiptInvoice } from '../types/pilotis';
import { receiptState } from './receiptState';
import { isValidISODate } from './formatters';

export interface ReceiptCorrection { date?: string; amount?: number; dueDate?: string; paymentMethod?: string; invoiceStatus?: InvoiceStatus; invoiceDetails?: ReceiptInvoice }
export function receiptSynchronization(row: { transaction?: FinancialTransaction; installment?: Installment; transactionId: string; installmentId: string }, newId: string, correction: ReceiptCorrection = {}) {
  const state = { ...receiptState(row.transaction, row.installment), ...correction };
  if (!isValidISODate(state.date) || !Number.isFinite(state.amount) || state.amount < 0) throw new Error('Informe uma data e um valor válidos para o recebimento.');
  const transactionId = row.transaction ? row.transactionId : newId;
  const invoice = { invoiceStatus: state.invoiceStatus, ...(state.invoiceDetails ? { invoiceDetails: state.invoiceDetails } : {}) };
  const transactionPatch = { ...invoice, amount: state.amount, date: state.date, dueDate: state.dueDate,
    paymentMethod: state.paymentMethod, status: 'Recebido', isForecast: false,
    ...(row.installment ? { installmentId: row.installmentId } : {}) };
  const newTransaction = row.installment ? { ...transactionPatch, entryKind: 'income', category: 'Receita de obra',
    description: ('Parcela ' + row.installment.label + ' · ' + row.installment.projectName).slice(0, 200),
    projectId: row.installment.projectId, projectName: row.installment.projectName || '', quoteId: row.installment.quoteId || '',
    installmentLabel: row.installment.label || '', source: 'orcamento' } : null;
  const installmentPatch = row.installment ? { ...invoice, amount: state.amount, receivedDate: state.date, dueDate: state.dueDate,
    transactionId, status: 'Recebida' } : null;
  return { state, transactionId, transactionPatch, newTransaction, installmentPatch };
}
