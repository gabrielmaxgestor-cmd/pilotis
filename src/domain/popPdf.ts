import { Report } from './reportLayout';
import { formatDateBR } from './formatters';
import type { CompanySettings, Pop } from '../types/pilotis';

export function createPopPdf(pop: Pop, settings: CompanySettings | null, date: string): Uint8Array {
  const r=new Report('Procedimento operacional padrão',pop.version+' · '+(pop.publishedOn?'Publicação '+formatDateBR(pop.publishedOn):'Exportação '+formatDateBR(date)));
  r.page(pop.title,[settings?.companyName,settings?.cnpj,settings?.city,settings?.email].filter(Boolean).join(' · '));
  r.metrics([['Serviço',pop.serviceType],['Etapa',pop.linkedStagePhase||'A definir'],['Aprovação',pop.approvedBy||'Pendente']]);
  r.heading('01   Preparação e materiais necessários');
  r.p(pop.title+' · '+pop.objective);
  r.table(['Recurso','Especificação'],[['Materiais e EPIs',pop.materialsAndEpi],['Ferramentas',pop.tools||'Não informado'],['Proteção',pop.protectiveEquipment||'Não informado']],[25,75]);
  r.heading('02   Passo a passo da tarefa');
  r.table(['Etapa','Execução','Conferência'],(pop.steps||[]).map((s,i)=>[String(i+1),s,'[  ] Executado']),[12,68,20]);
  r.page('Qualidade e ações corretivas',pop.title);
  r.heading('03   Critérios de aceite e tratamento de desvios');
  r.table(['Critério de qualidade','Verificação','Correção / responsável'],(pop.acceptanceCriteria||[]).map(s=>[s,'[  ] Aceito    [  ] Rever','__________________']),[41,27,32]);
  r.note('Em caso de desvio','Registrar a ocorrência e a etapa afetada. Encaminhar ao responsável para definir a correção, repetir a verificação e documentar a liberação.');
  r.heading('04   Registro de inspeção');
  for(const s of ['Obra ________________________    Local / lote ____________________    Data _____________','Materiais e medições __________________________________________________________','Ocorrência e ação corretiva ____________________________________________________','Decisão    [  ] Liberado    [  ] Em análise    [  ] Recusado       Responsável __________________'])r.p(s);
  if(pop.usedInOnboarding)r.p('Procedimento utilizado na integração da equipe.');
  if(pop.attachments?.length)r.table(['Anexo','Arquivo'],pop.attachments.map(a=>[a.contentType.startsWith('image/')?'Foto':'Vídeo',a.name]),[20,80]);
  return r.bytes();
}
