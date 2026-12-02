import { formatBRL, formatPercentBR, roundCents } from './formatters';
import { reportFunnel, reportMarginsByType, type ProjectHistory } from './historyReports';

type Format = 'money' | 'percent' | 'points' | 'count' | 'days';
export type ReportCell = string | number | null;
export type HistoryTable = {
  name: string;
  columns: { label: string; format?: Format }[];
  rows: ReportCell[][];
};

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

export function historyCell(value: ReportCell, format?: Format) {
  if (value === null) return 'Sem dados';
  if (typeof value === 'string') return value;
  if (format === 'money') return formatBRL(value);
  if (format === 'percent') return formatPercentBR(value, 2);
  if (format === 'points') return decimal.format(value) + ' p.p.';
  if (format === 'days') return decimal.format(value) + ' dias';
  return decimal.format(value);
}

export function projectMarginTable(history: ProjectHistory): HistoryTable {
  return { name: 'Margens por obra', columns: [
    { label: 'Obra' }, { label: 'Tipo' }, { label: 'Situação' },
    { label: 'Custo orçado', format: 'money' }, { label: 'Custo realizado', format: 'money' },
    { label: 'Margem orçada', format: 'percent' }, { label: 'Margem real', format: 'percent' },
    { label: 'Diferença de margem', format: 'points' },
  ], rows: history.map((row) => [
    row.name, row.type, row.status, row.budgetCost, row.actualCost, row.budgetMargin, row.actualMargin,
    row.budgetMargin !== null && row.actualMargin !== null ? roundCents(row.actualMargin - row.budgetMargin) : null,
  ]) };
}

export function typeMarginTable(history: ProjectHistory): HistoryTable {
  const byType = reportMarginsByType(history);
  return { name: 'Margens por tipo', columns: [
    { label: 'Tipo de obra' }, { label: 'Obras', format: 'count' },
    { label: 'Amostra orçada', format: 'count' }, { label: 'Amostra real', format: 'count' },
    { label: 'Média orçada', format: 'percent' }, { label: 'Média real', format: 'percent' },
    { label: 'Desvio padrão orçado', format: 'points' }, { label: 'Desvio padrão real', format: 'points' },
  ], rows: byType.map((row) => [row.type, row.count, row.budget.count, row.actual.count,
    row.budget.average, row.actual.average, row.budget.deviation, row.actual.deviation]) };
}

export function funnelHistoryTables(funnel: ReturnType<typeof reportFunnel>): HistoryTable[] {
  const { summary, losses, origins } = funnel;
  const indicators: HistoryTable = {
    name: 'Indicadores do funil', columns: [{ label: 'Indicador' }, { label: 'Valor' }, { label: 'Base de cálculo' }],
    rows: [
      ['Taxa de conversão', historyCell(summary.taxaConversaoPct, 'percent'), 'Ganhos entre ganhos e perdidos'],
      ['Ticket médio', historyCell(funnel.ticket, 'money'), 'Valor original dos orçamentos ganhos'],
      ['Tempo médio de fechamento', historyCell(funnel.averageDays, 'days'), funnel.durationsCount ? decimal.format(funnel.durationsCount) + ' ganho(s) com datas' : 'Sem datas de fechamento disponíveis'],
      ['Origem com maior resultado', funnel.bestOrigin, 'Resultado real acumulado das obras encerradas'],
    ],
  };
  return [
    indicators,
    { name: 'Motivos de perda', columns: [{ label: 'Motivo' }, { label: 'Orçamentos', format: 'count' }],
      rows: losses.map((row) => [row.reason, row.count]) },
    { name: 'Resultado por origem', columns: [{ label: 'Origem' }, { label: 'Obras encerradas', format: 'count' },
      { label: 'Receita real', format: 'money' }, { label: 'Resultado real', format: 'money' }],
      rows: origins.map((row) => [row.origin, row.count, row.revenue, row.profit]) },
  ];
}
