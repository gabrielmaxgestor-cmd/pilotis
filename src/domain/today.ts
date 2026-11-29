import type { PilotisDataState } from '../types/pilotis';
import { buildAgendaEvents, type AgendaEvent, type AgendaTarget, type AgendaType } from './agenda';
import { cashWarningPolicy, projectedCashWarnings } from './cashWarnings';
import { weeksToCalendarDays } from './customerMaterials';
import { addDaysISO, diffDaysISO, isValidISODate, monthKey } from './formatters';
import { calcularPrevisaoCaixa, getProjectSchedule, planningTodayISO } from './pilotisAdapters';
import { resolveTeamWeek, weekStartingOn } from './teamPlanning';

export const TODAY_DUE_DAYS = 7;
const dueTypes = new Set<AgendaType>(['bill', 'guide', 'certificate', 'training', 'installment']);
const resolvedStatuses = new Set(['Pago', 'Recebida', 'Recebido', 'Estorno', 'Estornado', 'Quitada']);

export type TodayItem = {
  id: string;
  title: string;
  category: string;
  context?: string;
  date?: string;
  status: string;
  urgency: 0 | 1 | 2 | 3 | 4;
  action: string;
  target: AgendaTarget;
};

function duePriority(date: string, today: string, overdue: string, soon: string) {
  const days = diffDaysISO(date, today);
  if (days === null) return { status: 'Sem prazo', urgency: 2 } as const;
  if (days < 0) return { status: overdue, urgency: 0 } as const;
  if (days === 0) return { status: 'Vence hoje', urgency: 1 } as const;
  return { status: soon, urgency: 3 } as const;
}

function dueItem(event: AgendaEvent, today: string): TodayItem | null {
  if (event.type === 'bill' && event.target.tab === 'A receber') return null;
  if (resolvedStatuses.has(event.status ?? '') || (event.type === 'guide' && event.status === 'Em dia')) return null;

  const labels = {
    bill: event.target.tab === 'Dívidas e crédito' ? ['Dívida', 'Ver dívida'] : ['Conta a pagar', 'Abrir pagamento'],
    guide: ['Guia ou obrigação', 'Abrir obrigação'],
    certificate: ['Certidão', 'Abrir certidão'],
    training: ['Segurança e capacitação', 'Atualizar capacitação'],
    installment: ['Parcela a receber', 'Abrir recebimento'],
  }[event.type];
  if (!labels) return null;
  const employeeId = event.target.params['team.colaborador'];
  const target: AgendaTarget = event.type === 'training' && employeeId
    ? { module: 'team', tab: 'Segurança e capacitação', params: { 'team.colaborador': '', registro: employeeId } }
    : event.target;

  return {
    id: event.id, title: event.title, category: labels[0], action: labels[1], context: event.projectName || undefined,
    date: event.start, target,
    ...duePriority(event.start, today, event.type === 'certificate' ? 'Vencida' : event.type === 'training' ? 'Vencido' : 'Em atraso', 'A vencer'),
  };
}

export function buildTodayList(data: PilotisDataState, today = planningTodayISO()): TodayItem[] {
  const cutoff = addDaysISO(today, TODAY_DUE_DAYS);
  const items = buildAgendaEvents(data, today, dueTypes).flatMap((event) => {
    if (event.start > cutoff) return [];
    const item = dueItem(event, today);
    return item ? [item] : [];
  });
  const stagesById = new Map(data.stages.map((stage) => [stage.id, stage]));
  const stagesByProject = new Map<string, PilotisDataState['stages']>();
  for (const stage of data.stages) {
    if (!stagesByProject.has(stage.projectId)) stagesByProject.set(stage.projectId, []);
    stagesByProject.get(stage.projectId)!.push(stage);
  }
  for (const project of data.projects) {
    const stages = stagesByProject.get(project.id);
    if (project.archive || project.status === 'Concluída' || !stages?.length) continue;
    const schedule = getProjectSchedule(project, stages, today, data.customerMaterials);
    for (const stage of stages) {
      if (stage.status === 'Concluída') continue;
      const end = schedule.details.get(stage.id)?.terminoMaisCedo;
      const date = !schedule.criticalPath.cicloDetectado && isValidISODate(project.startDate) && end !== undefined
        ? addDaysISO(project.startDate, weeksToCalendarDays(end)) : undefined;
      const material = schedule.materials.blockedStages.has(stage.id);
      const late = Boolean(material || stage.delayJustification?.trim() || date && date < today);
      if (!late && stage.status !== 'Aguardando material') continue;
      items.push({
        id: 'stage-' + stage.id, title: stage.name, category: 'Etapa', context: project.name, date,
        status: material ? 'Material em atraso' : late ? 'Em atraso' : 'Aguardando material', urgency: late ? 0 : 2,
        target: { module: 'planning', tab: 'Cronograma', params: { 'planning.obra': project.id, registro: stage.id } },
        action: 'Abrir etapa',
      });
    }
  }

  const week = weekStartingOn(today);
  for (const employee of data.employees) {
    if (employee.archive || employee.startDate && employee.startDate > today ||
        employee.paymentFrequency === 'oneOff' && employee.paymentMonth !== monthKey(today)) continue;
    const { allocation, project, conflict } = resolveTeamWeek(employee, week, data, today);
    const onVacation = allocation?.status === 'Férias' || employee.employmentType === 'CLT' &&
      employee.vacationStart && employee.vacationEnd && employee.vacationStart <= today && today <= employee.vacationEnd;
    const stage = allocation?.stageId && stagesById.get(allocation.stageId);
    if (onVacation || !conflict && stage && project?.id === stage.projectId && stage.status !== 'Concluída') continue;
    items.push({
      id: 'unassigned-' + employee.id, title: employee.name, category: 'Equipe', context: project?.name,
      status: conflict ? 'Alocação em conflito' : 'Sem etapa', urgency: conflict ? 2 : 4,
      target: { module: 'team', tab: 'Alocação', params: { 'team.colaborador': '', registro: employee.id } },
      action: 'Alocar etapa',
    });
  }

  const projects = new Map(data.projects.filter((project) => !project.archive).map((project) => [project.id, project]));
  for (const call of data.warrantyCalls) {
    const project = projects.get(call.projectId);
    if (!project || call.status === 'Resolvido') continue;
    const date = isValidISODate(call.deadlineDate) ? call.deadlineDate : undefined;
    items.push({
      id: 'call-' + call.id, title: call.description, category: 'Chamado de garantia', context: project.name, date,
      ...duePriority(date ?? '', today, 'Prazo em atraso', call.status),
      target: { module: 'planning', tab: 'Pós-obra', params: { 'planning.obra': project.id, registro: call.id } },
      action: 'Abrir chamado',
    });
  }

  const policy = cashWarningPolicy(data.settings);
  const forecast = calcularPrevisaoCaixa(data, policy.monthsAhead + 1, today);
  for (const warning of projectedCashWarnings(forecast, policy)) {
    const currentMonth = warning.month === monthKey(today);
    items.push({
      id: warning.id, title: warning.message, category: 'Caixa projetado', status: currentMonth ? 'Neste mês' : warning.label,
      urgency: currentMonth ? 1 : 3, date: currentMonth ? undefined : warning.month + '-01',
      target: { module: 'financial', tab: 'Fluxo de caixa', params: { 'financial.caixaMes': warning.month } },
      action: 'Ver fluxo de caixa',
    });
  }

  return items.sort((a, b) => a.urgency - b.urgency || (a.date ?? '9999').localeCompare(b.date ?? '9999') ||
    a.title.localeCompare(b.title, 'pt-BR') || a.id.localeCompare(b.id));
}
