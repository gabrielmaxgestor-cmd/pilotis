import type { ProjectStage } from '../types/pilotis';

export function quickStageDefaults(stages: Pick<ProjectStage, 'wbsCode' | 'phase' | 'startWeek' | 'durationWeeks'>[]) {
  const previous = [...stages].sort((a, b) => a.wbsCode.localeCompare(b.wbsCode, 'pt-BR', { numeric: true })).at(-1);
  const used = new Set(stages.map((row) => row.wbsCode));
  const match = previous?.wbsCode.match(/^(.*?)(\d+)$/);
  const prefix = match?.[1] || '';
  let number = match ? BigInt(match[2]) + 1n : 1n;
  while (used.has(prefix + number)) number++;
  let wbsCode = prefix + number;
  if (wbsCode.length > 24) {
    number = 1n; while (used.has(String(number))) number++;
    wbsCode = String(number);
  }
  return { wbsCode, phase: previous?.phase || 'Execução', startWeek: previous ? Math.ceil((previous.startWeek ?? 0) + (previous.durationWeeks ?? 0)) : 0 };
}

export function standardStageChecklist(stage: { name?: string; phase?: string; standardChecklist?: string[] }) {
  if (stage.standardChecklist !== undefined) return stage.standardChecklist;
  const type = ((stage.name || '') + ' ' + (stage.phase || '')).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/pintura|revestimento|acabamento/.test(type)) return ['Superfície preparada e limpa', 'Acabamento uniforme e sem falhas', 'Ambiente limpo e protegido'];
  if (/eletric|hidraulic|instalac/.test(type)) return ['Instalação conferida conforme o projeto', 'Testes de funcionamento realizados', 'Pontos e conexões revisados e seguros'];
  if (/fundacao|estrutura|concreto/.test(type)) return ['Medidas, nível e prumo conferidos', 'Materiais e execução conferidos com o projeto', 'Área liberada com segurança'];
  if (/entrega|vistoria|limpeza/.test(type)) return ['Serviços previstos conferidos', 'Ambiente limpo e resíduos removidos', 'Entrega vistoriada com o responsável'];
  return ['Serviço executado conforme o escopo', 'Qualidade e medidas conferidas', 'Área limpa e segura para a próxima etapa'];
}

export function validateStandardChecklist(items: string[]) {
  if (!items.length || items.length > 20 || items.some((item) => !item.trim() || item.length > 200) || new Set(items).size !== items.length) {
    throw new Error('Use de 1 a 20 critérios distintos no checklist padrão, com até 200 caracteres cada.');
  }
}
