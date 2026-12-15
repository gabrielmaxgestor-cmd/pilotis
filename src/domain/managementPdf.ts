import { Report, palette } from './reportLayout';
import type { PilotisDataState,Project } from '../types/pilotis';
import { formatDateBR as date,formatBRL as money,formatPercentBR as pct,formatMonthLabelBR as month,addMonthsISO,monthKey,roundCents } from './formatters';
import { calcularSaldoInicialCaixa,calcularPrevisaoCaixa,toDomainTransactions,toDomainInstallments } from './pilotisAdapters';
import { deduplicarReceitasEParcelas,isRealizedCashEntry,signedCashAmount } from './financeiro';
import { projectDreRows } from './financialCharts';
import { reportProjectHistory,reportFunnel,reportMarginsByType,type ProjectHistory } from './historyReports';
import { historyCell } from './historyReportTables';
import type { AccountingTable } from './accountingPackage';
import { recordDay } from './listQuery';

const points=(n:number|null)=>historyCell(n,'points');
const sum=<T,>(rows:T[],get:(t:T)=>number)=>roundCents(rows.reduce((s,x)=>s+get(x),0));
const scale=(ns:number[])=>ns.reduce((a,v)=>Math.max(a,Math.abs(v)),1);
const book=(data:PilotisDataState)=>deduplicarReceitasEParcelas(toDomainTransactions(data.transactions),toDomainInstallments(data.installments||[]));
function facts(r:Report,row:ProjectHistory[number],data:PilotisDataState){
  const lines=projectDreRows(row.dre,row.budgetCost!==null).filter(a=>a.line!==row.dre.resultado);
  r.heading('Variações por categoria   /   '+row.name);
  if(row.actualCost===null||row.budgetCost===null)r.p('Faltam valores realizados ou orçamento para comparar.');
  else {
    const factors=lines.map(({label,line})=>[label,money(line===row.dre.receita?line.variacao:-line.variacao)]).filter((_,i)=>lines[i].line.variacao!==0);
    r.table(['Componente','Efeito no resultado'],[...factors,['Variação líquida',money(row.dre.resultado.variacao)]],[65,35],true);
  }
  const stages=data.stages.filter(s=>s.projectId===row.id);
  if(stages.length)r.table(['Etapa','Orçamento inicial','Orçamento atual','Justificativa registrada'],stages.map(s=>[s.wbsCode+' · '+s.name,money(s.baselineBudgetedCost),money(s.budgetedCost),s.delayJustification||s.delayCategory||'—']),[30,18,18,34]);
  const ledger=book(data).lancamentosUnicos.filter(t=>t.obraId===row.id&&isRealizedCashEntry(t)&&t.tipo!=='emprestimo').sort((a,b)=>a.data.localeCompare(b.data));
  r.table(['Data','Categoria','Registro financeiro','Entrada / saída'],ledger.map(t=>[date(t.data),t.categoria,t.descricao,money(signedCashAmount(t))]),[16,24,38,22]);
  r.note('Como interpretar','Valor positivo favorece o resultado. Os lançamentos identificam o fato e a data. Justificativas do planejamento não comprovam, por si só, a causa de um custo. Sem vínculo com a etapa, o pagamento permanece na categoria de origem.');
}
export function drePdf(data:PilotisDataState,p:Project,today:string){
  const row=reportProjectHistory(data).find(a=>a.id===p.id)!;
  const d=row.dre;
  const r=new Report('Resultado gerencial',date(today)+' · Regime de caixa');
  r.page('DRE por obra   /   '+p.name,[data.settings?.companyName,p.name,p.status,p.type].join(' · '));
  r.metrics([['Resultado',money(d.possuiRealizado?d.resultado.realizado:null)],['Margem real',pct(row.actualMargin,2)],['Margem prevista',pct(row.budgetMargin,2)]]);
  r.heading('01   Composição do resultado');
  const lines=projectDreRows(d,row.budgetCost!==null).map(line=>({...line,label:String(line.label)}));
  lines.splice(-1,0,{label:'Custo total',line:d.custosTotais,budget:row.budgetCost,actual:row.actualCost});
  r.table(['Linha','Orçado','Realizado','Diferença','Desvio'],lines.map(({label,line,budget,actual})=>{
    const ok=budget!==null&&actual!==null;
    return [label,money(budget),money(actual),ok?money(line.variacao):'—',ok?pct(line.variacaoPct):'—'];
  }),[28,20,20,19,13],true);
  r.note('Critério de apuração','Diferença = realizado menos orçado. Menor custo favorece o resultado. O ajuste da estrutura analítica da obra (EAP) é orçamentário. Em obras abertas, o realizado é parcial.');
  r.page('Da decisão ao resultado',p.name+' · '+date(today));facts(r,row,data);
  return r.bytes();
}

