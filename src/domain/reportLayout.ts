import { createPdfDocument, pdfText } from './pdfDocument.ts';
import { pdfGreen as green, placePdfLogo } from './brandedPdf.ts';
import { pdfLogoObject } from './pilotisPdfLogo.ts';

export const palette = { green, mint: '.61 .79 .67', soft: '.91 .95 .93', paper: '.96 .956 .94',
  rust: '.53 .26 .13', white: '1 1 1', ink: '.09 .16 .13', line: '.78 .85 .8' };
const { mint, soft, paper, rust, white, ink, line } = palette;
const clean = (s: string) => String(s ?? '').normalize('NFC').replace(/−/g, '-').replace(/\s+/g, ' ').trim();
function width(s: string, size: number) {
  let units = 0;
  for (const ch of s) units += " .,:;!ijIl'|".includes(ch) ? .34 : 'MW@%mw&'.includes(ch) ? .99 :
    /[A-ZÀ-Þ]/.test(ch) ? .79 : .62;
  return units * size;
}
function wrap(s: string, max: number, size: number) {
  const lines: string[] = [];
  let row = '';
  for (const word of clean(s).split(' ')) {
    if (row && width(row + ' ' + word, size) > max) { lines.push(row); row = ''; }
    if (row) row += ' ';
    for (const ch of word) {
      if (width(row + ch, size) > max) { lines.push(row); row = ''; }
      row += ch;
    }
  }
  return [...lines, row];
}

