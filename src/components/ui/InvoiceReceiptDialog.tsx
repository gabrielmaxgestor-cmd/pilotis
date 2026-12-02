import { useActor } from '../../hooks/useActor';
import { ReceiptCorrectionDialog } from './ReceiptCorrectionDialog';
import { useState } from 'react';
import { AlertNote, Button, Modal, ActingAs, StatusBadge } from './PilotisUI';
import { COMPLIANCE_FILE_ACCEPT } from '../../domain/complianceAttachments';
import type { InvoiceReceipt } from '../../domain/complianceWorkflows';
import { formatBRL, formatDateBR } from '../../domain/formatters';
import { planningTodayISO } from '../../domain/pilotisAdapters';
import { safeInvoiceUrl, validateReceiptInvoice } from '../../domain/receiptInvoices';
import { downloadReceiptInvoice, saveReceiptInvoice } from '../../services/complianceAttachmentService';

const linkStyle = 'justify-self-start text-sm font-semibold text-[#1F3A5F] underline focus-visible:ring-2 focus-visible:ring-[#1F3A5F]';
const field = 'min-w-0 w-full rounded-lg border border-[#E4E1DA] bg-white p-2.5 text-sm font-normal focus-visible:ring-2 focus-visible:ring-[#1F3A5F]';
const label = 'grid min-w-0 gap-1 text-sm font-semibold';

export function InvoiceReceiptActions({ receipt, issuer, onEdit, uid }: { receipt?: InvoiceReceipt; issuer?: string; onEdit: () => void; uid?: string }) {
  const [correcting, setCorrecting] = useState(false);
  if (!receipt) return null;
  const url = safeInvoiceUrl(issuer);
  return <div className="grid justify-items-start gap-1">
    <StatusBadge label={receipt.invoiceStatus} />
    {receipt.invoiceDetails?.number && <span className="break-all text-xs">Nº {receipt.invoiceDetails.number}</span>}
    {receipt.invoiceStatus !== 'Não se aplica' && <>
      {receipt.invoiceStatus !== 'Emitida' && url && <a href={url} target="_blank" rel="noopener noreferrer" className={linkStyle}>Emitir nota</a>}
      <button type="button" className={linkStyle} onClick={onEdit}>{receipt.invoiceStatus === 'Emitida' ? 'Ver nota fiscal' : 'Registrar nota fiscal'}</button>
    </>}
    {uid && <button type="button" className={linkStyle} onClick={() => setCorrecting(true)}>Corrigir recebimento</button>}
    {uid && correcting && <ReceiptCorrectionDialog uid={uid} receipt={receipt} onClose={() => setCorrecting(false)} />}
  </div>;
}

export function InvoiceReceiptDialog({ receipt, issuer, onClose, onSaved }: {
  receipt: InvoiceReceipt; issuer?: string; onClose: () => void; onSaved: () => void;
}) {
  const current = receipt.invoiceDetails;
  const today = planningTodayISO();
  const [number, setNumber] = useState(current?.number ?? '');
  const [issuedDate, setIssuedDate] = useState(current?.issuedDate ?? '');
  const [url, setUrl] = useState(current?.url ?? '');
  const [file, setFile] = useState<File>();
  const actor = useActor();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const portal = safeInvoiceUrl(issuer);
  const documentedUrl = safeInvoiceUrl(current?.url);
  return <Modal open onClose={() => { if (!busy) onClose(); }} title="Nota fiscal do recebimento">
    <form className="grid gap-3" onSubmit={async (event) => {
      event.preventDefault();
      if (busy) return;
      setBusy(true); setError('');
      try {
        const invoice = validateReceiptInvoice({ number, issuedDate, url }, today);
        await saveReceiptInvoice(actor, receipt.target, invoice, file);
        onSaved();
      } catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível salvar a nota.'); }
      finally { setBusy(false); }
    }}>
      <p className="break-words text-sm">{receipt.description} · {formatDateBR(receipt.date)} · {formatBRL(receipt.amount)}</p>
      {portal ? <a className={linkStyle} href={portal} target="_blank" rel="noopener noreferrer">Emitir nota</a>
        : <p className="text-sm text-[#424D5D]">Informe a URL do emissor em Configurações → Notas fiscais para usar o atalho.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Número da nota
          <input required maxLength={60} className={field} value={number} onChange={(event) => setNumber(event.target.value)} />
        </label>
        <label className={label}>Data de emissão
          <input type="date" max={today} className={field} value={issuedDate} onChange={(event) => setIssuedDate(event.target.value)} />
        </label>
      </div>
      <label className={label}>Link da nota (HTTPS)
        <input type="url" maxLength={500} className={field} value={url} onChange={(event) => setUrl(event.target.value)} />
      </label>
      {documentedUrl && <a className={linkStyle} href={documentedUrl} target="_blank" rel="noopener noreferrer">Abrir link da nota</a>}
      <label className={label}>{current?.file ? 'Substituir arquivo da nota' : 'Arquivo da nota'} (até 10 MB)
        <input type="file" accept={COMPLIANCE_FILE_ACCEPT} className={field} onChange={(event) => setFile(event.target.files?.[0])} />
      </label>
      {current?.file && <button type="button" className={linkStyle} onClick={async () => {
        setError('');
        try { await downloadReceiptInvoice(receipt.target); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível abrir o arquivo.'); }
      }}>Baixar {current.file.name}</button>}
      <ActingAs />
      {error && <AlertNote tone="bad" title="Verifique os dados"><p role="alert">{error}</p></AlertNote>}
      <Button type="submit" disabled={busy} className="justify-self-start">{busy ? 'Salvando…' : 'Salvar nota fiscal'}</Button>
    </form>
  </Modal>;
}