export function marginsPdf(data:PilotisDataState,byType:boolean,stamp:string){
  const satellites=new Set(data.projects.filter(p=>p.contractKind==='Satélite').map(p=>p.id));
  const rows=reportProjectHistory(data).map(a=>satellites.has(a.id)?{...a,type:'Obra satélite' as const}:a);
  const r=new Report('Gestão de resultados',stamp);
  const actual=rows.filter(a=>a.actualCost!==null);
  const revenue=sum(actual,x=>x.dre.receita.realizado),result=sum(actual,x=>x.dre.resultado.realizado);
  r.page(byType?'Margens por tipo de obra':'Histórico de margens por obra',(data.settings?.companyName||'Pilotis')+'   /   '+rows.length+' obras · Posição em '+stamp);
  r.metrics([['Receita recebida',money(actual.length?revenue:null)],['Resultado',money(actual.length?result:null)],['Margem ponderada',pct(revenue?result/revenue*100:null,2)]]);
  if(byType){
    r.heading('01   Comparação por segmento');
    r.table(['Tipo','Obras','Meta média','Média real','Desvio padrão real'],reportMarginsByType(rows).map(a=>[a.type,String(a.count),pct(a.budget.average,2),pct(a.actual.average,2),points(a.actual.deviation)]),[30,11,18,18,23]);
    r.p('Médias simples por obra com dado disponível. Contratos satélite aparecem apenas no grupo Obra satélite. A dispersão exige duas medições ou mais.');
  }
  r.heading('Resultados individuais · valores em reais');
  r.table(['Obra e tipo','Custo orçado','Custo pago','Meta','Real','Variação'],rows.map(x=>[x.name+' · '+x.type+' · '+x.status,money(x.budgetCost),money(x.actualCost),pct(x.budgetMargin,2),pct(x.actualMargin,2),points(x.actualMargin!==null&&x.budgetMargin!==null?x.actualMargin-x.budgetMargin:null)]),[27,18,18,11,11,15]);
  const comparable=actual.filter(a=>a.budgetCost!==null);
  r.heading('Contribuição para o resultado frente ao orçamento');
  const max=scale(comparable.map(a=>a.dre.resultado.variacao));
  for(const a of comparable)r.bar(a.name,a.dre.resultado.variacao/max,money(a.dre.resultado.variacao));
  r.note('Variação líquida · '+money(comparable.length?sum(comparable,x=>x.dre.resultado.variacao):null),'Inclui as obras com orçamento e realização. Em obras abertas, receitas ainda não recebidas e despesas ainda não pagas alteram a comparação.');
  for(const row of rows){
    r.page('Origem dos desvios de margem',row.type+' · '+row.name+' · '+row.status);
    r.metrics([['Receita',money(row.actualCost===null?null:row.dre.receita.realizado)],['Custo',money(row.actualCost)],['Resultado',money(row.actualCost===null?null:row.dre.resultado.realizado)]]);
    facts(r,row,data);
  }
  return r.bytes();
}

