import { Report, palette } from '../domain/reportLayout.ts';
import { formatPercentBR, roundCents } from '../domain/formatters.ts';
import { formatDateBR } from '../domain/formatters.ts';
import { reportText, type WorkReport } from '../domain/workReport.ts';

export const REPORT_SOURCE_PHOTO_BYTES = 393_216;

export function prepareReportJpeg(source: Buffer) {
  if (source.length < 10 || source[0] !== 0xff || source[1] !== 0xd8 ||
    source.at(-2) !== 0xff || source.at(-1) !== 0xd9) throw new Error('Imagem JPEG indisponível ou incompatível.');
  const parts = [source.subarray(0, 2)];
  let width = 0;
  let height = 0;
  let channels = 0;
  for (let offset = 2; offset + 4 <= source.length;) {
    if (source[offset] !== 0xff) break;
    const marker = source[offset + 1];
    const size = source.readUInt16BE(offset + 2);
    const end = offset + 2 + size;
    if (size < 2 || end > source.length) break;
    if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8 && source[offset + 4] === 8) {
      height = source.readUInt16BE(offset + 5);
      width = source.readUInt16BE(offset + 7);
      channels = source[offset + 9];
    }
    if (marker === 0xda && width > 0 && width <= 2400 && height > 0 && height <= 2400 && (channels === 1 || channels === 3)) {
      parts.push(source.subarray(offset));
      return { bytes: Buffer.concat(parts), width, height, channels };
    }
    // The diary stores rasterized JPEGs. Strip optional metadata such as EXIF/comment segments.
    if (!(marker >= 0xe1 && marker <= 0xef) && marker !== 0xfe) parts.push(source.subarray(offset, end));
    offset = end;
  }
  throw new Error('Imagem JPEG indisponível ou incompatível.');
}

type Jpeg = ReturnType<typeof prepareReportJpeg>;
export type WorkReportPhoto = { image: Jpeg; caption: string; date: string };

export function createWorkReportPdf(w:WorkReport,photos:WorkReportPhoto[]){
  const month=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(w.cutoff+'T12:00Z'));
  const r=new Report('Andamento mensal · '+month,w.company+' · '+w.period);
  const delta=!w.measured||w.progress===null||w.before===null?null:roundCents(w.progress-w.before);
  const points=(n:number|null)=>n===null?'Sem medição':n.toLocaleString('pt-BR')+' p.p.';
  r.page(month[0].toUpperCase()+month.slice(1)+'   /   Andamento da obra',w.title+'   /   Até '+formatDateBR(w.cutoff));
  r.metrics([['Anterior',formatPercentBR(w.before)],['Variação no mês',points(delta)],['Executado',formatPercentBR(w.progress)]]);
  r.heading('01    O que a equipe entregou neste mês');
  r.table(['Data','Etapas concluídas no mês'],w.completed.map(a=>[formatDateBR(a.date),a.name]),[23,77]);
  if(w.diary.length)r.p(w.diary.length+' registro(s) selecionado(s) para o diário. '+w.diary[0][1].slice(0,210));
  if(!w.measured)r.p('Sem nova medição no mês. O percentual executado reflete o último registro disponível.');
  r.heading('02    Avanço acumulado até '+formatDateBR(w.cutoff));
  r.bar('Planejado',(w.planned??0)/100,formatPercentBR(w.planned),palette.mint);
  r.bar('Executado',(w.progress??0)/100,formatPercentBR(w.progress));
  r.note('Diferença para o plano · '+points(!w.measured||w.progress===null||w.planned===null?null:w.progress-w.planned),
    'Última medição disponível · '+w.progressDate+'. Referência anterior · '+(w.priorDate?formatDateBR(w.priorDate):w.before===0?'início da obra':'sem medição')+'. Planejado conforme a linha de base disponível.');
  r.p((w.closed?'Entrega registrada':'Entrega prevista na posição atual')+' · '+formatDateBR(w.forecast),true);
  r.page('Histórico e medição de '+month,w.title);
  r.heading('03    Conclusões anteriores ao mês');
  r.table(['Data','Etapa concluída'],w.priorStages.map(([d,n])=>[formatDateBR(d),n]),[23,77]);
  if(w.undatedCompletions)r.p(w.undatedCompletions+' etapa(s) sem data de conclusão.');
  r.heading('Etapas do planejamento · linha de base disponível');
  r.table(['Etapa','Início','Término','Posição no período'],w.stages,[34,17,17,32]);
  r.heading('04    Diário de campo · registros selecionados');
  r.table(['Dia e equipe','Atividades','Ocorrências e providências'],w.diary,[24,40,36]);
  r.page('Próximos passos e pendências',w.title+' · Cronograma atual em '+w.snapshotDate);
  r.heading('05    Próximas etapas · cronograma atual');
  r.table(['Início previsto','Etapa'],w.upcoming.map(a=>[formatDateBR(a.date),a.name]),[25,75]);
  r.heading('06    Pendências do cliente · materiais');
  r.table(['Material','Situação','Necessário em','Prometido para'],w.materials.map(a=>[a.name,a.status,formatDateBR(a.requiredDate),formatDateBR(a.promisedDate)]),[40,22,19,19]);
  r.heading('07    Pendências do cliente · aprovações');
  r.table(['Aprovação','Prazo'],w.approvals.map(a=>[a.name,formatDateBR(a.date)]),[75,25]);
  if(photos.length)r.page('Fotos autorizadas do diário',w.title+' / '+month);
  for(const {image,caption,date} of photos)r.jpeg(image.bytes.toString('hex'),image.width,image.height,image.channels,formatDateBR(date)+' · '+reportText(caption));
  return r.bytes();
}
