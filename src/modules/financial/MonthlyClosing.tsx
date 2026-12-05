import { useMemo, useState } from 'react';
import { addDaysISO, addMonthsISO, calculateTeamPayroll, formatBRL, formatDateBR, isValidISODate } from '../../domain';
import { monthlyClosing } from '../../domain/monthlyFinance';
import { pendingPayroll } from '../../domain/teamPlanning';
import { useActor } from '../../hooks/useActor';
import { generateDebtPayables, submitTeamPayroll } from '../../services/pilotisService';
import { Button, KpiCard } from '../../components/ui/PilotisUI';
import type { PilotisDataState } from '../../types/pilotis';

const panel = 'grid gap-4 rounded-xl border border-[#E4E1DA] bg-white p-5';
type Props = { data: PilotisDataState; today: string };

function MonthPicker({ month, onChange }: { month: string; onChange: (value: string) => void }) {
  return <label className="grid w-fit gap-1 text-sm font-medium">Mês de referência
    <input type="month" className="rounded-lg border p-2" value={month} onChange={(event) => {
      if (isValidISODate(event.target.value + '-01')) onChange(event.target.value);
    }} />
  </label>;
}

export function MonthlyClosing({ data, today }: Props) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const close = useMemo(() => monthlyClosing(data.transactions, month), [data.transactions, month]);
  const metrics = [['Saldo inicial', close.opening, 'Acumulado até o mês anterior'],
    ['Receitas recebidas', close.income, 'Por data de recebimento'], ['Despesas pagas', close.expenses, 'Por data de pagamento'],
    ['Créditos de empréstimos', close.loans, 'Capital recebido no mês'], ['Saldo final', close.closing, 'Após as movimentações realizadas']] as const;
  return <section className={panel}>
    <h2 className="text-lg font-semibold">Fechamento de caixa · {close.label}</h2>
    <MonthPicker month={month} onChange={setMonth} />
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">{metrics.map(([label, amount, subtext]) =>
      <KpiCard key={label} label={label} value={formatBRL(amount)} subtext={subtext} />)}</div>
    {!close.rows.length ? <p>Sem movimentação realizada neste mês.</p> :
      <ul className="divide-y">{close.rows.map((row) => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
        <span>{formatDateBR(row.date)} · {row.description}<small className="block">{row.projectName || row.projectId} · {row.category}</small></span>
        <strong>{row.entryKind === 'expense' ? '−' : '+'}{formatBRL(row.amount)}</strong>
      </li>)}</ul>}
  </section>;
}

export function PlannedPayables({ data, today, uid }: Props & { uid: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const actor = useActor();
  const payroll = useMemo(() => calculateTeamPayroll(data, month), [data, month]);
  const { posted, lines } = pendingPayroll(payroll.lines, data.transactions, month);
  const legacy = data.debts.filter((debt) => debt.status !== 'Quitada' && debt.remainingInstallments && debt.nextDueDate &&
    !data.transactions.some((row) => row.entryKind === 'expense' && row.debtId === debt.id));
  const dueDate = due || addDaysISO(addMonthsISO(month + '-01', 1), -1);
  async function confirm(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFeedback('');
    try { await action(); setFeedback('Contas registradas no Financeiro.'); }
    catch (error) { setFeedback(error instanceof Error ? error.message : 'Não foi possível registrar as contas.'); }
    finally { setBusy(false); }
  }
  return <section className={panel}>
    <h2 className="text-base font-semibold">Despesas de pessoal</h2>
    <MonthPicker month={month} onChange={(value) => { setMonth(value); setDue(''); setFeedback(''); }} />
    {lines.length ? <>
      {!payroll.configured && <p className="text-sm">Encargos não configurados. A previsão inclui o salário-base cadastrado.</p>}
      <ul className="divide-y">{lines.map((line) => <li key={[line.employeeId, line.projectId, line.vacation].join('/')} className="flex justify-between gap-2 py-2 text-sm">
        <span>{line.employeeName} · {line.projectName}</span><strong>{formatBRL(line.amount)}</strong>
      </li>)}</ul>
      <div className="flex flex-wrap items-end gap-3"><label className="grid text-sm">Vencimento da folha
        <input type="date" className="rounded-lg border p-2" value={dueDate} onChange={(event) => setDue(event.target.value)} /></label>
        <Button disabled={busy} onClick={() => void confirm(() => submitTeamPayroll(uid, actor, data, month, dueDate))}>Confirmar contas da folha</Button>
      </div>
    </> : <p className="text-sm">{posted.length ? 'Folha lançada nas contas a pagar desta competência.' : 'Nenhum salário previsto para esta competência.'}</p>}
    {legacy.map((debt) => <div key={debt.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
      <span>{debt.creditor} · {debt.remainingInstallments} parcelas · {formatBRL(debt.principalBalance)}</span>
      <Button variant="secondary" disabled={busy} onClick={() => void confirm(() => generateDebtPayables(uid, actor, debt.id))}>Gerar contas da dívida</Button>
    </div>)}
    {feedback && <p role="status" className="text-sm">{feedback}</p>}
  </section>;
}
