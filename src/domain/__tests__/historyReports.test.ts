import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportFunnel, reportMarginsByType, reportProjectHistory, suggestQuotePricing } from '../historyReports';
import { calcularDreAtualObra, calcularResumoFunilOrcamentos } from '../pilotisAdapters';
import { projectMarginTable } from '../historyReportTables';
import { createHistoryReportPdf } from '../../utils/historyReportFiles';
import type { Client, FinancialTransaction, PilotisDataState, Project, Quote } from '../../types/pilotis';

const projects = ['p1', 'p2', 'p3'].map((id, index) => ({
  id, quoteId: 'q' + (index + 1), name: 'Obra ' + (index + 1), clientId: 'client', type: 'Reforma',
  contractValue: 1000, budgetedLabor: 500, budgetedTax: 50, budgetedBdi: 50, status: 'Concluída',
  createdAt: '2026-11-21T12:00:00Z',
}) as Project);
const wonQuotes = projects.map((project, index) => ({
  id: project.quoteId, projectId: project.id, type: 'Reforma', status: 'Ganho', areaM2: 10, totalValue: 1000,
  createdAt: '2026-11-01T12:00:00Z', closedOn: index < 2 ? '2026-11-11' : '', origin: index < 2 ? 'Indicação' : '',
}) as Quote);
const quotes = [...wonQuotes, { id: 'q4', status: 'Perdido', lossReason: 'Prazo' } as Quote, { id: 'q5', status: 'Perdido',
  lossReason: ' prazo ' } as Quote, { id: 'q6', status: 'Descartado' } as Quote];
const clients = [{ id: 'client', origin: 'Instagram' }] as Client[];
const payments = projects.flatMap((row, i) => {
  const base = { projectId: row.id, isForecast: false };
  return [
    { ...base, id: row.id + 'w', entryKind: 'income', status: 'Recebido', amount: 1000, category: 'Receita de obra' },
    { ...base, id: row.id + 'c', entryKind: 'expense', status: 'Pago', amount: 500 + i * 100, category: 'Mão de obra' },
    { ...base, id: row.id + 'b', entryKind: 'expense', status: 'Pago', amount: 100 + i * 20, category: 'BDI' },
    { ...base, id: row.id + 't', entryKind: 'expense', status: 'Pago', amount: 50, category: 'Tributos' },
  ] as FinancialTransaction[];
});
const data: Pick<PilotisDataState, 'projects' | 'quotes' | 'clients' | 'transactions' | 'stages'> = {
  projects, quotes, clients, transactions: payments, stages: [],
};

test('relatório reaproveita DRE atual, calcula dispersão e ignora obras arquivadas', () => {
  const snapshot = calcularDreAtualObra(projects[0], data);
  const projectClosures = [{ projectId: 'p1', dre: snapshot }] as PilotisDataState['projectClosures'];
  const transactions = payments.map((row) => row.id === 'p1c' ? { ...row, amount: 900 } : row);
  const base = { ...data, projectClosures, transactions,
    projects: [...projects, { ...projects[0], id: 'archived', archive: { at: null, by: 'Sócio' as const } }] };
  const history = reportProjectHistory(base);
  assert.equal(history.length, 3);
  assert.equal(history[0].actualMargin, snapshot.margemRealizadaPct);
  assert.deepEqual(reportMarginsByType(history)[0].actual, { count: 3, average: 23, deviation: 12 });
  assert.equal(reportMarginsByType(history)[0].budget.average, 40);
  const corrected = { ...base, transactions: [{ ...transactions[0], status: 'Estornado' as const }, ...transactions.slice(1)] };
  assert.equal(reportProjectHistory(corrected)[0].actualMargin, null);
  assert.equal(projectMarginTable(history).rows[0][6], snapshot.margemRealizadaPct);
  const pdf = createHistoryReportPdf('Margens', 'Pilotis', '28/11/2026', 'DRE', [projectMarginTable(history)]);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 8)), '%PDF-1.4');
});

test('precificação exige três obras encerradas do mesmo tipo e calcula referências pelos custos reais', () => {
  const history = reportProjectHistory(data);
  assert.deepEqual(suggestQuotePricing(history.slice(0, 2), 'Reforma', 10, 20), { count: 2, targetWarning: true, reference: null });
  const suggestion = suggestQuotePricing(history, 'Reforma', 18, 20);
  assert.equal(suggestion.reference?.totalPerArea, 77);
  assert.equal(suggestion.reference?.historicalMargin, 23);
  assert.equal(suggestion.reference?.bdiPct, 20);
  assert.equal(suggestion.reference?.categories.find((row) => row.key === 'maoDeObra')?.perArea, 60);
  assert.equal(suggestion.reference?.belowHistory, true);
  assert.equal(suggestion.targetWarning, true);
  assert.equal(suggestQuotePricing(history, 'Casa residencial', 90).reference, null);
});

test('funil mantém a taxa de origem e usa datas e resultados reais para tempo e origem lucrativa', () => {
  const funnel = reportFunnel(quotes, projects, reportProjectHistory(data));
  assert.equal(funnel.summary.taxaConversaoPct, calcularResumoFunilOrcamentos(quotes).taxaConversaoPct);
  assert.equal(funnel.ticket, 1000);
  assert.equal(funnel.averageDays, 13.33);
  assert.equal(funnel.durationsCount, 3);
  assert.deepEqual(funnel.losses, [{ reason: 'Prazo', count: 2 }]);
  assert.equal(funnel.bestOrigin, 'Indicação');
  assert.equal(funnel.origins[0].profit, 580);
  assert.equal(reportFunnel([], [], []).ticket, null);
});