export function funnelPdf(data:PilotisDataState,stamp:string){
  const r=new Report('Jornada comercial',stamp);
  const qs=data.quotes.filter(q=>!q.archive);
  const f=reportFunnel(qs,data.projects,reportProjectHistory(data));
  const open=qs.filter(q=>['Enviado','Em negociação'].includes(q.status));
  const won=qs.filter(q=>q.status==='Ganho');
  r.page('Da consulta à contratação',data.settings?.companyName||'Pilotis');
  r.metrics([['Conversão nas decisões',pct(f.summary.taxaConversaoPct)],['Ticket médio',money(f.ticket)],['Ciclo médio',historyCell(f.averageDays,'days')]]);
  r.heading('01   Jornada comercial · posição atual');
  const clients=data.clients.filter(c=>!c.archive);
  const withQuote=new Set(qs.map(q=>q.clientId));
  r.p(clients.length+' clientes cadastrados · '+clients.filter(c=>withQuote.has(c.id)).length+' com orçamento · '+qs.length+' orçamentos.');
  for(const status of ['Rascunho','Enviado','Em negociação','Ganho','Perdido','Descartado']){
    const n=qs.filter(q=>q.status===status).length;
    r.bar(status,n/(qs.length||1),n+' · '+pct(qs.length?n/qs.length*100:null),status==='Perdido'?palette.rust:palette.green);
  }
  r.note('Contratos ganhos · '+money(sum(won,q=>q.totalValue)),'A conversão divide ganhos por ganhos e perdas. As barras mostram a situação atual de cada orçamento. Visitas e transições sem registro não entram no cálculo. Ciclo medido em '+f.durationsCount+' ganho(s) com datas.');
  r.heading('02   Motivos das perdas');
  r.table(['Motivo','Propostas'],f.losses.map(a=>[a.reason,String(a.count)]),[75,25]);
  r.page('Negociações e retorno por origem', 'Posição em '+stamp);
  r.metrics([['Abertas',String(open.length)],['Potencial',money(sum(open,a=>a.totalValue))],['Ponderado',money(sum(open,a=>a.totalValue*(a.probabilityPct||0)/100))]]);
  r.heading('03   Conversão por canal de aquisição');
  const channels=Array.from(new Set(qs.map(q=>q.origin||'Sem origem')));
  r.table(['Origem','Propostas','Decisões','Ganhos','Conversão','Valor ganho'],channels.map(ch=>{
    const group=qs.filter(q=>(q.origin||'Sem origem')===ch);
    const signed=group.filter(q=>q.status==='Ganho');
    const decisions=signed.length+group.filter(q=>q.status==='Perdido').length;
    return [ch,String(group.length),String(decisions),String(signed.length),pct(decisions?signed.length*100/decisions:null),money(sum(signed,q=>q.totalValue))];
  }),[21,13,14,12,17,23]);
  r.heading('04   Desempenho por origem · obras encerradas');
  r.table(['Origem','Obras','Receita','Resultado','Margem'],f.origins.map(a=>[a.origin,String(a.count),money(a.revenue),money(a.profit),pct(a.revenue?a.profit/a.revenue*100:null)]),[27,11,23,23,16]);
  r.heading('05   Propostas em aberto');
  r.table(['Proposta','Criada em','Situação','Valor','Próxima ação'],open.map(q=>[q.code+' · '+q.title,date(recordDay(q.createdAt)),q.status,money(q.totalValue),q.status==='Enviado'?'Confirmar recebimento':'Rever condições e prazo']),[25,16,17,20,22]);
  r.p('O potencial ponderado usa a probabilidade informada em cada proposta. O caixa contratado exclui essas oportunidades.');
  return r.bytes();
}

