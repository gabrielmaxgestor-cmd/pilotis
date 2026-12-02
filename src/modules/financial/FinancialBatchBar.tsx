import { useState } from 'react';
import { ActingAs, Button, Input } from '../../components/ui/PilotisUI';
import { formatBRL, planningTodayISO } from '../../domain';
import { useActor } from '../../hooks/useActor';
import { settleFinancialBatch, type FinancialSettlementTarget } from '../../services/pilotisService';

export type SettlementChoice = FinancialSettlementTarget & { label: string; amount: number };
export function FinancialBatchBar({ uid, choices, selected, onChange, method, remember }: {
  uid: string; choices: SettlementChoice[]; selected: FinancialSettlementTarget[]; onChange: (rows: FinancialSettlementTarget[]) => void;
  method: string; remember: (method: string) => void;
}) {
  const actor = useActor();
  const [date, setDate] = useState(planningTodayISO());
  const [payment, setPayment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const rows = choices.filter((row) => selected.some((item) => item.id === row.id && item.kind === row.kind));
  return <section aria-label="Baixa em lote" className="grid gap-3 rounded-lg border border-[#E4E1DA] bg-white p-3">
    <label className="text-sm"><input type="checkbox" disabled={saving || !choices.length} checked={!!rows.length && rows.length === Math.min(10, choices.length)}
      onChange={(event) => onChange(event.target.checked ? choices.slice(0, 10).map(({ kind, id }) => ({ kind, id })) : [])} /> Selecionar até 10 registros deste filtro</label>
    {!!rows.length && <form className="grid gap-3" onSubmit={async (event) => {
      event.preventDefault(); if (saving) return;
      setSaving(true); setError('');
      try {
        await settleFinancialBatch(uid, actor, rows.map(({ kind, id }) => ({ kind, id })), date, payment || method);
        remember(payment || method); setPayment(''); onChange([]);
      } catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível dar baixa. Nenhum item do lote foi gravado.'); }
      finally { setSaving(false); }
    }}>
      <ul className="text-sm">{rows.map((row) => <li key={row.kind + row.id}>{row.label} · {formatBRL(row.amount)}</li>)}</ul>
      <p className="font-semibold">Total: {formatBRL(rows.reduce((sum, row) => sum + row.amount, 0))}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Data da baixa em lote" type="date" required max={planningTodayISO()} value={date} onChange={(event) => setDate(event.target.value)} />
        <Input label="Forma da baixa em lote" required maxLength={60} value={payment || method} onChange={(event) => setPayment(event.target.value)} />
      </div>
      <ActingAs />
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <Button type="submit" disabled={saving}>{saving ? 'Registrando…' : 'Confirmar baixa de ' + rows.length}</Button>
    </form>}
  </section>;
}
