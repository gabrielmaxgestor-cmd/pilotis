import { Report } from './reportLayout';
import { formatBRL, formatDateBR } from './formatters';
import type { ParcelaGerada } from './orcamentos';

export interface ContractPdfInput {
  code: string;
  companyName: string;
  clientName: string;
  projectName: string;
  contractKind: string;
  city?: string;
  description?: string;
  estimatedMonths?: number;
  totalValue: number;
  startDate: string;
  installments: Pick<ParcelaGerada,'rotulo'|'vencimentoBR'|'valor'>[];
  companyDetails?: string;
  clientDetails?: string;
  scope?: string;
  special?: string;
  commercial?: boolean;
  reserve?: boolean;
}

const price = formatBRL;
function parties(r:Report,i:ContractPdfInput){
  r.heading('I    Qualificação das partes');
  r.p('CONTRATANTE    '+i.clientName+' · '+(i.clientDetails||'Documento, endereço e representante __________________________________________'));
  r.p('CONTRATADA    '+i.companyName+' · '+(i.companyDetails||'CNPJ e endereço ____________________________________')+' · Representante __________________________');
}
export function createContractPdf(i:ContractPdfInput) {
  const r=new Report('Instrumento particular de empreitada','Minuta   /   '+i.code,true);
  const term=i.estimatedMonths?i.estimatedMonths+' mês(es)':'A definir';
  const detail=i.projectName+'   /   '+(i.city||'Local a definir')+'   /   '+i.contractKind;
  r.page('Contrato de empreitada por preço global',detail);
  r.metrics([['Preço contratual',price(i.totalValue)],['Início previsto',formatDateBR(i.startDate)],['Prazo estimado',term]]);
  parties(r,i);
  r.p('As partes acima qualificadas celebram o presente instrumento particular, mediante as cláusulas e condições a seguir estipuladas.');
  r.heading('01    Objeto e delimitação da empreitada');
  r.p('1.1. A CONTRATADA obriga-se a executar os serviços de '+i.projectName+', nos limites da proposta '+i.code+' e do projeto aprovado.');
  r.p(i.description||'Especificação dos serviços conforme proposta anexa.');
  r.heading('02    Documentos integrantes e interpretação');
  r.p('2.1. Integram este instrumento a proposta, o cronograma de compras, o projeto executivo e o plano de medições aprovados pelas partes. Eventual divergência será submetida às partes antes da execução do item afetado. O aditivo posterior prevalecerá apenas nas matérias que modificar expressamente.');
  r.page('Escopo, preço e exigibilidade',detail);
  r.heading('03    Serviços incluídos e critérios de medição');
  r.p(i.scope||'3.1. A medição discriminará as quantidades executadas por etapa e sua conformidade com o projeto e as especificações da proposta. A ampliação do escopo observará a cláusula 08.');
  r.p('3.2. Os materiais a cargo da CONTRATANTE estão excluídos do preço dos serviços.');
  r.heading('04    Preço certo e condições de pagamento');
  const balance=Math.round(i.totalValue*100), hold=i.reserve?Math.round(balance/10):0;
  const plan=i.installments.map(x=>({...x}));
  if(i.reserve){
    let left=hold;
    for(const row of [...plan].reverse()){
      if(/entrada/i.test(row.rotulo))continue;
      const cents=Math.round(row.valor*100),part=Math.min(left,cents);
      row.valor=(cents-part)/100;left-=part;
    }
    if(left)throw Error('Saldo parcelado insuficiente para reservar 10%.');
    plan.push({rotulo:'Parcela de entrega (10%)',vencimentoBR:'Na entrega formal',valor:hold/100});
  }
  r.table(['Evento','Data ou condição','Valor'],[...plan.filter(x=>x.valor!==0).map(x=>[x.rotulo,x.vencimentoBR,price(x.valor)]),['Preço global','',price(i.totalValue)]],[42,30,28],true);
  if(Math.round(plan.reduce((n,t)=>n+t.valor,0)*100)!==balance)r.note('Conferência obrigatória','O cronograma registrado não coincide com o preço global. Conferir parcelas e aditivos antes da assinatura.');
  r.p(i.reserve?'4.1. Por opção da CONTRATANTE, dez por cento do preço serão exigíveis exclusivamente na entrega formal, deduzidos das últimas parcelas. A data estimada, por si só, não torna exigível esse saldo.':'4.1. Aplicam-se as condições do quadro acima. A reserva de 10% para a entrega formal depende de opção expressa e ajuste do quadro de pagamentos.');
  r.page('Obrigações e execução da obra',detail);
  r.heading('05    Conferência das medições e quitação');
  r.p('5.1. A CONTRATADA apresentará boletim com serviços, quantidades e registros até cinco dias úteis antes do vencimento da medição. A CONTRATANTE terá três dias úteis para aprovar ou indicar divergências por escrito. A parcela incontroversa será paga na data pactuada. A diferença será paga em até três dias úteis após a conciliação, mediante transferência para conta da CONTRATADA e emissão de recibo.');
  r.heading('06    Obrigações recíprocas e materiais');
  r.p('6.1. Compete à CONTRATADA coordenar a equipe, proteger as áreas de intervenção, manter o diário de obra e providenciar os registros técnicos a seu cargo. A CONTRATANTE assegurará acesso, autorizará intervenções e entregará os materiais nas datas ajustadas. A CONTRATADA comunicará faltas ou avarias antes do uso, identificando a frente afetada e a reposição necessária.');
  r.heading('07    Identificação da obra comercial');
  r.p('7.1. '+(i.commercial?'Nesta obra comercial':'Tratando-se de obra comercial')+', a CONTRATADA instalará e conservará, às suas expensas, a placa de identificação da obra e dos responsáveis técnicos, observadas as exigências aplicáveis. A identificação institucional da Pilotis fica sujeita às autorizações locais e da CONTRATANTE. A CONTRATADA retirará a comunicação promocional na entrega e recomporá os pontos de fixação.');
  r.heading('08    Prazos, impedimentos e alterações');
  r.p('8.1. O prazo de '+term+' conta-se do início previsto em '+formatDateBR(i.startDate)+'. A parte que identificar impedimento comunicará a outra em até dois dias úteis, indicando causa, serviços atingidos e recuperação proposta. Alterações de objeto, preço ou prazo dependerão de termo aditivo prévio com orçamento e assinatura das partes.');
  r.page('Recebimento e disposições finais',detail);
  r.heading('09    Vistoria, entrega e garantia');
  r.p('9.1. As partes realizarão vistoria conjunta e assinarão termo com itens aceitos, ressalvas, prazos de correção e nova vistoria. Pendência impeditiva do uso previsto adiará a entrega formal até a correção.');
  r.p('Garantia contratual de 1 ano a partir da entrega formal, conforme certificado próprio, sem prejuízo das garantias legais.');
  r.heading('10    Inadimplemento e resolução');
  r.p('10.1. A parte prejudicada notificará a outra para sanar o descumprimento em dez dias úteis do recebimento. Persistindo a falta, poderá requerer a resolução. As partes documentarão serviços executados, pagamentos, materiais sob guarda e obrigações remanescentes.');
  r.heading('11    Comunicações e solução de controvérsias');
  r.p('11.1. As comunicações serão dirigidas aos representantes, com prova de recebimento. As partes buscarão composição direta, preservado o acesso ao juízo competente. O registro fotográfico para acompanhamento da obra não autoriza divulgação publicitária.');
  if(i.special){r.heading('Condições particulares e anexos');r.p(i.special);}
  r.p('Por estarem de acordo, firmam o presente instrumento e seus anexos, juntamente com duas testemunhas.');
  r.signatures();return r.bytes();
}