export function financialPdf(data:PilotisDataState,today:string){
  const r=new Report('Gestão financeira',data.settings?.companyName||'Pilotis');
  const forecast=calcularPrevisaoCaixa(data,4,today);
  const entries=book(data).lancamentosUnicos.filter(t=>isRealizedCashEntry(t)&&t.data<=today).sort((a,b)=>a.data.localeCompare(b.data));
  const months=[-3,-2,-1,0].map(offset=>{
    const start=addMonthsISO(monthKey(today)+'-01',offset),key=monthKey(start);
    const list=entries.filter(t=>monthKey(t.data)===key);
    const initial=calcularSaldoInicialCaixa(data.transactions,start)??0;
    const income=sum(list.filter(t=>t.tipo==='receita'),t=>t.valor);
    const loans=sum(list.filter(t=>t.tipo==='emprestimo'),t=>t.valor);
    const expenses=sum(list.filter(t=>t.tipo==='despesa'),t=>t.valor);
    return {key,list,initial,income,loans,expenses,end:roundCents(initial+income+loans-expenses)};
  });
  const [,previousClosed,prev,now]=months;
  const reserve=data.settings?.cashMinimum;
  const current=forecast.meses[0];
  r.page('Evolução do caixa da empresa','Regime de caixa · Posição até '+date(today)+' · Valores em reais');
  if(!entries.length&&!forecast.possuiDados){r.p('Sem dados de caixa.');return r.bytes();}
  r.metrics([['Saldo registrado',money(now.end)],['Reserva',money(reserve)],['Acima da reserva',money(reserve==null?null:now.end-reserve)]]);
  r.heading('01    Movimentação mensal e saldo de fechamento');
  r.table(['Mês','Inicial','Receitas','Empréstimos','Saídas','Saldo final'],months.map(m=>[month(m.key)+(m===now?' · parcial':''),...[m.initial,m.income,m.loans,m.expenses,m.end].map(money)]),[14,17,17,18,17,17],true);
  r.p('O saldo inicial considera os movimentos anteriores disponíveis. Meses sem lançamentos carregam o saldo anterior. Empréstimos compõem o caixa e ficam separados das receitas.');
  r.heading('02    Evolução do saldo em caixa');
  const max=scale(months.map(m=>m.end));
  for(const m of months)r.bar(month(m.key),m.end/max,money(m.end),m===now?palette.mint:palette.green);
  r.note('Comparativo dos dois últimos meses fechados',month(prev.key)+' frente a '+month(previousClosed.key)+' · Variação de receitas '+money(prev.income-previousClosed.income)+', despesas '+money(prev.expenses-previousClosed.expenses)+' e saldo final '+money(prev.end-previousClosed.end)+'.');
  r.page('Composição das despesas','Pagamentos por categoria · '+month(now.key)+' até '+date(today));
  const cats=new Set(months.flatMap(m=>m.list.filter(t=>t.tipo==='despesa').map(t=>t.categoria)));
  const details=[...cats].map(cat=>{
    const values=months.map(m=>sum(m.list.filter(t=>t.tipo==='despesa'&&t.categoria===cat),t=>t.valor));
    return [cat||'Sem categoria',...values.map(money),money(values[2]-values[1])];
  });
  r.table(['Categoria',...months.map(m=>month(m.key)),'Variação fechados'],[...details,['Total',...months.map(m=>money(m.expenses)),money(prev.expenses-previousClosed.expenses)]],[24,15,15,15,15,16],true);
  r.metrics([['Receita no período',money(now.income)],['Saídas / receita',pct(now.income?100*now.expenses/now.income:null)],['Geração líquida',money(now.end-now.initial)]]);
  r.heading('03    Movimentos realizados no mês');
  let balance=now.initial;
  r.table(['Data','Lançamento','Categoria','Movimento','Saldo'],now.list.map(t=>{
    const v=signedCashAmount(t);balance=roundCents(balance+v);
    return [date(t.data),t.descricao,t.categoria,money(v),money(balance)];
  }),[16,26,18,20,20]);
  r.page('Compromissos e previsão de liquidez','Projeção até o fechamento de cada mês · '+date(today));
  r.table(['Mês','A receber','A pagar','Saldo projetado','Com funil'],forecast.meses.map(m=>[m.rotulo,...[m.contratadoEntradas,m.saidasPrevistas,m.saldoProjetado,m.saldoProjetadoComFunil].map(money)]),[16,20,20,22,22]);
  if(current){
    const without=current.saldoProjetado-current.contratadoEntradas;
    r.heading('04    Cenários no fechamento de '+current.rotulo);
    r.table(['Cenário','Saldo','Folga sobre a reserva'],[['Contratado',money(current.saldoProjetado),money(reserve==null?null:current.saldoProjetado-reserve)],['Sem novas entradas contratadas neste mês',money(without),money(reserve==null?null:without-reserve)]],[48,24,28]);
    const low=forecast.meses.reduce((a,b)=>a.saldoProjetado<=b.saldoProjetado?a:b);
    r.note('Menor fechamento previsto · '+low.rotulo,'Saldo de '+money(low.saldoProjetado)+'. '+(reserve!=null&&low.saldoProjetado<reserve?'Rever vencimentos e confirmar recebimentos antes de comprometer a reserva. ':'')+'O cenário com funil inclui propostas ponderadas. A projeção base inclui compromissos vencidos ainda em aberto e a folha estimada pelo sistema.');
  }
  const {lancamentosUnicos,parcelasAbertas}=book(data);
  const agenda=[...lancamentosUnicos.filter(t=>t.previsto&&t.tipo!=='emprestimo').map(t=>[t.vencimento||t.data,t.descricao,money(signedCashAmount(t))]),...parcelasAbertas.map(t=>[t.vencimento,'Parcela · '+(data.projects.find(p=>p.id===t.obraId)?.name||'Recebimento'),money(t.valor)])];
  r.heading('05    Agenda de lançamentos e parcelas em aberto');
  r.table(['Vencimento','Compromisso','Valor'],agenda.sort((a,b)=>a[0].localeCompare(b[0])).map(([d,s,v])=>[date(d),s,v]),[21,56,23]);
  return r.bytes();
}

