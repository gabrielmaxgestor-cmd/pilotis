import { useState } from 'react';
import { ActingAs, Button, Input, Modal } from './PilotisUI';
import { useActor } from '../../hooks/useActor';
import { correctReceipt } from '../../services/pilotisService';
import { planningTodayISO } from '../../domain/pilotisAdapters';
import type { InvoiceReceipt } from '../../domain/complianceWorkflows';

export function ReceiptCorrectionDialog({ uid, receipt, onClose }: { uid: string; receipt: InvoiceReceipt; onClose: () => void }) {
  const actor = useActor();
  const [date, setDate] = useState(receipt.date);
  const [amount, setAmount] = useState(String(receipt.amount));
  const [dueDate, setDueDate] = useState(receipt.dueDate || receipt.date);
  const [method, setMethod] = useState(receipt.paymentMethod || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  return <Modal open onClose={() => { if (!saving) onClose(); }} title="Corrigir recebimento">
    <form className="grid gap-3" onSubmit={async (event) => {
      event.preventDefault(); if (saving) return;
      setSaving(true); setError('');
      try {
        await correctReceipt(uid, actor, receipt.target, { date, amount: Number(amount), dueDate, ...(method.trim() ? { paymentMethod: method.trim() } : {}) });
        onClose();
      } catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível corrigir.'); }
      finally { setSaving(false); }
    }}>
      <p className="text-sm">{receipt.description}</p>
      <p className="text-xs text-[#5B6472]">A correção atualiza a parcela e o lançamento vinculados. A nota fiscal acompanha o mesmo recebimento.</p>
      <Input label="Data do recebimento" type="date" required max={planningTodayISO()} value={date} onChange={(event) => setDate(event.target.value)} />
      <Input label="Valor recebido (R$)" type="number" required min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
      <Input label="Vencimento" type="date" required value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
      <Input label="Forma do recebimento" maxLength={60} value={method} onChange={(event) => setMethod(event.target.value)} />
      <ActingAs />{error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Button type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Confirmar correção'}</Button>
    </form>
  </Modal>;
}
