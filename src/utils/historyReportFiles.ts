import type { HistoryTable } from '../domain/historyReportTables';
import { historyCell } from '../domain/historyReportTables';
import { createPdfDocument, pdfText } from '../domain/pdfDocument';
import { accountingWorkbookSheets } from './accountingPackageFiles';

function wrap(text: string) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/).flatMap((word) => word.match(/.{1,87}/gu) ?? [])) {
    const next = line ? line + ' ' + word : word;
    if (next.length > 87) { lines.push(line); line = word; }
    else line = next;
  }
  return [...lines, line];
}

export function createHistoryReportPdf(title: string, company: string, date: string, note: string, tables: HistoryTable[]) {
  const lines = [
    ...wrap(note), '',
    ...tables.flatMap((table) => [
      ...wrap(table.name), '',
      ...(table.rows.length ? table.rows.flatMap((row) => [
        ...row.flatMap((cell, i) => wrap(table.columns[i].label + ' · ' + historyCell(cell, table.columns[i].format))), '',
      ]) : ['Sem dados', '']),
    ]),
  ];
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Lang (pt-BR) >>', '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  const pages: string[] = [];
  const pageCount = Math.ceil(lines.length / 46);
  const text = (line: string) => '<' + pdfText(line, true) + '> Tj T*';
  for (let i = 0; i < pageCount; i++) {
    const page = objects.length + 1;
    pages.push(page + ' 0 R');
    const header = [company.slice(0, 90), title, date + ' · ' + (i + 1) + '/' + pageCount];
    const stream = '0.12 0.23 0.37 rg 0 826 595 16 re f\nBT /F2 12 Tf 16 TL 40 797 Td\n' +
      header.map(text).join('\n') + '\nET\nBT /F1 9 Tf 14 TL 40 734 Td\n' +
      lines.slice(i * 46, (i + 1) * 46).map(text).join('\n') + '\nET\n';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (page + 1) + ' 0 R >>',
      '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
  }
  objects[1] = '<< /Type /Pages /Kids [' + pages.join(' ') + '] /Count ' + pages.length + ' >>';
  return createPdfDocument(objects);
}

export async function downloadHistoryWorkbook(filename: string, title: string, date: string, note: string, tables: HistoryTable[]) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const sheets = accountingWorkbookSheets(tables.map((table) => ({
    title: table.name, fileName: '', count: table.rows.length, headers: table.columns.map((column) => column.label),
    moneyColumns: table.columns.flatMap((column, i) => column.format === 'money' ? [i] : []),
    rows: table.rows.length ? table.rows.map((row) => row.map((value) => value ?? 'Sem dados')) :
      [['Sem dados', ...table.columns.slice(1).map(() => null)]],
  })));
  const info = accountingWorkbookSheets([{
    title: 'Resumo', fileName: '', headers: ['Relatório', 'Referência'], count: 1,
    rows: [[title, date], ['Critérios', note]],
  }]);
  await writeXlsxFile([...info, ...sheets]).toFile(filename);
}
