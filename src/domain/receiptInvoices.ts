import { isActualReceipt, type InvoiceReceiptTarget } from './complianceWorkflows';
import { diffDaysISO, isValidISODate } from './formatters';
import type { CompanySettings, FinancialTransaction, Installment, ReceiptInvoice } from '../types/pilotis';

export const DEFAULT_INVOICE_ALERT_DAYS = 7;

export function invoiceAlertDays(settings?: Pick<CompanySettings, 'invoiceAlertDays'> | null) {
  const days = settings?.invoiceAlertDays;
  return typeof days === 'number' && Number.isInteger(days) && days >= 0 && days <= 365 ? days : DEFAULT_INVOICE_ALERT_DAYS;
}

export function safeInvoiceUrl(value?: string) {
  const text = (value ?? '').trim();
  if (!/^https:\/\/[^/\s]+/i.test(text) || text.length > 500) return '';
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 500 ? url.href : '';
  } catch { return ''; }
}

export function validateReceiptInvoice(input: Omit<ReceiptInvoice, 'file'>, today: string) {
  const number = input.number.trim();
  const issuedDate = input.issuedDate.trim();
  const url = safeInvoiceUrl(input.url);
  if (!number || number.length > 60) throw new Error('Informe o número da nota fiscal com até 60 caracteres.');
  if (issuedDate && (!isValidISODate(issuedDate) || issuedDate > today)) throw new Error('Informe uma data de emissão válida até hoje.');
  if (input.url.trim() && !url) throw new Error('Informe um link HTTPS válido para a nota.');
  return { number, issuedDate, url };
}

export function daysWithoutInvoice(receivedDate: string, today: string, threshold: number) {
  const days = diffDaysISO(today, receivedDate);
  return days !== null && days >= threshold ? days : null;
}

export async function resolveReceiptInvoiceTarget(uid: string, target: InvoiceReceiptTarget, reader: {
  transaction: (id: string) => Promise<FinancialTransaction | undefined>;
  installment: (id: string) => Promise<Installment | undefined>;
}) {
  const readTransaction = async (id: string) => {
    const row = await reader.transaction(id);
    if (!row || row.ownerUid !== uid || !isActualReceipt(row)) throw new Error('O lançamento precisa ser um recebimento realizado.');
    return row;
  };
  const readInstallment = async (id: string) => {
    const row = await reader.installment(id);
    if (!row || row.ownerUid !== uid || row.status !== 'Recebida') throw new Error('A parcela precisa estar recebida no Financeiro.');
    return row;
  };
  let transactionId = target.transactionId ?? '';
  let installmentId = target.installmentId ?? '';
  let transaction = transactionId ? await readTransaction(transactionId) : undefined;
  let installment = installmentId ? await readInstallment(installmentId) : undefined;
  if (!installment && transaction?.installmentId) {
    installmentId = transaction.installmentId;
    installment = await readInstallment(installmentId);
  }
  if (!transaction && installment?.transactionId) {
    transactionId = installment.transactionId;
    transaction = await readTransaction(transactionId);
  }
  if (!transaction && !installment) throw new Error('Selecione um recebimento válido.');
  if (transaction && installment && (
    transaction.projectId !== installment.projectId ||
    (transaction.installmentId && transaction.installmentId !== installmentId) ||
    (installment.transactionId && installment.transactionId !== transactionId) ||
    (transaction.installmentId !== installmentId && installment.transactionId !== transactionId)
  )) throw new Error('Confira o vínculo entre a parcela e o lançamento no Financeiro.');
  return { transaction, installment, transactionId, installmentId,
    projectId: installment?.projectId || transaction?.projectId || 'Empresa' };
}
