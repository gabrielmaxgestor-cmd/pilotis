import type { Quote } from '../types/pilotis';
import { addDaysISO, formatBRL, isValidISODate } from './formatters';

const costFields = ['laborCost', 'subcontractCost', 'equipmentCost', 'bdiCost', 'taxCost'] as const;
export function quoteCost(quote: Partial<Quote>) {
  return costFields.reduce((sum, key) => sum + (quote[key] ?? 0), 0);
}
export function quoteMargin(quote: Partial<Quote>) {
  const cost = quoteCost(quote);
  return quote.totalValue > 0 && cost > 0 ? 100 * (quote.totalValue - cost) / quote.totalValue : null;
}
export function missingQuoteConditions(quote: Partial<Quote>) {
  const missing: string[] = [];
  if (!quote.clientId?.trim()) missing.push('Cliente');
  if (!quote.title?.trim()) missing.push('Título da obra');
  if (costFields.some((key) => !Number.isFinite(quote[key] ?? 0) || (quote[key] ?? 0) < 0) || !(quoteCost(quote) > 0)) missing.push('Custos');
  const margin = quote.pricingMarginPct === undefined ? quoteMargin(quote) : quote.pricingMarginPct;
  if (margin == null || !Number.isFinite(margin) || margin < 0 || margin > 99.99) missing.push('Margem de precificação');
  if (!Number.isFinite(quote.totalValue) || !(quote.totalValue > 0)) missing.push('Valor total');
  if (quote.downPaymentPct == null || !Number.isFinite(quote.downPaymentPct) || quote.downPaymentPct < 0 || quote.downPaymentPct > 100) missing.push('Entrada (%)');
  if (!Number.isInteger(quote.installmentsCount) || !(quote.installmentsCount >= 1 && quote.installmentsCount <= 36)) missing.push('Quantidade de parcelas');
  return missing;
}
export function suggestedQuoteStart(quote: Partial<Quote>, today: string) {
  return isValidISODate(quote.promisedStartDate) ? quote.promisedStartDate! : addDaysISO(today, 30);
}

const fieldLabels: Partial<Record<keyof Quote, string>> = {
  clientId: 'Cliente', title: 'Título', type: 'Tipo de obra', city: 'Localidade', areaM2: 'Área (m²)',
  estimatedMonths: 'Prazo (meses)', validityDays: 'Validade (dias)', description: 'Escopo', origin: 'Origem',
  laborCost: 'Mão de obra', subcontractCost: 'Subempreitadas', equipmentCost: 'Equipamentos',
  bdiCost: 'BDI', taxCost: 'Impostos', pricingMarginPct: 'Margem (%)', totalValue: 'Valor total',
  downPaymentPct: 'Entrada (%)', installmentsCount: 'Parcelas', probabilityPct: 'Probabilidade (%)',
  status: 'Status', lossReason: 'Motivo da perda', promisedStartDate: 'Início prometido',
};
export function describeQuoteChanges(before: Partial<Quote>, after: Partial<Quote>, note = '') {
  const money = new Set<string>([...costFields, 'totalValue']);
  function value(key: string, data: Partial<Quote>) {
    const current = key === 'clientId' ? data.clientName : data[key as keyof Quote];
    if (current == null || current === '') return 'não informado';
    return money.has(key) && typeof current === 'number' ? formatBRL(current) : String(current);
  }
  const changes = Object.entries(fieldLabels).filter(([key]) =>
    (before[key as keyof Quote] ?? '') !== (after[key as keyof Quote] ?? ''))
    .map(([key, label]) => label + ' de “' + value(key, before) + '” para “' + value(key, after) + '”');
  if (note.trim()) changes.push('Nota do usuário — ' + note.trim());
  return changes.join('. ') || 'Versão registrada sem alteração dos campos.';
}
