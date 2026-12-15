import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContractPdf, createAddendumPdf } from '../contractPdf';
import { gerarParcelas } from '../orcamentos';
import { buildWorkReport } from '../workReport';
import { createWorkReportPdf } from '../../server/workReportPdf';
import { accountingPdf, financialPdf, marginsPdf, funnelPdf, drePdf } from '../managementPdf';
import { buildAccountingPackage } from '../accountingPackage';
import type { PilotisDataState, Project, DailyLog } from '../../types/pilotis';
import { pdfText } from '../pdfDocument';

const today='2026-12-15';
const project={id:'p',name:'Obra A',type:'Reforma',contractKind:'Satélite',startDate:'2026-10-01',
  contractValue:120000,budgetedLabor:45000,budgetedEquipment:0,budgetedSubcontract:10000,budgetedTax:7000,budgetedBdi:0,
  quoteId:'q',status:'Em execução'} as Project;
function check(bytes:Uint8Array,...labels:string[]){
  const s=new TextDecoder().decode(bytes);
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.equal((s.match(/\/Logo Do/g)||[]).length,(s.match(/\/Type \/Page\b/g)||[]).length);
  assert.ok(!s.includes('NaN'));
  for(const label of labels)assert.ok(s.includes(pdfText(label)),label);
  return s;
}
test('reserva na minuta respeita o total, sem alterar as parcelas originais',()=>{
  const input={code:'CT-01',companyName:'Pilotis',projectName:project.name,contractKind:'Principal',clientName:'Cliente',
    startDate:project.startDate,totalValue:120000,installments:gerarParcelas(120000,20,4,project.startDate),reserve:true};
  check(createContractPdf(input),'Na entrega formal','R$ 12.000,00','R$ 120.000,00');
  assert.equal(input.installments.at(-1)?.valor,24000);
  check(createAddendumPdf(input,{label:'AD 01',description:'Ampliação',dateISO:today,amountDelta:3600},120000,''),'R$ 123.600,00','R$ 12.360,00');
});
test('andamento separa competência e obra e omite valores internos do diário',()=>{
  const diary=[{projectId:'p',date:today,activities:'Montagem R$ 500',occurrences:'Chuva',presentCount:3},
    {projectId:'p',date:'2026-11-30',activities:'Mês anterior'},{projectId:'x',date:today,activities:'Obra alheia'}] as DailyLog[];
  const w=buildWorkReport({project,stages:[],materials:[],approvals:[],progressHistory:[],month:'2026-12',today,diary});
  assert.equal(w.diary.length,1);
  const pdf=check(createWorkReportPdf(w,[]),'Montagem','Chuva');
  assert.ok(!pdf.includes(pdfText('R$ 500')));
});
test('relatórios gerenciais usam recebimentos líquidos de estornos e distinguem contratos satélite',()=>{
  const data={clients:[],quotes:[],projects:[project],settings:null,installments:[],debts:[],employees:[],allocations:[],complianceItems:[],stages:[],
    transactions:[{id:'1',amount:28000,category:'Receita de obra',description:'Recebimento',entryKind:'income',status:'Recebido'},
      {id:'2',amount:12000,category:'Folha',description:'Montagem',entryKind:'expense',status:'Pago'},
      {id:'3',amount:99999,category:'Folha',description:'Cancelado',entryKind:'expense',status:'Estornado'}]
      .map(t=>({...t,projectId:'p',date:'2026-12-05',isForecast:false,invoiceStatus:'A emitir',source:'manual'}))} as unknown as PilotisDataState;
  check(financialPdf(data,today),'R$ 16.000,00');
  check(drePdf(data,project,today),'R$ 16.000,00','Montagem');
  check(marginsPdf(data,false,today),'Obra A');
  check(marginsPdf(data,true,today),'Obra satélite');
  check(funnelPdf(data,today),'Negociações');
  const pkg=buildAccountingPackage(data,{start:'2026-12-01',end:'2026-12-31'},{actor:'Sócio',generatedAt:today},today);
  check(accountingPdf(pkg.sheets),'R$ 16.000,00','Notas fiscais');
});
