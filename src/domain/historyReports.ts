import { diffDaysISO, isValidISODate, roundCents } from './formatters';
import { normalizeSearch, recordDay } from './listQuery';
import { avaliarMargemContraMeta } from './orcamentos';
import { calcularDreAtualObra, calcularResumoFunilOrcamentos, getContractCostBudget } from './pilotisAdapters';
import type { PilotisDataState, Project, ProjectType, Quote } from '../types/pilotis';

export const HISTORY_COLLECTIONS = ['clients', 'quotes', 'projects', 'projectClosures', 'transactions', 'stages', 'settings'] as const;
export const MIN_PRICING_SAMPLE = 3;
const categories = [
  ['maoDeObra', 'Mão de obra'], ['empreita', 'Subempreitadas'], ['equipamentos', 'Equipamentos e EPI'],
  ['impostos', 'Tributos'], ['bdi', 'Custos indiretos e demais despesas do DRE'],
] as const;

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function marginStats(values: (number | null)[]) {
  const sample = values.filter((value): value is number => value !== null);
  const average = mean(sample);
  const variance = average === null || sample.length < 2 ? null
    : sample.reduce((sum, value) => sum + (value - average) ** 2, 0) / (sample.length - 1);
  return { count: sample.length, average: average === null ? null : roundCents(average),
    deviation: variance === null ? null : roundCents(Math.sqrt(variance)) };
}

type HistoryData = Pick<PilotisDataState, 'projects' | 'projectClosures' | 'transactions' | 'stages' | 'quotes' | 'clients'>;

export function reportProjectHistory(data: HistoryData) {
  const quotes = new Map(data.quotes.map((quote) => [quote.id, quote]));
  const clients = new Map(data.clients.map((client) => [client.id, client]));
  return data.projects.filter((project) => !project.archive).map((project) => {
    const quote = quotes.get(project.quoteId);
    const linked = quote && (!quote.projectId || quote.projectId === project.id) ? quote : undefined;
    const dre = calcularDreAtualObra(project, data);
    const hasBudget = getContractCostBudget(project) !== null || dre.custosTotais.orcado > 0;
    const area = linked?.areaM2;
    return {
      id: project.id, name: project.name, type: project.type, status: project.status, dre,
      origin: linked?.origin?.trim() || clients.get(project.clientId)?.origin?.trim() || '',
      area: typeof area === 'number' && Number.isFinite(area) && area > 0 ? area : null,
      budgetCost: hasBudget ? dre.custosTotais.orcado : null,
      actualCost: dre.possuiRealizado ? dre.custosTotais.realizado : null,
      budgetMargin: hasBudget ? dre.margemOrcadaPct : null,
      actualMargin: dre.receita.realizado > 0 ? dre.margemRealizadaPct : null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export type ProjectHistory = ReturnType<typeof reportProjectHistory>;

export function reportMarginsByType(rows: ProjectHistory) {
  const byType = new Map<ProjectType, ProjectHistory>();
  for (const row of rows) {
    const group = byType.get(row.type) ?? [];
    group.push(row);
    byType.set(row.type, group);
  }
  return [...byType].map(([type, group]) => ({
    type, count: group.length, budget: marginStats(group.map((row) => row.budgetMargin)),
    actual: marginStats(group.map((row) => row.actualMargin)),
  })).sort((a, b) => a.type.localeCompare(b.type, 'pt-BR'));
}

export function suggestQuotePricing(rows: ProjectHistory, type: ProjectType, margin: number | null, target?: number) {
  const closed = rows.filter((row) => row.type === type && row.status === 'Concluída' &&
    row.area !== null && row.actualMargin !== null && (row.actualCost ?? 0) > 0);
  const targetWarning = margin !== null && avaliarMargemContraMeta(margin, target).status === 'abaixo';
  const base = { count: closed.length, targetWarning };
  if (closed.length < MIN_PRICING_SAMPLE) return { ...base, reference: null };

  const costPerArea = (values: (row: ProjectHistory[number]) => number) =>
    roundCents(mean(closed.map((row) => values(row) / row.area!))!);
  const markupSamples = closed.flatMap(({ dre }) => {
    const direct = dre.maoDeObra.realizado + dre.empreita.realizado + dre.equipamentos.realizado;
    return direct > 0 ? [dre.bdi.realizado / direct * 100] : [];
  });
  const historicalMargin = roundCents(mean(closed.map((row) => row.actualMargin!))!);
  return {
    ...base,
    reference: {
      historicalMargin,
      belowHistory: margin !== null && margin < historicalMargin,
      bdiPct: markupSamples.length >= MIN_PRICING_SAMPLE ? roundCents(mean(markupSamples)!) : null,
      totalPerArea: costPerArea((row) => row.dre.custosTotais.realizado),
      categories: categories.map(([key, label]) => ({ key, label, perArea: costPerArea((row) => row.dre[key].realizado),
        averageCost: roundCents(mean(closed.map((row) => row.dre[key].realizado))!) })),
    },
  };
}

function wonDuration(quote: Quote, linked?: Project) {
  const start = recordDay(quote.createdAt);
  const end = isValidISODate(quote.closedOn) ? quote.closedOn : recordDay(linked?.createdAt);
  const days = diffDaysISO(end, start);
  return days !== null && days >= 0 ? days : null;
}

export function reportFunnel(quotes: Quote[], projects: Project[], history: ProjectHistory) {
  const active = quotes.filter((quote) => !quote.archive);
  const summary = calcularResumoFunilOrcamentos(active);
  const won = active.filter((quote) => quote.status === 'Ganho');
  const linked = new Map(projects.filter((project) => project.quoteId).map((project) => [project.quoteId, project]));
  const ticket = mean(won.filter((quote) => Number.isFinite(quote.totalValue) && quote.totalValue > 0).map((quote) => quote.totalValue));
  const days = won.map((quote) => wonDuration(quote, linked.get(quote.id))).filter((value): value is number => value !== null);
  const averageDays = mean(days);

  const loss = new Map<string, { reason: string; count: number }>();
  for (const quote of active) {
    if (quote.status !== 'Perdido') continue;
    const reason = quote.lossReason?.trim() || 'Sem motivo registrado';
    const key = normalizeSearch(reason);
    const current = loss.get(key) ?? { reason, count: 0 };
    current.count++;
    loss.set(key, current);
  }
  const origins = new Map<string, { origin: string; count: number; revenue: number; profit: number }>();
  for (const row of history) {
    if (row.status !== 'Concluída' || !row.dre.possuiRealizado) continue;
    const origin = row.origin || 'Sem origem registrada';
    const key = normalizeSearch(row.origin);
    const current = origins.get(key) ?? { origin, count: 0, revenue: 0, profit: 0 };
    current.count++;
    current.revenue = roundCents(current.revenue + row.dre.receita.realizado);
    current.profit = roundCents(current.profit + row.dre.resultado.realizado);
    origins.set(key, current);
  }
  const orderedOrigins = [...origins.values()].sort((a, b) => b.profit - a.profit || a.origin.localeCompare(b.origin, 'pt-BR'));
  return { summary, ticket: ticket === null ? null : roundCents(ticket),
    averageDays: averageDays === null ? null : roundCents(averageDays), durationsCount: days.length,
    losses: [...loss.values()].sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, 'pt-BR')),
    origins: orderedOrigins, bestOrigin: orderedOrigins.find((row) => row.origin !== 'Sem origem registrada')?.origin ?? null,
  };
}
