export const GETTING_STARTED_STEPS = [
  { id: 'company', title: 'Dados da empresa', why: 'Identifica sua empresa nos contratos, relatórios e documentos.' },
  { id: 'access', title: 'E-mail e senha', why: 'Confirme a conta de acesso e defina uma senha que sua empresa controla.' },
  { id: 'charges', title: 'Encargos', why: 'Permite calcular o custo completo da equipe e enviar a folha ao Financeiro.' },
  { id: 'goals', title: 'Margem e caixa mínimo', why: 'Define a referência de rentabilidade e os alertas de falta de caixa.' },
  { id: 'import', title: 'Importar planilha', why: 'Traz seus movimentos atuais para os indicadores do Dashboard.' },
  { id: 'team', title: 'Cadastrar equipe', why: 'Inclui as pessoas e os custos reais que serão usados na gestão das obras.' },
] as const;
export type GettingStartedStep = typeof GETTING_STARTED_STEPS[number]['id'];
export interface GettingStartedProgress {
  completed: GettingStartedStep[];
  skipped: GettingStartedStep[];
  current: GettingStartedStep;
  finished: boolean;
}
const ids = GETTING_STARTED_STEPS.map((step) => step.id);
export const emptyGettingStarted = (): GettingStartedProgress => ({ completed: [], skipped: [], current: 'company', finished: false });
export function validGettingStarted(value: GettingStartedProgress) {
  return !!value && ids.includes(value.current) && typeof value.finished === 'boolean'
    && Array.isArray(value.completed) && Array.isArray(value.skipped)
    && value.completed.length <= 6 && value.skipped.length <= 6
    && new Set([...value.completed, ...value.skipped]).size === value.completed.length + value.skipped.length
    && [...value.completed, ...value.skipped].every((id) => ids.includes(id));
}
export function advanceGettingStarted(progress: GettingStartedProgress, step: GettingStartedStep, status: 'completed' | 'skipped'): GettingStartedProgress {
  const next = { ...progress, completed: progress.completed.filter((id) => id !== step), skipped: progress.skipped.filter((id) => id !== step) };
  next[status].push(step);
  const index = ids.indexOf(step);
  next.current = ids.slice(index + 1).find((id) => !next.completed.includes(id) && !next.skipped.includes(id)) || step;
  return next;
}
