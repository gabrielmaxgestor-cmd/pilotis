import { useMemo } from 'react';
import { Button, PageHeader, StatusBadge } from '../components/ui/PilotisUI';
import type { AgendaTarget } from '../domain/agenda';
import { addDaysISO, formatDateBR } from '../domain/formatters';
import { planningTodayISO } from '../domain/pilotisAdapters';
import { buildTodayList, TODAY_DUE_DAYS } from '../domain/today';
import type { PilotisDataState } from '../types/pilotis';

export function TodayView({ data, companyEmail, loading = false, loadFailed = false, onOpen }: {
  data: PilotisDataState;
  companyEmail?: string | null;
  loading?: boolean;
  loadFailed?: boolean;
  onOpen: (target: AgendaTarget) => void;
}) {
  const day = planningTodayISO();
  const items = useMemo(() => loading || loadFailed ? [] : buildTodayList(data, day), [data, day, loading, loadFailed]);
  return <div className="grid min-w-0 gap-5">
    <PageHeader title="Hoje" companyEmail={companyEmail}
      subtitle={formatDateBR(day) + ' · Vencimentos até ' + formatDateBR(addDaysISO(day, TODAY_DUE_DAYS))} />

    <section aria-labelledby="today-pending-title" className="grid min-w-0 gap-3 rounded-xl border border-[#E4E1DA] bg-white p-4 sm:p-5">
      <h2 className="text-base font-semibold text-[#14181F]" id="today-pending-title">Pendências por urgência</h2>
      {loadFailed ? <div role="alert" className="grid justify-items-start gap-2 text-sm text-[#B42318]">
        <p>Não foi possível carregar as pendências.</p>
        <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>Tentar novamente</Button>
      </div> : loading ? <p role="status" className="text-sm text-[#424D5D]">Carregando pendências…</p> :
        items.length ? <ol className="divide-y divide-[#E4E1DA]">
          {items.map((item) => <li key={item.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
            <div className="grid min-w-0 flex-1 basis-52 gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge label={item.status} tone={item.urgency === 0 ? 'bad' : item.urgency < 3 ? 'warn' : 'neutral'} />
                <span className="text-xs font-semibold text-[#424D5D]">{item.category}</span>
              </div>
              <p className="break-words text-sm font-semibold text-[#14181F]">{item.title}</p>
              {(item.context || (item.date && item.category !== 'Caixa projetado')) && <p className="break-words text-xs text-[#424D5D]">
                {[item.context, item.date && item.category !== 'Caixa projetado' ? formatDateBR(item.date) : ''].filter(Boolean).join(' · ')}
              </p>}
            </div>
            <Button size="sm" variant="secondary" className="min-h-[44px]" aria-label={item.action + ' · ' + item.title}
              onClick={() => onOpen(item.target)}>{item.action}</Button>
          </li>)}
        </ol> : <p className="text-sm text-[#424D5D]">Nenhuma pendência nos registros atuais.</p>}
    </section>
  </div>;
}
