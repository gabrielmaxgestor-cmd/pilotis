import { formatBRL, formatPercentBR, roundCents } from '../../domain/formatters';
import { MIN_PRICING_SAMPLE, suggestQuotePricing, type ProjectHistory } from '../../domain/historyReports';
import type { ProjectType } from '../../types/pilotis';

export function QuotePricingSuggestion({ history, type, margin, target, directCosts, loadState = 'ready' }: {
  history: ProjectHistory; type: ProjectType; margin: number | null; target?: number; directCosts: number;
  loadState?: 'loading' | 'failed' | 'ready';
}) {
  const { count, reference, targetWarning } = suggestQuotePricing(history, type, margin, target);
  return <section className="grid min-w-0 gap-2 rounded-lg border border-[#E4E1DA] bg-[#F6F5F2] p-3 text-sm">
    <h4 className="font-semibold">Sugestão de BDI e margem</h4>
    {loadState === 'loading' ? <p role="status">Carregando histórico de obras…</p>
      : loadState === 'failed' ? <p role="alert" className="text-[#B42318]">Histórico indisponível. Recarregue a página.</p>
      : !reference ? <>
        <p className="font-semibold text-[#424D5D]">Histórico insuficiente</p>
        <p className="text-[#424D5D]">{count} de {MIN_PRICING_SAMPLE} obras necessárias do tipo {type}, encerradas, com área e movimentos reais.</p>
      </> : <>
        <p className="text-[#424D5D]">Referência de {count} obras encerradas do tipo {type}, com área registrada e movimentos reais.</p>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div><dt>Custo real médio por m²</dt><dd className="font-semibold">{formatBRL(reference.totalPerArea)}/m²</dd></div>
          <div><dt>Margem real média</dt><dd className="font-semibold">{formatPercentBR(reference.historicalMargin)}</dd></div>
          <div><dt>BDI de referência</dt><dd className="font-semibold">{formatPercentBR(reference.bdiPct)}
            {reference.bdiPct !== null && directCosts > 0 && ' · ' + formatBRL(roundCents(directCosts * reference.bdiPct / 100))}</dd></div>
        </dl>
        <details>
          <summary className="cursor-pointer font-semibold focus-visible:ring-2 focus-visible:ring-[#1F3A5F]">Custo médio por categoria</summary>
          <dl className="mt-2 grid gap-1.5">{reference.categories.map((item) => <div key={item.key} className="flex flex-wrap justify-between gap-2">
            <dt>{item.label}</dt><dd className="font-semibold">{formatBRL(item.averageCost)} · {formatBRL(item.perArea)}/m²</dd>
          </div>)}</dl>
        </details>
        <p className="text-xs text-[#424D5D]">O BDI de referência compara os custos indiretos do DRE aos custos diretos. Margem e tributos são apresentados à parte. A sugestão é apenas para consulta.</p>
        {reference.belowHistory && <p role="status" className="font-semibold text-[#8A5200]">Margem abaixo da média histórica.</p>}
      </>}
    {targetWarning && <p role="status" className="font-semibold text-[#8A5200]">Margem abaixo da meta da empresa ({formatPercentBR(target)}).</p>}
  </section>;
}