export class Report {
  private pages: string[][] = [];
  private ops: string[] = [];
  private images: string[] = [];
  private title = '';
  y = 0;
  constructor(private area: string, private ref: string, private strict = false) {}
  box(x: number, y: number, w: number, h: number, color: string) {
    this.ops.push([color, 'rg', x, 842-y-h, w, h, 're f'].join(' '));
  }
  text(x: number, y: number, s: string, size = 10, bold = false, color = ink, max = 555-x) {
    const value = clean(s);
    const scale = Math.min(100, 100*max/Math.max(1,width(value,size)));
    this.ops.push('BT '+color+' rg /'+(bold?'F2':'F1')+' '+size+' Tf '+scale.toFixed(2)+' Tz '+x+' '+(842-y)+' Td <'+pdfText(value,!this.strict)+'> Tj ET');
  }
  page(title: string, detail = '') {
    this.title = title;
    this.ops = [placePdfLogo(40,766), green+' RG'];
    this.pages.push(this.ops);
    this.box(0,0,595,5,green);
    this.text(111,44,'PILOTIS',15,true,green);
    this.text(111,61,'Soluções Construtivas',9);
    this.text(329,43,this.area.toUpperCase(),10,true,green);
    this.text(329,62,this.ref,9);
    this.box(40,92,515,1,green);
    this.text(40,132,title,24,true,green);
    this.y=158;
    if (detail) this.p(detail);
  }
  room(h: number) {
    if (this.y+h>778) this.page(this.title,'Continuação');
  }
  p(value: string, bold=false) {
    for (const part of value.split(/\r?\n/)) {
      for(const s of wrap(part,515,10.5)){
        this.room(17); this.text(40,this.y,s,10.5,bold,bold?green:ink);this.y+=15;
      }
    }
    this.y+=9;
  }
  heading(name: string) {
    this.room(105);this.y+=16;this.text(40,this.y,name,13,true,green);
    this.box(40,this.y+9,515,1,line);this.y+=24;
  }
  metrics(items: string[][]) {
    this.room(72);const w=515/items.length;
    items.forEach(([k,v],i)=>{
      const x=40+i*w;this.box(x,this.y,w,60,green);
      if(i)this.box(x,this.y+10,.6,40,mint);
      this.text(x+11,this.y+20,k.toUpperCase(),8.5,true,mint,w-20);
      this.text(x+11,this.y+44,v,15,true,white,w-20);
    });this.y+=76;
  }
  note(title:string, value:string) {
    const lines=wrap(value,485,10);
    if(lines.length>24){ this.heading(title);this.p(value);return; }
    const h=34+lines.length*14;this.room(h+10);
    this.box(40,this.y,515,h,soft);this.box(40,this.y,3,h,green);
    this.text(53,this.y+18,title,10,true,green);
    lines.forEach((s,i)=>this.text(53,this.y+35+14*i,s));
    this.y+=h+15;
  }
  bar(label:string,ratio:number,display:string,color=green) {
    this.room(28);this.text(40,this.y+11,label,10,true,ink,134);
    this.box(182,this.y,255,14,paper);
    this.box(182,this.y,255*Math.min(1,Math.abs(ratio)||0),14,ratio<0?rust:color);
    this.text(447,this.y+11,display,11,true,ratio<0?rust:green);this.y+=30;
  }
  table(head:string[],rows:string[][],weights:number[]=head.map(()=>1),highlight=false) {
    const widths=weights.map(n=>515*n/weights.reduce((a,b)=>a+b,0));
    const paint=(cells:string[][],header:boolean,strong:boolean,even:boolean)=>{
      const h=13+12*Math.max(...cells.map(c=>c.length));
      this.box(40,this.y,515,h,header?green:strong?soft:even?paper:white);
      let x=40;
      cells.forEach((cell,j)=>{
        cell.forEach((s,i)=>this.text(x+6,this.y+16+i*12,s,header?8.6:9.5,header||strong,header?white:ink,widths[j]-12));
        x+=widths[j];
      });this.y+=h;
    };
    const labels=head.map((v,i)=>wrap(v,widths[i]-12,8.6));
    const header=()=>paint(labels,true,false,false);
    this.room(63+12*Math.max(...labels.map(a=>a.length)));header();
    if(!rows.length)rows=[['Sem registros', ...head.slice(1).map(()=> '—')]];
    rows.forEach((row,k)=>{
      const cells=row.map((v,i)=>wrap(v,widths[i]-12,9.5));
      while(cells.some(c=>c.length)){
        const needed=Math.min(40,Math.max(...cells.map(c=>c.length)));
        if(this.y+13+12*needed>778){this.page(this.title,'Continuação');header();}
        const take=Math.floor((778-this.y-13)/12);
        paint(cells.map(c=>c.splice(0,take)),false,highlight&&k===rows.length-1,k%2===1);
      }
    });
    this.box(40,this.y,515,.8,line);this.y+=19;
  }
  signatures() {
    this.room(185);this.p('Local e data  _______________________________________________');
    for(const [i,name] of ['Contratante','Contratada','Testemunha 1   /   Nome e CPF','Testemunha 2   /   Nome e CPF'].entries()){
      const x=40+i%2*272,y=this.y+48+Math.floor(i/2)*74;
      this.box(x,y,238,1,green);this.text(x,y+16,name,10,true,green);
    }
    this.y+=155;
  }
  jpeg(hex:string,w:number,h:number,channels:number,caption:string) {
    this.room(260);
    const stream=hex+'>\n';
    const id=this.images.push('<< /Type /XObject /Subtype /Image /Width '+w+' /Height '+h+
      ' /BitsPerComponent 8 /ColorSpace /'+(channels===1?'DeviceGray':'DeviceRGB')+
      ' /Filter [/ASCIIHexDecode /DCTDecode] /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
    const scale=Math.min(515/w,210/h);
    this.ops.push(['q',w*scale,0,0,h*scale,40+(515-w*scale)/2,842-this.y-h*scale,'cm /Im'+id,'Do Q'].join(' '));
    this.y+=h*scale+18;this.p(caption);
  }
  bytes() {
    const objects=['<< /Type /Catalog /Pages 2 0 R /Lang (pt-BR) >>','',
      ...['Helvetica','Helvetica-Bold'].map(font=>'<< /Type /Font /Subtype /Type1 /BaseFont /'+font+' /Encoding /WinAnsiEncoding >>'),
      pdfLogoObject,...this.images];
    const images=this.images.map((_,i)=>'/Im'+(i+1)+' '+(6+i)+' 0 R').join(' ');
    const ids=this.pages.map((ops,i)=>{
      this.ops=ops;this.box(40,791,515,1,green);this.text(40,810,this.area,9,true,green,380);
      this.text(502,810,(i+1)+' / '+this.pages.length,9,true,green);
      const stream=ops.join('\n')+'\n', id=objects.length+1;
      objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Logo 5 0 R '+images+' >> >> /Contents '+(id+1)+' 0 R >>',
        '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
      return id+' 0 R';
    });
    objects[1]='<< /Type /Pages /Kids ['+ids.join(' ')+'] /Count '+ids.length+' >>';
    return createPdfDocument(objects);
  }
}

export function savePdf(bytes:Uint8Array, name:string) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer],{type:'application/pdf'}));
  a.download=name+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
