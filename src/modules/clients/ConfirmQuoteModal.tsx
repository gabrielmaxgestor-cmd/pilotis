import { useActor } from '../../hooks/useActor';
import { useEffect, useState } from 'react';
import { Button, Input, Modal, Note, ActingAs, Select } from '../../components/ui/PilotisUI';
import { gerarParcelas, validarDadosConfirmacaoOrcamento } from '../../domain/orcamentos';
import { missingQuoteConditions, quoteMargin, suggestedQuoteStart } from '../../domain/quoteWorkflow';
import { formatBRL, planningTodayISO } from '../../domain';
import { confirmQuoteAndGenerateProject, type ConfirmQuoteResult } from '../../services/pilotisService';
import type { Client, ProjectContractKind, Quote } from '../../types/pilotis';

export function ConfirmQuoteModal({ open, onClose, quote, clients, uid, onConfirmed }: {
  open: boolean; onClose: () => void; quote: Quote | null; clients: Client[]; uid: string;
  onConfirmed: (quoteId: string, result: ConfirmQuoteResult) => void;
}) {
  const actor = useActor();
  const [clientId, setClientId] = useState('');
  const [contractKind, setContractKind] = useState<ProjectContractKind>('Principal');
  const [total, setTotal] = useState('');
  const [expectedTotal, setExpectedTotal] = useState(0);
  const [down, setDown] = useState('');
  const [count, setCount] = useState('');
  const [startDate, setStartDate] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !quote) return;
    setClientId(quote.clientId || '');
    setContractKind(quote.type === 'Obra satélite' ? 'Satélite' : 'Principal');
    setTotal(String(quote.totalValue ?? ''));
    setExpectedTotal(quote.totalValue);
    setDown(String(quote.downPaymentPct ?? ''));
    setCount(String(quote.installmentsCount ?? ''));
    setStartDate(suggestedQuoteStart(quote, planningTodayISO()));
    setAdjusting(false);
    setError('');
  }, [open, quote]);

  const amount = Number(total);
  const downPct = down.trim() ? Number(down) : null;
  const installments = count.trim() ? Number(count) : null;
  const margin = quote ? quoteMargin({ ...quote, totalValue: amount }) : null;
  const candidate = quote ? { ...quote, clientId, totalValue: amount, downPaymentPct: downPct,
    installmentsCount: installments, pricingMarginPct: amount !== expectedTotal ? margin : quote.pricingMarginPct } : {};
  const pending = missingQuoteConditions(candidate);
  const validation = validarDadosConfirmacaoOrcamento({ clienteId: clientId, valorTotal: amount,
    entradaPct: downPct ?? NaN, nParcelas: installments ?? NaN, dataInicio: startDate,
    status: quote?.status || '', projectId: quote?.projectId });
  const issues = pending.length ? pending : validation.erros;
  const approved = quote?.status === 'Ganho';
  const clientName = clients.find((client) => client.id === clientId)?.name || quote?.clientName || 'Não informado';
  let payments: ReturnType<typeof gerarParcelas> = [];
  if (validation.valido) {
    try { payments = gerarParcelas(amount, downPct!, installments!, startDate).filter((item) => item.numero > 0); }
    catch { /* Validation below keeps invalid conditions from being submitted. */ }
  }
  const monthly = payments[0]?.valor;
  const last = payments.at(-1)?.valor;

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (!quote || submitting || issues.length) return;
    setSubmitting(true); setError('');
    try {
      const result = await confirmQuoteAndGenerateProject({ uid, actor, quoteId: quote.id, clientId,
        totalValue: amount, expectedTotalValue: expectedTotal, downPaymentPct: downPct!,
        installmentsCount: installments!, startDate: validation.dataInicioISO!, contractKind });
      onConfirmed(quote.id, result);
      onClose();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível confirmar. Tente novamente.'); }
    finally { setSubmitting(false); }
  }

  return <Modal open={open} onClose={onClose} title={quote ? 'Confirmar orçamento · ' + quote.code : 'Confirmar orçamento'} maxWidth="max-w-2xl">
    {quote && <form noValidate onSubmit={confirm} className="grid gap-4">
      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-[#F6F5F2] p-4 text-sm">
        <div><dt className="text-[#5B6472]">Cliente</dt><dd className="font-semibold">{clientName}</dd></div>
        <div><dt className="text-[#5B6472]">Valor</dt><dd className="font-semibold">{formatBRL(amount)}</dd></div>
        <div><dt className="text-[#5B6472]">Entrada</dt><dd>{downPct == null ? 'Não informada' : downPct + '% · ' + formatBRL(amount * downPct / 100)}</dd></div>
        <div><dt className="text-[#5B6472]">Parcelas</dt><dd>{installments || 'Não informadas'}</dd></div>
        <div><dt className="text-[#5B6472]">Parcela mensal</dt><dd>{monthly == null ? 'Sem dados' : formatBRL(monthly)}{last !== monthly && last != null ? ' (última ' + formatBRL(last) + ')' : ''}</dd></div>
        <div><dt className="text-[#5B6472]">Margem</dt><dd>{margin == null ? 'Não informada' : margin.toFixed(2).replace('.', ',') + '%'}</dd></div>
      </dl>
      <Input label="Data de início" type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
      <button type="button" className="justify-self-start text-sm font-semibold text-[#1F3A5F] underline"
        aria-expanded={adjusting} onClick={() => setAdjusting((value) => !value)}>Ajustar condições</button>
      {adjusting && <fieldset className="grid gap-3 rounded-lg border border-[#E4E1DA] p-3 sm:grid-cols-2">
        <legend className="px-1 text-sm font-semibold">Condições do orçamento</legend>
        {approved && <p className="text-sm sm:col-span-2">As condições aprovadas estão congeladas.</p>}
        <Select label="Cliente" value={clientId} disabled={approved} onChange={(event) => setClientId(event.target.value)}>
          <option value="">Selecione</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
        </Select>
        <Select label="Tipo de Obra / Contrato" value={contractKind} onChange={(event) => setContractKind(event.target.value as ProjectContractKind)}>
          <option value="Principal">Obra Principal</option><option value="Satélite">Obra Satélite</option>
        </Select>
        <Input label="Valor fechado (R$)" type="number" min={0.01} step="0.01" disabled={approved} value={total} onChange={(event) => setTotal(event.target.value)} />
        <Input label="Entrada (%)" type="number" min={0} max={100} step="0.01" disabled={approved && quote.downPaymentPct != null} value={down} onChange={(event) => setDown(event.target.value)} />
        <Input label="Parcelas (1 a 36)" type="number" min={1} max={36} disabled={approved && quote.installmentsCount != null} value={count} onChange={(event) => setCount(event.target.value)} />
      </fieldset>}
      {issues.length > 0 && <Note variant="warning" title="Falta completar o orçamento">
        <ul className="list-disc pl-5">{issues.map((item) => <li key={item}>{item}</li>)}</ul>
        <p className="mt-2">Os custos e a margem podem ser completados no editor do orçamento.</p>
      </Note>}
      {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
      <ActingAs />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" disabled={submitting} onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={submitting || issues.length > 0}>{submitting ? 'Confirmando…' : 'Confirmar'}</Button>
      </div>
    </form>}
  </Modal>;
}
