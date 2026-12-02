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
  transactionsForInstallment?: (id: string) => Promise<(FinancialTransaction & { id: string })[]>;
  installmentsForTransaction?: (id: string) => Promise<(Installment & { id: string })[]>;
}) {
  const readTransaction = async (id: string) => {
    const row = await reader.transaction(id);
    if (!row) return undefined;
    if (row.ownerUid !== uid || row.entryKind !== 'income' || ['Estorno', 'Estornado'].includes(row.status)) throw new Error('Recebimento indisponível para esta operação.');
    return row;
  };
  const readInstallment = async (id: string) => {
    const row = await reader.installment(id);
    if (!row || row.ownerUid !== uid) throw new Error('Parcela indisponível para esta operação.');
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
    if (!transaction) installment = { ...installment, transactionId: '' };
  }
  if (!transaction && installment && reader.transactionsForInstallment) {
    const candidates = await reader.transactionsForInstallment(installmentId);
    const actual = candidates.filter(isActualReceipt);
    const usable = actual.length ? actual : candidates;
    if (usable.length > 1) throw new Error('Existem recebimentos duplicados para esta parcela. A operação foi preservada para evitar uma baixa incorreta.');
    if (usable.length) { transactionId = usable[0].id; transaction = await readTransaction(transactionId); }
  }
  if (!installment && transaction && reader.installmentsForTransaction) {
    const candidates = await reader.installmentsForTransaction(transactionId);
    if (candidates.length > 1) throw new Error('Existem parcelas duplicadas para este recebimento.');
    if (candidates.length) { installmentId = candidates[0].id; installment = await readInstallment(installmentId); }
  }
  if (!transaction && !installment) throw new Error('Selecione um recebimento válido.');
  if (transaction && installment?.transactionId && installment.transactionId !== transactionId && !await reader.transaction(installment.transactionId)) {
    installment = { ...installment, transactionId: '' };
  }
  if (transaction && installment && (
    transaction.projectId !== installment.projectId ||
    (transaction.installmentId && transaction.installmentId !== installmentId) ||
    (installment.transactionId && installment.transactionId !== transactionId) ||
    (transaction.installmentId !== installmentId && installment.transactionId !== transactionId)
  )) throw new Error('O vínculo aponta para outro recebimento. Nenhum registro foi alterado.');
  if (installment?.status !== 'Recebida' && (!transaction || !isActualReceipt(transaction))) throw new Error('Selecione um recebimento realizado.');
  return { transaction, installment, transactionId, installmentId,
    projectId: installment?.projectId || transaction?.projectId || 'Empresa' };
}
