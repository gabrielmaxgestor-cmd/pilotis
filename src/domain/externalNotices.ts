import { deduplicarReceitasEParcelas } from './financeiro';
import { diffDaysISO, isValidISODate } from './formatters';
import { calcularPrevisaoCaixa, getProjectSchedule, toDomainInstallments, toDomainTransactions } from './pilotisAdapters';
import type { PilotisDataState } from '../types/pilotis';

export const NOTICE_TYPES = {
  due: 'Vencimentos',
  overdue: 'Atrasos',
  certificates: 'Certidões',
  cash: 'Caixa projetado negativo',
} as const;
export type NoticeType = keyof typeof NOTICE_TYPES;
export type NoticePreferences = { email: boolean; push: boolean; time: string; leadDays: number; types: Record<NoticeType, boolean> };
export const DEFAULT_NOTICE_PREFERENCES: NoticePreferences = {
  email: false, push: false, time: '08:00', leadDays: 1, types: { due: true, overdue: true, certificates: true, cash: true },
};
export type ExternalNotice = { key: string; title: string; path: string; urgent: boolean };

export function validNoticePreferences(value: unknown): value is NoticePreferences {
  if (!value || typeof value !== 'object') return false;
  const row = value as NoticePreferences;
  return typeof row.email === 'boolean' && typeof row.push === 'boolean' && /^\d{2}:\d{2}$/.test(row.time || '') &&
    row.time.slice(0, 2) < '24' && row.time.slice(3) < '60' && Number.isInteger(row.leadDays) && row.leadDays >= 0 && row.leadDays <= 30 &&
    typeof row.types === 'object' && row.types !== null && Object.keys(NOTICE_TYPES).every((type) => typeof row.types[type] === 'boolean');
}

const localClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export function noticeClock(now: Date) {
  const parts = Object.fromEntries(localClock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: parts.year + '-' + parts.month + '-' + parts.day, time: parts.hour + ':' + parts.minute, hour: parts.hour };
}

function destination(path: string, module: string, tab: string, id?: string, project?: string) {
  const query = new URLSearchParams({ [module + '.aba']: tab });
  if (id) query.set('registro', id);
  if (project) query.set('planning.obra', project);
  return path + '?' + query;
}

export function externalNotices(data: PilotisDataState, preferences: NoticePreferences, today: string): ExternalNotice[] {
  const result: ExternalNotice[] = [];
  function deadline(key: string, date: string, label: string, path: string, certificate = false) {
    const days = diffDaysISO(date, today);
    if (days === null || days > preferences.leadDays ||
      !preferences.types[certificate ? 'certificates' : days < 0 ? 'overdue' : 'due']) return;
    const title = label + (days < 0 ? ' em atraso' : days === 0 ? ' vence hoje' : days === 1 ? ' vence amanhã' : ' com vencimento próximo');
    result.push({ key: key + ':' + date, title, path, urgent: days <= 1 });
  }
  if (preferences.types.due || preferences.types.overdue) {
    const { lancamentosUnicos, parcelasAbertas } = deduplicarReceitasEParcelas(
      toDomainTransactions(data.transactions), toDomainInstallments(data.installments),
    );
    for (const row of parcelasAbertas) deadline('parcel:' + row.id, row.vencimento, 'Parcela a receber',
      destination('/financeiro', 'financial', 'A receber', row.id));
    const debtIds = new Set(data.debts.filter((row) => row.status !== 'Quitada' && isValidISODate(row.nextDueDate)).map((row) => row.id));
    for (const row of lancamentosUnicos) {
      if (row.tipo === 'emprestimo' || ['Pago', 'Recebido'].includes(row.status) || (row.dividaId && debtIds.has(row.dividaId))) continue;
      const payable = row.tipo === 'despesa';
      deadline('movement:' + row.id, row.vencimento || row.data, payable ? 'Conta a pagar' : 'Recebimento avulso',
        destination('/financeiro', 'financial', payable ? 'A pagar' : 'A receber', row.id));
    }
    for (const row of data.debts) {
      if (row.status !== 'Quitada') deadline('debt:' + row.id, row.nextDueDate, 'Dívida',
        destination('/financeiro', 'financial', 'Dívidas e crédito', row.id));
    }
  }
  for (const row of data.complianceItems) {
    if (row.kind === 'Obrigação' && row.status !== 'Em dia') deadline('obligation:' + row.id, row.dueDate, 'Obrigação fiscal',
      destination('/conformidade', 'compliance', 'Obrigações', row.id));
    if (row.kind === 'Certidão') deadline('certificate:' + row.id, row.dueDate, 'Certidão',
      destination('/conformidade', 'compliance', 'Certidões', row.id), true);
  }
  if (preferences.types.overdue) {
    for (const project of data.projects) {
      if (project.archive || project.status === 'Concluída') continue;
      const stages = data.stages.filter((row) => row.projectId === project.id);
      const schedule = getProjectSchedule(project, stages, today, data.customerMaterials);
      if (schedule.todayWeek === null || schedule.criticalPath.cicloDetectado) continue;
      for (const stage of stages) {
        const end = schedule.details.get(stage.id)?.terminoMaisCedo;
        if (stage.status === 'Concluída' || end === undefined || end >= schedule.todayWeek) continue;
        result.push({ key: 'stage:' + stage.id, title: 'Etapa de obra em atraso',
          path: destination('/obras', 'planning', 'Cronograma', stage.id, project.id), urgent: true });
      }
    }
  }
  if (preferences.types.cash) {
    for (const month of calcularPrevisaoCaixa(data, 5, today).meses) {
      if (month.negativo) result.push({ key: 'cash:' + month.mesKey, title: 'Caixa projetado negativo',
        path: destination('/financeiro', 'financial', 'Fluxo de caixa'), urgent: true });
    }
  }
  return result;
}