export function accountingPdf(tables:AccountingTable[]){
  const summary=tables[0].rows;
  const item=(label:string)=>summary.find(a=>a[0]===label);
  const r=new Report('Conferência contábil',String(summary[2]?.[1]||''));
  r.page('Pacote para o contador',String(summary[0]?.[1])+' a '+String(summary[1]?.[1])+' · '+(tables.length-1)+' abas auxiliares');
  r.metrics(['Receitas recebidas','Despesas pagas','Movimento líquido de caixa'].map(label=>[label,money(item(label)?.[2] as number|null)]));
  r.heading('01    Conciliação dos arquivos');
  const refs=['Lançamentos','Parcelas','Notas fiscais','Folha e encargos','Tributos','Dívidas'];
  r.table(['Arquivo','Registros','Referência para conferência'],tables.slice(1).map((t,i)=>[t.title,String(t.count),String(item(refs[i])?.[1]||'—')]),[24,15,61]);
  r.page('Valores de controle e pendências',String(summary[0]?.[1])+' a '+String(summary[1]?.[1]));
  r.table(['Indicador','Total'],summary.filter(row=>typeof row[2]==='number').map(row=>[String(row[0]),money(Number(row[2]))]),[68,32]);
  const pending=item('Recebimentos com nota pendente')?.[2];
  if(typeof pending==='number'&&pending>0)r.note('Notas pendentes · '+money(pending),'Relacionar os recebimentos aos documentos fiscais na aba Notas fiscais antes do envio ao contador.');
  r.note('Antes do fechamento','Conferir extratos, comprovantes, guias, notas pendentes e memória da folha. Parcelas e notas podem se referir aos mesmos recebimentos e não devem ser somadas novamente.');
  return r.bytes();
}
