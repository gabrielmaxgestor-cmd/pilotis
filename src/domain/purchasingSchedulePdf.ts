import { formatDateBR, addDaysISO, diffDaysISO, formatMonthLabelBR } from './formatters';
import { Report, palette } from './reportLayout';
import type { CustomerMaterialRow } from './customerMaterials';

export function formatMaterialQuantity(quantity: number | null, unit: string) {
  return quantity === null ? 'A confirmar' : quantity.toLocaleString('pt-BR', { maximumFractionDigits: 8 }) + (unit ? ' ' + unit : '');
}

export function createPurchasingSchedulePdf(input: {
  companyName: string; projectName: string; contractCode?: string; date: string; rows: CustomerMaterialRow[];
}) {
  const r=new Report('Cronograma de compras', 'Anexo A · '+(input.contractCode || input.projectName));
  const groups=new Map<string,CustomerMaterialRow[]>();
  for(const row of input.rows){
    const key=row.necessaryDate?.slice(0,7)||'';
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(row);
  }
  const qty=(row:CustomerMaterialRow)=>formatMaterialQuantity(row.item.quantity,row.item.unit);
  const use=(row:CustomerMaterialRow)=>row.necessaryDate?formatDateBR(addDaysISO(row.necessaryDate,row.item.leadDays)):'A definir';
  const risk=(row:CustomerMaterialRow)=>row.item.status!=='Entregue' &&
    (!row.item.promisedDate || !row.necessaryDate || row.item.promisedDate>=row.necessaryDate || row.status==='Atrasado');
  const detail=[input.companyName,input.projectName,formatDateBR(input.date)].join('   /   ');
  if(!groups.size)r.page('Cronograma de compras','Sem materiais vinculados.');
  for(const month of [...groups.keys()].sort((a,b)=>(a||'9999').localeCompare(b||'9999'))){
    const rows=groups.get(month)!;
    const label=month?formatMonthLabelBR(month):'Sem data definida';
    r.page(label+'   /   Entregas na obra',detail);
    if(month){
      const first=new Date(month+'-01T00:00:00Z');
      const offset=(first.getUTCDay()+6)%7;
      first.setUTCMonth(first.getUTCMonth()+1,0);
      const days=first.getUTCDate(), h=312/Math.ceil((offset+days)/7);
      const y=r.y;
      ['SEG','TER','QUA','QUI','SEX','SÁB','DOM'].forEach((s,i)=>{
        r.box(40+i*74,y,71,23,palette.green);r.text(46+i*74,y+16,s,9,true,palette.white);
      });
      for(let d=1;d<=days;d++){
        const i=offset+d-1,x=40+i%7*74,top=y+26+Math.floor(i/7)*h;
        const list=rows.filter(a=>Number(a.necessaryDate?.slice(-2))===d);
        const color=list.length?palette.white:palette.ink;
        r.box(x,top,71,h-3,list.length?(list.some(risk)?palette.rust:palette.green):palette.paper);
        r.text(x+5,top+16,String(d),14,true,color);
        if(list.length){
          const name=list[0].item.description;
          r.text(x+5,top+30,list.length>1?list.length+' entregas':name.length>14?name.slice(0,13)+'…':name,9,true,color,61);
          r.text(x+5,top+43,list.length>1?'Ver lista':qty(list[0]),10,true,color,61);
        }
      }
      r.y+=357;
      r.p('Dias destacados = prazo de chegada. Verde indica entrega realizada ou prevista com folga. Laranja indica ausência de confirmação, atraso ou previsão sem folga.');
    }
    r.table(['Entrega até','Material','Quantidade','Prevista','Uso na obra'],rows.map(a=>[formatDateBR(a.necessaryDate),a.item.description,qty(a),formatDateBR(a.item.promisedDate),use(a)]),[15,37,18,15,15]);
    const urgent=rows.filter(risk);
    if(urgent.length)r.note('Atenção a '+urgent.length+' entrega(s)', 'Confirmar com o fornecedor e avisar a coordenação sobre qualquer alteração antes da mobilização da equipe.');
    rows.forEach((row,i)=>{
      const {item,stage,necessaryDate,status}=row;
      if(i%2===0)r.page(label+'   /   Impacto na execução',detail);
      r.room(273);
      const col=risk(row)?palette.rust:palette.green,y=r.y;
      r.box(40,y,515,84,palette.paper);r.box(40,y,92,84,col);r.box(450,y,105,84,palette.soft);
      r.text(50,y+17,'ENTREGA ATÉ',8,true,palette.white);
      r.text(50,y+49,necessaryDate?.slice(-2)||'—',27,true,palette.white);
      r.text(50,y+69,label,10,true,palette.white,74);
      r.text(143,y+23,item.description.length>36?item.description.slice(0,35)+'…':item.description,14,true,palette.green,300);
      r.text(143,y+44,(stage?stage.wbsCode+' · '+stage.name:'Etapa a definir')+'   /   Uso em '+use(row),10,true,palette.ink,300);
      r.text(143,y+65,status+'   /   '+(item.deliveredDate?'Recebido em '+formatDateBR(item.deliveredDate):'Fornecedor · '+formatDateBR(item.promisedDate)),10,true,col,300);
      r.text(461,y+27,'QUANTIDADE',9,true,palette.green);
      r.text(461,y+58,qty(row),21,true,palette.green,87);r.y+=105;
      const delay=necessaryDate&&item.promisedDate?diffDaysISO(item.promisedDate,necessaryDate):null;
      const impact=item.status==='Entregue'?'Entrega registrada. Conferir o aceite antes do uso.':
        !stage?'Vincular a uma etapa para calcular o prazo.':
        (row.critical?'Etapa no caminho crítico. Um atraso pode afetar a conclusão da obra. ':'A falta do material pode impedir o início de '+stage.name+'. ')+
        (delay===null?'Confirmar as datas.':delay>0?'Previsão '+delay+' dia(s) após o limite.':delay===0?'Entrega prevista no limite.':'Folga prevista de '+(-delay)+' dia(s).');
      r.table(['Planejamento','Conferência e providências'],[
        ['Descrição',item.description+(item.notes?' · '+item.notes:'')],
        ['Uso', (stage?stage.wbsCode+' · '+stage.name+' · '+(stage.deliverable||stage.phase||''):'A definir')+' · Antecedência de '+item.leadDays+' dia(s).'],
        ['Impacto',impact],['Responsável',(item.clientContact||'A confirmar')+' · '+(risk(row)?'Confirmar o prazo e reprogramar a equipe se necessário.':'Conferir quantidade e especificação.')]], [23,77]);
    });
  }
  return r.bytes();
}
