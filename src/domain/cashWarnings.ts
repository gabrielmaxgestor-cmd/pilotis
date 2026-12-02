import type { CompanySettings } from '../types/pilotis';
import type { PrevisaoCaixaResult } from './caixa';
import { formatBRL } from './formatters';

export const MAX_CASH_WARNING_MONTHS = 12;
export const MAX_CASH_MINIMUM = 1_000_000_000_000;
const DEFAULT_CASH_WARNING_MONTHS = 5;

export function validCashMinimum(value: number) {
  return Number.isFinite(value) && value >= 0 && value <= MAX_CASH_MINIMUM;
}

export function validCashWarningMonths(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_CASH_WARNING_MONTHS;
}

export function cashWarningPolicy(settings: Pick<CompanySettings, 'cashMinimum' | 'cashWarningMonths'> | null | undefined) {
  return {
    minimum: settings?.cashMinimum !== undefined && validCashMinimum(settings.cashMinimum) ? settings.cashMinimum : 0,
    monthsAhead: settings?.cashWarningMonths !== undefined && validCashWarningMonths(settings.cashWarningMonths)
      ? settings.cashWarningMonths : DEFAULT_CASH_WARNING_MONTHS,
  };
}

export type CashWarningPolicy = ReturnType<typeof cashWarningPolicy>;

export function projectedCashWarnings(forecast: PrevisaoCaixaResult, policy?: CashWarningPolicy) {
  if (!forecast.possuiDados) return [];
  const months = policy ? forecast.meses.slice(0, policy.monthsAhead + 1) : forecast.meses;
  return months.filter((month) => month.saldoProjetado < (policy?.minimum ?? 0)).map((month) => ({
    month: month.mesKey,
    label: month.rotulo,
    id: (month.negativo ? 'caixa-negativo-' : 'caixa-abaixo-minimo-') + month.mesKey,
    message: policy && policy.minimum > 0
      ? `Caixa projetado abaixo do mínimo em ${month.rotulo} · ${formatBRL(month.saldoProjetado)} (mínimo ${formatBRL(policy.minimum)})`
      : 'Caixa projetado negativo em ' + month.rotulo,
  }));
}
