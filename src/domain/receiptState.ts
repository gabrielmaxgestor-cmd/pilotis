import type { FinancialTransaction, Installment, InvoiceStatus } from '../types/pilotis';

const actual = (row?: FinancialTransaction) => row?.entryKind === 'income' && row.status === 'Recebido' && !row.isForecast;
function millis(value: unknown) {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') return Number(value.toMillis());
  return 0;
}
export function receiptState(transaction?: FinancialTransaction, installment?: Installment) {
  const latestTransaction = !!transaction && (!installment || millis(transaction.updatedAt) > millis(installment.updatedAt));
  const invoiceDetails = latestTransaction ? transaction.invoiceDetails ?? installment?.invoiceDetails : installment?.invoiceDetails ?? transaction?.invoiceDetails;
  const statuses = [transaction?.invoiceStatus, installment?.invoiceStatus];
  const invoiceStatus: InvoiceStatus = invoiceDetails || statuses.includes('Emitida') ? 'Emitida'
    : (latestTransaction ? transaction?.invoiceStatus ?? installment?.invoiceStatus : installment?.invoiceStatus ?? transaction?.invoiceStatus) || 'A emitir';
  const received = installment?.status === 'Recebida' || actual(transaction);
  const movementValues = actual(transaction) && (millis(transaction?.updatedAt) >= millis(installment?.updatedAt) || installment?.status !== 'Recebida');
  return { received, invoiceStatus, invoiceDetails,
    date: movementValues || installment?.status !== 'Recebida' ? transaction?.date || installment?.receivedDate || '' : installment.receivedDate || transaction?.date || '',
    amount: movementValues ? transaction!.amount : installment?.amount ?? transaction?.amount ?? 0,
    dueDate: movementValues ? transaction?.dueDate || installment?.dueDate || '' : installment?.dueDate || transaction?.dueDate || '',
    paymentMethod: transaction?.paymentMethod || '',
  };
}

export function synchronizeReceiptView<T extends { transactions: FinancialTransaction[]; installments: Installment[] }>(data: T): T {
  const transactions = new Map(data.transactions.map((row) => [row.id, row]));
  const byInstallment = new Map<string, FinancialTransaction[]>();
  for (const row of data.transactions) if (row.installmentId && row.entryKind === 'income' && !['Estorno', 'Estornado'].includes(row.status)) {
    byInstallment.set(row.installmentId, [...byInstallment.get(row.installmentId) || [], row]);
  }
  const installments = data.installments.map((parcel) => {
    const candidates = byInstallment.get(parcel.id) || [];
    const movement = transactions.get(parcel.transactionId) || (candidates.length === 1 ? candidates[0] : undefined);
    if (!movement || movement.ownerUid !== parcel.ownerUid || movement.projectId !== parcel.projectId || movement.entryKind !== 'income' ||
      ['Estorno', 'Estornado'].includes(movement.status) || movement.installmentId && movement.installmentId !== parcel.id) return parcel;
    const state = receiptState(movement, parcel);
    if (!state.received) return parcel;
    const invoice = { invoiceStatus: state.invoiceStatus, ...(state.invoiceDetails ? { invoiceDetails: state.invoiceDetails } : {}) };
    transactions.set(movement.id, { ...movement, ...invoice, amount: state.amount, date: state.date, dueDate: state.dueDate,
      installmentId: parcel.id, status: 'Recebido', isForecast: false });
    return { ...parcel, ...invoice, amount: state.amount, receivedDate: state.date, dueDate: state.dueDate, status: 'Recebida' as const, transactionId: movement.id };
  });
  return { ...data, transactions: data.transactions.map((row) => transactions.get(row.id)!), installments };
}