export function createAddendumPdf(i:ContractPdfInput,ad:{label:string;dateISO:string;description:string;amountDelta:number},prior:number,terms:string){
  const r=new Report('Termo aditivo · Minuta',ad.label+' / '+i.code,true);
  const total=prior+ad.amountDelta;
  r.page('Aditivo de escopo, preço e prazo',i.projectName+' · '+formatDateBR(ad.dateISO));
  r.metrics([['Preço anterior',price(prior)],['Variação',price(ad.amountDelta)],['Novo preço',price(total)]]);
  parties(r,i);
  r.heading('01   Justificativa e alteração da cláusula 03');
  r.p('As partes resolvem aditar o contrato vinculado à proposta '+i.code+', exclusivamente nas condições descritas neste termo.');
  r.p(ad.description);
  r.heading('02   Composição da alteração');
  r.table(['Referência','Antes','Variação','Após o aditivo'],[['Preço global',price(prior),price(ad.amountDelta),price(total)]]);
  r.p(terms||'Serviços, quantidades, preço unitário e anexos __________________________________________');
  r.page('Condições de execução e ratificação',i.projectName+' · '+ad.label);
  r.heading('03   Fornecimento, autorização e aceite');
  r.p('3.1. Este termo produzirá efeitos após a assinatura das partes. O início depende da aprovação dos desenhos, conferência dos materiais e liberação da frente. A medição conjunta confrontará os serviços executados com as especificações anexas e registrará eventuais pendências.');
  r.heading('04   Pagamento e prazo · cláusulas 04 e 08');
  r.p('4.1. A variação de '+price(ad.amountDelta)+' será liquidada ou compensada conforme discriminação deste termo. Permanecem inalteradas as parcelas não expressamente modificadas.');
  if(i.reserve)r.p('Mantida a reserva de 10%, o saldo na entrega passa de '+price(prior*.1)+' para '+price(total*.1)+'. A diferença destinada às demais parcelas é de '+price(ad.amountDelta-(Math.round(total*10)-Math.round(prior*10))/100)+'.');
  r.p('Condições de pagamento _____________________________   Novo prazo __________________');
  r.heading('05   Documentação e ratificação');
  r.p('5.1. Integram este termo a solicitação identificada, o orçamento discriminado e o cronograma revisado. Aplicam-se as garantias e os procedimentos de correção do contrato. Ficam ratificadas as demais disposições. As partes firmam este termo com duas testemunhas.');
  r.signatures();return r.bytes();
}
