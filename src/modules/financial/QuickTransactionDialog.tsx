import { useState } from 'react';
import { ActingAs, Button, Input, Modal, Select } from '../../components/ui/PilotisUI';
import { useActor } from '../../hooks/useActor';
import { suggestExpenseCategory, type FinancialDefaults } from '../../hooks/useFinancialDefaults';
import { formatBRL, planningTodayISO } from '../../domain';
import { recordFinancialTransaction } from '../../services/pilotisService';
import type { FinancialTransaction, InvoiceStatus, PilotisDataState, TransactionKind } from '../../types/pilotis';

export function QuickTransactionDialog({ uid, data, defaults, history, remember, onClose }: {
  uid: string; data: PilotisDataState; defaults: FinancialDefaults; history: FinancialTransaction[];
  remember: (values: FinancialDefaults) => void; onClose: () => void;
}) {
  const actor = useActor();
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState(defaults.projectId || '');
  const [method, setMethod] = useState(defaults.paymentMethod || '');
  const [kind, setKind] = useState<TransactionKind>('expense');
  const [creditor, setCreditor] = useState(defaults.creditor || '');
  const [details, setDetails] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [date, setDate] = useState(planningTodayISO());
  const [dueDate, setDueDate] = useState(planningTodayISO());
  const [forecast, setForecast] = useState(false);
  const [invoice, setInvoice] = useState<InvoiceStatus>('Não se aplica');
  const [receipt, setReceipt] = useState<File>();
  const [receiptRef, setReceiptRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const suggested = kind === 'expense' ? suggestExpenseCategory(description, history) || 'Outros' : kind === 'income' ? 'Receita de obra' : 'Empréstimo';
  const chosenCategory = category || suggested;
  return <Modal open title="Lançamento rápido" onClose={() => { if (!saving) onClose(); }}>
    <form className="grid gap-3" onSubmit={async (event) => {
      event.preventDefault(); if (saving) return;
      const value = Number(amount);
      const resolvedMethod = method.trim() || defaults.paymentMethod || '';
      if (!description.trim() || !Number.isFinite(value) || value <= 0 || !projectId || !resolvedMethod || kind === 'loan' && !creditor.trim()) {
        setError('Confira valor, descrição, obra, forma de pagamento e, no empréstimo, credor.'); return;
      }
      if ((kind === 'loan' || !forecast) && date > planningTodayISO()) { setError('A data efetiva deve ser até hoje.'); return; }
      setSaving(true); setError('');
      try {
        await recordFinancialTransaction(uid, actor, {
          date, dueDate, description: description.trim(), amount: value, projectId,
          projectName: projectId === 'Empresa' ? 'Empresa' : data.projects.find((row) => row.id === projectId)?.name || '',
          entryKind: kind, category: chosenCategory, isForecast: kind !== 'loan' && forecast,
          status: kind === 'loan' ? 'Não é receita' : forecast ? 'A vencer' : kind === 'income' ? 'Recebido' : 'Pago',
          paymentMethod: resolvedMethod, invoiceStatus: kind === 'loan' ? 'Não se aplica' : invoice,
          receiptRef, installmentLabel: '', quoteId: '', debtId: '', source: 'manual',
        }, receipt, kind === 'loan' ? { creditor: creditor.trim(), debtType: 'Empréstimo bancário' } : undefined);
        remember({ paymentMethod: resolvedMethod, projectId, ...(kind === 'loan' ? { creditor: creditor.trim() } : {}) });
        onClose();
      } catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível salvar.'); }
      finally { setSaving(false); }
    }}>
      <Input label="Valor (R$)" autoFocus type="number" required min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
      <Input label="Descrição" required maxLength={200} value={description} onChange={(event) => { setDescription(event.target.value); setCategory(null); }} />
      <Select label="Obra ou centro de custo" required value={projectId} onChange={(event) => setProjectId(event.target.value)}>
        <option value="">Selecione</option><option value="Empresa">Empresa</option>
        {data.projects.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
      </Select>
      <p className="text-xs text-[#5B6472]">Data: {date.split('-').reverse().join('/')} · Forma: {method.trim() || defaults.paymentMethod || 'Escolha abaixo'} · Categoria sugerida: {chosenCategory}</p>
      {(!defaults.paymentMethod || details) && <Input label="Forma de pagamento" required={!defaults.paymentMethod} placeholder={defaults.paymentMethod} maxLength={60} value={method} onChange={(event) => setMethod(event.target.value)} />}
      <Select label="Tipo" value={kind} onChange={(event) => { const next = event.target.value as TransactionKind; setKind(next); setCategory(null); setInvoice(next === 'income' ? 'A emitir' : 'Não se aplica'); }}>
        <option value="expense">Despesa</option><option value="income">Receita</option><option value="loan">Empréstimo</option>
      </Select>
      {kind === 'loan' && <Input label="Credor" required maxLength={140} value={creditor} onChange={(event) => setCreditor(event.target.value)} />}
      <button type="button" className="justify-self-start text-sm underline" aria-expanded={details} onClick={() => setDetails(!details)}>Mais detalhes</button>
      {details && <div className="grid gap-3 rounded-lg border p-3">
        <Input label="Data" type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
        <Input label="Vencimento" type="date" required value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
        {kind !== 'loan' && <label><input type="checkbox" checked={forecast} onChange={(event) => setForecast(event.target.checked)} /> Lançamento previsto</label>}
        <Input label="Categoria" required maxLength={80} value={chosenCategory} onChange={(event) => setCategory(event.target.value)} />
        <Select label="Nota fiscal" value={invoice} onChange={(event) => setInvoice(event.target.value as InvoiceStatus)}>
          <option>A emitir</option><option>Emitida</option><option>Não emitida</option><option>Não se aplica</option>
        </Select>
        <Input label="Comprovante (referência ou NSU)" maxLength={160} value={receiptRef} onChange={(event) => setReceiptRef(event.target.value)} />
        <Input label="Arquivo do comprovante" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(event) => setReceipt(event.target.files?.[0])} />
      </div>}
      <ActingAs />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Button type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Confirmar lançamento' + (amount ? ' · ' + formatBRL(Number(amount)) : '')}</Button>
    </form>
  </Modal>;
}
