import { useState } from 'react';
import type { CompanySettings, Installment, Project, Quote } from '../../types/pilotis';
import type { ParsedContractAddendum } from './quoteHelpers';
import { createContractPdf, createAddendumPdf } from '../../domain/contractPdf';
import { savePdf } from '../../domain/reportLayout';
import { formatBRL, formatDateBR } from '../../domain/formatters';
import { Button } from '../../components/ui/PilotisUI';

export function ContractDocuments({quote:q,project,settings,installments,addenda}:{
  quote:Quote;project?:Project|null;settings:CompanySettings|null;installments:Installment[];addenda:ParsedContractAddendum[];
}){
  const [reserve,setReserve]=useState(false);
  const [commercial,setCommercial]=useState(false);
  const [details,setDetails]=useState('');
  const [special,setSpecial]=useState('');
  const [terms,setTerms]=useState('');
  const [error,setError]=useState('');
  const rows=installments.filter(t=>project?t.projectId===project.id:t.quoteId===q.id).sort((a,b)=>a.number-b.number);
  const company=settings?.companyName||'Pilotis Soluções Construtivas';
  const start=project?.startDate||q.promisedStartDate||'';
  const fields:Record<string,string>={empresa:company,cnpj:settings?.cnpj||'',cliente:q.clientName,contratante:q.clientName,
    obra:q.title,valor:formatBRL(q.totalValue),inicio:formatDateBR(start),cidade:q.city,documento:details,escopo:q.description,
    parcelas:rows.map(x=>x.label+' · '+formatDateBR(x.dueDate)+' · '+formatBRL(x.amount)).join('\n')};
  async function upload(file:File){
    setError('');
    try{
      if(file.size>5000000)throw Error();
      let value='';
      if(/\.docx$/i.test(file.name)){
        const {unzipSync,strFromU8}=await import('fflate');
        const xml=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:e=>e.name==='word/document.xml'&&e.originalSize<=4000000})['word/document.xml'];
        if(!xml)throw Error();
        const dom=new DOMParser().parseFromString(strFromU8(xml),'application/xml');
        value=Array.from(dom.getElementsByTagNameNS('*','p'),p=>Array.from(p.getElementsByTagNameNS('*','t'),t=>t.textContent).join('')).join('\n');
      }else if(/\.txt$/i.test(file.name))value=await file.text();
      if(!value.trim()||value.length>50000)throw Error();
      setSpecial(value);
    }catch{setError('Use um DOCX ou TXT de até 5 MB com até 50 mil caracteres.');}
  }
  const filled=special.replace(/\{\{([^{}]+)\}\}|\[([^\[\]]+)\]/g,(marker,a,b)=>fields[String(a||b).trim().toLowerCase()]||marker);
  function download(index?:number){
    setError('');
    const input={code:q.code,companyName:company,companyDetails:[settings?.cnpj,settings?.fiscalAddress,settings?.city].filter(Boolean).join(' · '),
      clientName:q.clientName,clientDetails:details,projectName:q.title,contractKind:project?.contractKind||q.type,city:q.city,
      description:q.description,estimatedMonths:q.estimatedMonths,totalValue:q.totalValue,startDate:start,reserve,commercial,
      special:filled,installments:rows.map(x=>({rotulo:x.label,vencimentoBR:formatDateBR(x.dueDate),valor:x.amount}))};
    try{
      if(index===undefined)savePdf(createContractPdf(input),'minuta-'+q.code);
      else savePdf(createAddendumPdf(input,addenda[index],q.totalValue+addenda.slice(0,index).reduce((n,a)=>n+a.amountDelta,0),terms),'aditivo-'+(index+1)+'-'+q.code);
    }catch(e){setError(e instanceof Error?e.message:'Confira os campos da minuta.');}
  }
  const css='w-full rounded border p-2';
  return <div className="grid gap-3 text-sm">
    <details><summary className="cursor-pointer font-semibold">Personalizar minuta e aditivos</summary>
      <div className="grid gap-2 py-2">
        <label>Documento, endereço e representante do cliente<input className={css} value={details} onChange={e=>setDetails(e.target.value)}/></label>
        <label><input type="checkbox" checked={commercial} onChange={e=>setCommercial(e.target.checked)}/> Obra comercial com placa</label>
        <label><input type="checkbox" checked={reserve} onChange={e=>setReserve(e.target.checked)}/> Reservar 10% para a entrega na minuta</label>
        <p>Apenas para este PDF. Confira e ajuste o Financeiro antes de assinar. Os aditivos são emitidos em separado.</p>
        <label>Importar condições como anexo de texto (.docx ou .txt)<input className={css} type="file" accept=".docx,.txt" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);}}/></label>
        <p>Marcadores entre chaves duplas, como {'{{cliente}}'}. Campos disponíveis · {Object.keys(fields).join(', ')}. As parcelas importadas refletem o cadastro original.</p>
        <label>Condições particulares<textarea className={css} rows={5} value={special} onChange={e=>setSpecial(e.target.value)}/></label>
        {special&&<pre className="max-h-48 overflow-auto whitespace-pre-wrap">Prévia do anexo{'\n'}{filled}</pre>}
        <label>Detalhes do aditivo a emitir · serviços, quantidades, valores, pagamento e novo prazo<textarea className={css} rows={4} value={terms} onChange={e=>setTerms(e.target.value)}/></label>
      </div>
    </details>
    <Button variant="secondary" fullWidth onClick={()=>download()}>Baixar minuta em PDF</Button>
    {addenda.map((a,i)=><Button key={i} variant="secondary" onClick={()=>download(i)}>{a.label} · PDF</Button>)}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
