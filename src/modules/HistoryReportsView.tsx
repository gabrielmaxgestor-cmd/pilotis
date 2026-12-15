import { useMemo, useState } from 'react';
import { Button, PageHeader, Tabs } from '../components/ui/PilotisUI';
import { DataList } from '../components/ui/DataList';
import { useViewTab } from '../hooks/useViewUrl';
import { reportFunnel, reportProjectHistory } from '../domain/historyReports';
import { funnelHistoryTables, historyCell, projectMarginTable, typeMarginTable } from '../domain/historyReportTables';
import { formatDateBR } from '../domain/formatters';
import { planningTodayISO } from '../domain/pilotisAdapters';
import type { PilotisDataState } from '../types/pilotis';

const tabs = ['Margens por obra', 'Margens por tipo', 'Funil'];
const descriptions = {
  'Margens por obra': 'Custos e margens seguem o DRE de cada obra. O realizado usa recebimentos e despesas pagas.',
  'Margens por tipo': 'Médias aritméticas das margens por obra. A dispersão é o desvio padrão amostral em pontos percentuais.',
  Funil: 'Conversão sobre orçamentos ganhos e perdidos. O tempo médio considera ganhos com data de criação e fechamento. A origem é ordenada pelo resultado real das obras encerradas.',
};
const filenames = { 'Margens por obra': 'margens-por-obra', 'Margens por tipo': 'margens-por-tipo', Funil: 'funil' };

export function HistoryReportsView({ data, companyEmail, loadState = 'ready' }: {
  data: PilotisDataState; companyEmail?: string | null; loadState?: 'loading' | 'failed' | 'ready';
}) {
  const [tab, setTab] = useViewTab('reports', tabs);
  const active = tab as keyof typeof descriptions;
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const history = useMemo(() => loadState === 'ready' ? reportProjectHistory(data) : [],
    [data.projects, data.quotes, data.clients, data.transactions, data.stages, data.projectClosures, loadState]);
  const tables = useMemo(() => active === 'Margens por obra' ? [projectMarginTable(history)]
    : active === 'Margens por tipo' ? [typeMarginTable(history)]
    : funnelHistoryTables(reportFunnel(data.quotes, data.projects, history)), [active, data.quotes, data.projects, history]);

  async function download(type: 'pdf' | 'xlsx') {
    if (exporting || loadState !== 'ready') return;
    setExporting(true); setError('');
    try {
      const { downloadHistoryWorkbook } = await import('../utils/historyReportFiles');
      const date = planningTodayISO();
      const filename = 'pilotis-' + filenames[active] + '-' + date + '.' + type;
      if (type === 'xlsx') await downloadHistoryWorkbook(filename, active, formatDateBR(date), descriptions[active], tables);
      else {
        const { marginsPdf, funnelPdf } = await import('../domain/managementPdf');
        const pdf = active === 'Funil' ? funnelPdf(data,formatDateBR(date)) : marginsPdf(data,active === 'Margens por tipo',formatDateBR(date));
        const url = URL.createObjectURL(new Blob([new Uint8Array(pdf).buffer], { type: 'application/pdf' }));
        const link = document.createElement('a');
        link.href = url; link.download = filename;
        document.body.append(link); link.click(); link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
    } catch { setError('Não foi possível gerar o arquivo. Tente novamente.'); }
    finally { setExporting(false); }
  }

  return <div className="grid min-w-0 gap-5">
    <PageHeader title="Relatórios" subtitle="Margens, custos e desempenho comercial" companyEmail={companyEmail} />
    <Tabs items={tabs} active={tab} onChange={setTab} />
    {loadState === 'loading' ? <p role="status" className="text-sm">Carregando histórico…</p>
      : loadState === 'failed' ? <p role="alert" className="text-sm text-[#B42318]">Não foi possível carregar o histórico. Recarregue a página.</p> :
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="max-w-prose text-sm text-[#424D5D]">{descriptions[active]}</p>
            <div className="flex flex-wrap gap-2" aria-label="Exportar relatório">
              <Button variant="secondary" size="sm" disabled={exporting} onClick={() => void download('pdf')}>Exportar PDF</Button>
              <Button variant="secondary" size="sm" disabled={exporting} onClick={() => void download('xlsx')}>Exportar planilha</Button>
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
          {tables.map((table) => <section key={table.name} className="grid min-w-0 gap-3 rounded-xl border border-[#E4E1DA] bg-white p-4">
            <h2 className="text-base font-semibold">{table.name}</h2>
            <DataList caption={table.name} keyboardScroll rows={table.rows} keyExtractor={(row, index) => String(row[0]) + '-' + index}
              emptyTitle="Sem dados" columns={table.columns.map((column, index) => ({
                key: column.label, header: column.label, numeric: Boolean(column.format),
                render: (row) => <span className="break-words">{historyCell(row[index], column.format)}</span>,
              }))} />
          </section>)}
        </>}
  </div>;
}
