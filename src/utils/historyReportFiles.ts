import type { HistoryTable } from '../domain/historyReportTables';
import { historyCell } from '../domain/historyReportTables';
import { createBrandedTextPdf } from '../domain/brandedPdf';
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
  return createBrandedTextPdf(title, date, [...wrap(company), '', ...lines]);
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
