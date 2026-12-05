import { addMonthsISO, formatMonthLabelBR, isValidISODate } from './formatters';
import type { Debt, FinancialTransaction } from '../types/pilotis';

export function monthlyClosing(transactions: FinancialTransaction[], month: string) {
  const actual = transactions.filter((row) => !row.isForecast &&
    (row.status === 'Recebido' || row.status === 'Pago' || (row.entryKind === 'loan' && row.status === 'Não é receita')));
  const signed = (row: FinancialTransaction) => Math.round(row.amount * 100) * (row.entryKind === 'expense' ? -1 : 1);
  const opening = actual.filter((row) => row.date.slice(0, 7) < month).reduce((sum, row) => sum + signed(row), 0);
  const rows = actual.filter((row) => row.date.startsWith(month + '-')).sort((a, b) => a.date.localeCompare(b.date));
  const total = (kind: FinancialTransaction['entryKind']) => rows.filter((row) => row.entryKind === kind)
    .reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100;
  return { rows, label: formatMonthLabelBR(month), opening: opening / 100, income: total('income'),
    expenses: total('expense'), loans: total('loan'), closing: (opening + rows.reduce((sum, row) => sum + signed(row), 0)) / 100 };
}

export function loanInstallments(principal: number, count: number, firstDue: string) {
  const cents = Math.round(principal * 100);
  if (!Number.isInteger(count) || count < 1 || count > 360 || !Number.isSafeInteger(cents) || cents < count || !isValidISODate(firstDue)) {
    throw new Error('Confira o primeiro vencimento, o valor e a quantidade de parcelas (1 a 360).');
  }
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1, dueDate: addMonthsISO(firstDue, index),
    amount: (Math.floor(cents / count) + (index < cents % count ? 1 : 0)) / 100,
  }));
}

export function outstandingDebts(debts: Debt[], transactions: FinancialTransaction[]): Debt[] {
  const repayments = new Map<string, FinancialTransaction[]>();
  for (const row of transactions) {
    if (!row.id.startsWith('repay-') || !row.debtId || row.entryKind !== 'expense') continue;
    const group = repayments.get(row.debtId) ?? [];
    group.push(row);
    repayments.set(row.debtId, group);
  }
  return debts.map((debt) => {
    const rows = repayments.get(debt.id);
    if (!rows?.length || debt.status === 'Quitada') return debt;
    const open = rows.filter((row) => row.isForecast && row.status === 'A vencer').sort((a, b) => a.date.localeCompare(b.date));
    return { ...debt, principalBalance: open.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100,
      remainingInstallments: open.length, nextDueDate: open[0]?.dueDate ?? '', status: open.length ? debt.status : 'Quitada' };
  });
}
