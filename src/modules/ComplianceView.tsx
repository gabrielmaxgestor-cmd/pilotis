import { useActor } from '../hooks/useActor';
import { getActiveClosurePendencies } from '../domain/projectClosure';
import { ClosedChecklistReview } from './ClosedChecklistReview';
import { updateViewUrl } from '../hooks/useViewUrl';
import { InvoiceReceiptActions, InvoiceReceiptDialog } from '../components/ui/InvoiceReceiptDialog';
import { ComplianceAttachmentsDialog } from '../components/ui/ComplianceAttachmentsDialog';
import { COMPLIANCE_FILE_ACCEPT } from '../domain/complianceAttachments';
import { useState } from 'react';
import { ListToolbar, useListFilters, type ColumnSort } from '../components/ui/ListFilters';
import { recordDay } from '../domain/listQuery';
import { useViewParam, useViewTab } from '../hooks/useViewUrl';
import { DataList, type DataListColumn } from '../components/ui/DataList';
import { AlertNote, KpiCard, Modal, PageHeader, ProgressBar, ActingAs, StatusBadge, Tabs } from '../components/ui/PilotisUI';
import {
  addDaysISO, addMonthsISO, calcularResumoConformidade, CERTIFICATE_TYPES, formatBRL, formatDateBR,
  formatMonthLabelBR, getInvoiceReceipts, normalizeCompetence, normalizeTenderCategory, OBLIGATION_TYPES,
  pendingInvoiceReceipts, planningTodayISO, prontidaoLicitacaoPorCategoria, resolveCertificateCategory,
  resolverStatusConformidade, resolveWorkDocumentCategory, sumPendingInvoices, TENDER_CATEGORIES,
  toDomainComplianceItems, WORK_DOCUMENT_TYPES, type InvoiceReceipt,
} from '../domain';
import { saveComplianceItem } from '../services/pilotisService';
import type { ComplianceItem, ComplianceKind, ComplianceStatus, PilotisDataState } from '../types/pilotis';

const tabs = ['Obrigações', 'Certidões', 'Documentos por obra', 'Notas fiscais', 'Licitações'];
const panel = 'grid min-w-0 gap-3 rounded-xl border border-[#E4E1DA] bg-white p-4 sm:p-5';
const primary = 'rounded-lg bg-[#1F3A5F] px-3 py-2 text-sm font-semibold text-white focus-visible:ring-2 focus-visible:ring-[#1F3A5F] disabled:opacity-50';
const button = 'rounded-lg border border-[#E4E1DA] bg-white px-3 py-2 text-sm font-semibold text-[#1F3A5F] focus-visible:ring-2 focus-visible:ring-[#1F3A5F] disabled:opacity-50';
const field = 'w-full rounded-lg border border-[#E4E1DA] bg-white px-3 py-2 text-sm font-normal focus-visible:ring-2 focus-visible:ring-[#1F3A5F]';
const label = 'grid gap-1 text-sm font-semibold';
const note = 'text-sm text-[#5B6472]';

const kindByTab: Record<string, ComplianceKind> = {
  Obrigações: 'Obrigação', Certidões: 'Certidão', 'Documentos por obra': 'Documento de obra', Licitações: 'Licitação',
};
const actionByKind: Record<ComplianceKind, string> = {
  Obrigação: 'Nova obrigação', Certidão: 'Registrar certidão', 'Documento de obra': 'Registrar documento', Licitação: 'Novo item de habilitação',
};
const fieldsByKind: Record<ComplianceKind, readonly string[]> = {
  Obrigação: OBLIGATION_TYPES, Certidão: CERTIFICATE_TYPES, 'Documento de obra': WORK_DOCUMENT_TYPES, Licitação: TENDER_CATEGORIES,
};
const statusesByKind: Record<ComplianceKind, ComplianceStatus[]> = {
  Obrigação: ['Pendente', 'Parcial', 'Em dia'], Certidão: ['Pendente', 'Parcial', 'Válida'],
  'Documento de obra': ['Pendente', 'Parcial', 'Anexado', 'Em dia'], Licitação: ['Pendente', 'Parcial', 'Anexado', 'Válida', 'Em dia'],
};
type Draft = Pick<ComplianceItem, 'kind' | 'title' | 'category' | 'projectId' | 'competence' | 'dueDate' | 'issuedDate' | 'fileName' | 'mandatory' | 'status' | 'notes'>;
type OptionActions = { onEdit: (item: ComplianceItem) => void; onFile: (item: ComplianceItem) => void };

const statusOf = (row: ComplianceItem, today: string) =>
  resolverStatusConformidade({ tipo: row.kind, status: row.status, vencimento: row.dueDate }, today);
const isReady = (status: ComplianceStatus) => status === 'Anexado' || status === 'Em dia' || status === 'Válida';
const categoryOf = (item: ComplianceItem) => item.kind === 'Certidão' ? resolveCertificateCategory(item)
  : item.kind === 'Documento de obra' ? resolveWorkDocumentCategory(item)
  : item.kind === 'Licitação' ? normalizeTenderCategory(item.category)
  : item.category || 'Outra obrigação';

function ComplianceStatusBadge({ status, kind }: { status: ComplianceStatus; kind: ComplianceKind }) {
  return <StatusBadge label={kind === 'Certidão' && status === 'Em atraso' ? 'Vencida' : status}
    tone={status === 'Em atraso' ? 'bad' : status === 'Vence em breve' || status === 'Pendente' || status === 'Parcial' ? 'warn' : 'ok'} />;
}

function Records({ rows, kind, today, onEdit, onFile, sort }: OptionActions & { rows: ComplianceItem[]; kind: ComplianceKind; today: string; sort: ColumnSort }) {
  const columns: DataListColumn<ComplianceItem>[] = [
    { key: 'name', header: kind === 'Obrigação' ? 'Guia ou declaração' : 'Registro', render: (row) => <div>
      <strong className="break-words">{row.title}</strong><p className="text-xs text-[#5B6472]">{categoryOf(row)}</p>
    </div> },
    ...(kind === 'Obrigação' ? [{
      key: 'competence', header: 'Competência',
      render: (row: ComplianceItem) => normalizeCompetence(row.competence ?? '') ? formatMonthLabelBR(normalizeCompetence(row.competence)) : row.competence || 'Sem dados',
    }] : kind === 'Certidão' ? [{
      key: 'issue', header: 'Emissão', render: (row: ComplianceItem) => formatDateBR(row.issuedDate),
    }] : []),
    { key: 'date', header: kind === 'Obrigação' ? 'Vencimento' : 'Validade', render: (row) => formatDateBR(row.dueDate) },
    { key: 'status', header: 'Situação', render: (row) => <ComplianceStatusBadge status={statusOf(row, today)} kind={row.kind} /> },
    { key: 'file', header: kind === 'Obrigação' ? 'Comprovante' : 'Arquivo', render: (row) => <div className="grid gap-1">
      {row.fileName && <span className="break-all text-[#5B6472]">{row.attachmentId ? '' : 'Ref. '}{row.fileName}</span>}
      <button type="button" className="justify-self-start text-left font-semibold text-[#1F3A5F] underline focus-visible:ring-2 focus-visible:ring-[#1F3A5F]"
        onClick={() => onFile(row)} aria-label={'Anexos de ' + row.title}>Anexos</button>
    </div> },
    { key: 'edit', header: 'Ação', render: (row) => <button type="button" className={button} onClick={() => onEdit(row)} aria-label={'Editar ' + row.title}>Editar</button> },
  ];
  return <DataList rows={rows} columns={columns} keyExtractor={(row) => row.id}
    caption={kind} sort={sort} emptyTitle="Sem registros neste recorte" emptyDescription="Os registros cadastrados aparecem aqui."
    renderMobileCard={(row) => <article className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><strong className="break-words text-sm">{row.title}</strong><p className="text-xs text-[#5B6472]">{categoryOf(row)}</p></div>
        <ComplianceStatusBadge status={statusOf(row, today)} kind={row.kind} />
      </div>
      <dl className="grid gap-2 text-sm">
        {kind === 'Obrigação' && <div className="flex justify-between gap-2"><dt>Competência</dt><dd>{normalizeCompetence(row.competence ?? '') ? formatMonthLabelBR(normalizeCompetence(row.competence)) : row.competence || 'Sem dados'}</dd></div>}
        {kind === 'Certidão' && <div className="flex justify-between gap-2"><dt>Emissão</dt><dd>{formatDateBR(row.issuedDate)}</dd></div>}
        <div className="flex justify-between gap-2"><dt>{kind === 'Obrigação' ? 'Vencimento' : 'Validade'}</dt><dd>{formatDateBR(row.dueDate)}</dd></div>
      </dl>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" className={button} onClick={() => onEdit(row)} aria-label={'Editar ' + row.title}>Editar</button>
        <button type="button" className={button} onClick={() => onFile(row)} aria-label={'Anexos de ' + row.title}>Anexos</button>
        {row.fileName && <span className={note + ' break-all'}>{row.attachmentId ? '' : 'Ref. '}{row.fileName}</span>}
      </div>
    </article>} />;
}

function ObligationsCalendar({ month, items, today, onEdit }: { month: string; items: ComplianceItem[]; today: string; onEdit: OptionActions['onEdit'] }) {
  const first = month + '-01';
  const next = addMonthsISO(first, 1);
  const leading = new Date(first + 'T12:00:00Z').getUTCDay();
  const days = Number(addDaysISO(next, -1).slice(-2));
  const slots = Array.from({ length: Math.ceil((leading + days) / 7) * 7 }, (_, index) => index - leading + 1);
  const byDate = new Map<string, ComplianceItem[]>();
  for (const item of items) {
    const current = byDate.get(item.dueDate);
    if (current) current.push(item);
    else byDate.set(item.dueDate, [item]);
  }
  return (
    <div className="hidden min-w-0 md:block">
      <div className="grid grid-cols-7 overflow-hidden rounded-lg border border-[#E4E1DA]" aria-label="Calendário de vencimentos">
        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((weekday) => <div key={weekday} className="border-b border-[#E4E1DA] bg-[#F0EEE9] p-2 text-center text-xs font-semibold">{weekday}</div>)}
        {slots.map((day) => {
          const date = day > 0 && day <= days ? month + '-' + String(day).padStart(2, '0') : '';
          return <div key={day} className={'min-w-0 min-h-16 border-b border-r border-[#E4E1DA] p-1.5 ' + (date === today ? 'bg-[#E6EEFB]' : date ? '' : 'bg-[#F6F5F2]')}>
            {date && <><span className="mb-1 block text-xs font-semibold" aria-current={date === today ? 'date' : undefined}>{day}</span>
              <div className="grid gap-1">{(byDate.get(date) ?? []).map((item) => {
                const status = statusOf(item, today);
                const tone = status === 'Em atraso' ? 'bg-[#FDECEA] text-[#B42318]' : status === 'Em dia' ? 'bg-[#EAF6EF] text-[#1E694C]' : 'bg-[#F0EEE9] text-[#1F3A5F]';
                return <button key={item.id} type="button" title={item.title + ' · ' + status}
                  aria-label={item.title + ' · ' + status} onClick={() => onEdit(item)}
                  className={'min-w-0 rounded border-0 px-1.5 py-1 text-left text-xs font-medium focus-visible:ring-2 focus-visible:ring-[#1F3A5F] ' + tone}>
                  <span className="block truncate">{item.title}</span><span className="block">{status}</span>
                </button>;
              })}</div>
            </>}
          </div>;
        })}
      </div>
    </div>
  );
}

function defaultDraft(kind: ComplianceKind, projectId = '', category = ''): Draft {
  return { kind, title: category, category, projectId, competence: '', dueDate: '', issuedDate: '',
    fileName: '', mandatory: true, status: 'Pendente', notes: '' };
}

export function ComplianceView({ uid, data, companyEmail, initialTab }: {
  uid: string; data: PilotisDataState; companyEmail?: string | null; initialTab?: string;
}) {
  const today = planningTodayISO();
  const [tab, setTab] = useViewTab('compliance', tabs, initialTab);
  const [calendarMonthParam, setCalendarMonth] = useViewParam('conformidade.mes', today.slice(0, 7));
  const calendarMonth = normalizeCompetence(calendarMonthParam) || today.slice(0, 7);
  const [lateParam, setLateParam] = useViewParam('conformidade.atrasadas');
  const onlyLate = lateParam === 'sim';
  const setOnlyLate = (value: boolean) => setLateParam(value ? 'sim' : '');
  const [workProject, setWorkProject] = useViewParam('conformidade.documentos.obra');
  const [invoiceMonth, setInvoiceMonth] = useViewParam('conformidade.notas.mes');
  const [recordId, setRecordId] = useViewParam('registro');
  const linkedItem = data.complianceItems.find((row) => row.id === recordId);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<ComplianceItem | null>(null);
  const [pickedFile, setPickedFile] = useState<File | undefined>();
  const [attachmentItemId, setAttachmentItemId] = useState('');
  const attachmentItem = data.complianceItems.find((row) => row.id === attachmentItemId);
  const [invoice, setInvoice] = useState<InvoiceReceipt | null>(null);
  const actor = useActor();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const summary = calcularResumoConformidade(data.complianceItems, data.transactions, today, data.installments);
  const closurePending = getActiveClosurePendencies(data, today);
  const obligations = data.complianceItems.filter((row) => row.kind === 'Obrigação').sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  const certificates = data.complianceItems.filter((row) => row.kind === 'Certidão').sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  const currentMonth = obligations.filter((row) => (row.dueDate ?? '').slice(0, 7) === calendarMonth);
  const late = obligations.filter((row) => statusOf(row, today) === 'Em atraso');
  const currentProject = data.projects.find((project) => project.id === workProject) ?? data.projects[0];
  const workDocs = data.complianceItems.filter((row) => row.kind === 'Documento de obra' && row.projectId === currentProject?.id);
  const tenderDocs = data.complianceItems.filter((row) => row.kind === 'Licitação');
  const readiness = prontidaoLicitacaoPorCategoria(toDomainComplianceItems(tenderDocs), today);
  const tenderCategories = [...new Set([...TENDER_CATEGORIES, ...readiness.map((row) => row.categoria)])];
  const receipts = getInvoiceReceipts(data.transactions, data.installments);
  const invoiceOptions = [...new Map(receipts.map((row) => [row.projectId, row.projectName || (row.projectId === 'Empresa' ? 'Empresa' : 'Obra vinculada')])).entries()];
  const activeKind = kindByTab[tab];
  const scope = tab === 'Obrigações' ? 'obrigacoes' : tab === 'Certidões' ? 'certidoes'
    : tab === 'Documentos por obra' ? 'documentos' : 'licitacoes';
  const source = tab === 'Obrigações' ? obligations : tab === 'Certidões' ? certificates
    : tab === 'Documentos por obra' ? workDocs : tenderDocs;
  const places = new Map(data.projects.map((row) => [row.id, row.name]));
  const recordList = useListFilters('conformidade.' + scope, source, {
    text: (row) => [row.title, row.id, row.fileName, row.category, row.competence, places.get(row.projectId)],
    status: (row) => row.kind === 'Certidão' && statusOf(row, today) === 'Em atraso' ? 'Vencida' : statusOf(row, today),
    projects: (row) => row.projectId || 'Empresa',
    dates: (row) => row.dueDate || row.issuedDate || recordDay(row.createdAt),
    columns: [
      { key: 'name', label: 'Registro', value: (row) => row.title },
      ...(activeKind === 'Obrigação' ? [{ key: 'competence', label: 'Competência', value: (row: ComplianceItem) => normalizeCompetence(row.competence || '') }]
        : activeKind === 'Certidão' ? [{ key: 'issue', label: 'Emissão', value: (row: ComplianceItem) => row.issuedDate }] : []),
      { key: 'date', label: activeKind === 'Obrigação' ? 'Vencimento' : 'Validade', value: (row) => row.dueDate },
      { key: 'status', label: 'Situação', value: (row) => statusOf(row, today) },
      { key: 'file', label: 'Arquivo', value: (row) => row.fileName },
    ],
  });
  const invoicePlace = (row: InvoiceReceipt) => row.projectName || invoiceOptions.find(([id]) => id === row.projectId)?.[1] || 'Empresa';
  const invoiceList = useListFilters('conformidade.notas', receipts.filter((row) => row.invoiceStatus !== 'Não se aplica' && (!invoiceMonth || row.date.slice(0, 7) === invoiceMonth)), {
    text: (row) => [row.key, row.description, invoicePlace(row)],
    status: (row) => row.invoiceStatus,
    projects: (row) => row.projectId,
    dates: (row) => row.date,
    columns: [
      { key: 'name', label: 'Recebimento', value: (row) => row.description },
      { key: 'project', label: 'Obra ou empresa', value: invoicePlace },
      { key: 'date', label: 'Data do recebimento', value: (row) => row.date },
      { key: 'amount', label: 'Valor recebido', value: (row) => row.amount },
      { key: 'status', label: 'Nota fiscal', value: (row) => row.invoiceStatus },
    ],
  });
  const filteredObligations = Boolean(recordList.filters.q || recordList.filters.de || recordList.filters.ate ||
    recordList.filters.status || recordList.filters.obra);
  const visibleRecords = (rows: ComplianceItem[]) => {
    const ids = new Set(rows.map((row) => row.id));
    return recordList.rows.filter((row) => ids.has(row.id));
  };

  function openNew(kind: ComplianceKind, category = '') {
    setEditing(null); setPickedFile(undefined); setError('');
    setDraft(defaultDraft(kind, kind === 'Documento de obra' ? currentProject?.id : '', category));
  }

  function openEdit(row: ComplianceItem) {
    setEditing(row); setPickedFile(undefined); setError('');
    const known = statusesByKind[row.kind];
    const status = known.includes(row.status) ? row.status : row.kind === 'Certidão' && row.status === 'Vence em breve' ? 'Válida' : 'Pendente';
    setDraft({
      kind: row.kind, title: row.title, category: categoryOf(row), projectId: row.projectId || '',
      competence: normalizeCompetence(row.competence || ''), dueDate: row.dueDate || '',
      issuedDate: row.issuedDate || '', fileName: row.fileName || '',
      mandatory: row.mandatory !== false, status, notes: row.notes || '',
    });
  }

  const records = (rows: ComplianceItem[], kind: ComplianceKind) =>
    <Records rows={visibleRecords(rows)} kind={kind} today={today} sort={recordList.sort} onEdit={openEdit} onFile={(row) => setAttachmentItemId(row.id)} />;
  const invoiceActions = (row: InvoiceReceipt) => <InvoiceReceiptActions uid={uid} receipt={row} issuer={data.settings?.invoiceIssuerUrl}
    onEdit={() => setInvoice(row)} />;
  const invoiceColumns: DataListColumn<InvoiceReceipt>[] = [
    { key: 'name', header: 'Recebimento', render: (row) => <strong className="break-words">{row.description}</strong> },
    { key: 'project', header: 'Obra ou empresa', render: invoicePlace },
    { key: 'date', header: 'Data do recebimento', render: (row) => formatDateBR(row.date) },
    { key: 'amount', header: 'Valor recebido', numeric: true, align: 'right', render: (row) => formatBRL(row.amount) },
    { key: 'status', header: 'Nota fiscal', render: invoiceActions },
  ];

  return (
    <div className="grid gap-4">
      <PageHeader title="Conformidade e Documentos" subtitle="Guias, certidões, documentos de obra, notas fiscais e habilitação"
        companyEmail={companyEmail} actions={activeKind ? <button type="button" className={primary}
          disabled={activeKind === 'Documento de obra' && !currentProject} onClick={() => openNew(activeKind)}>{actionByKind[activeKind]}</button> : undefined} />
      <AlertNote tone="info" title="Registro e acompanhamento">
        Este módulo registra e alerta. As decisões sobre regularização são tratadas com o contador, o advogado e o CREA.
      </AlertNote>
      {feedback && <AlertNote tone={feedback.tone} title={feedback.tone === 'ok' ? 'Conformidade' : 'Atenção'}>{feedback.text}</AlertNote>}
      {closurePending.length > 0 && <section aria-label="Pendências de obras encerradas" className={panel}>
        <h2 className="font-semibold">Pendências de obras encerradas</h2>
        <ul className="grid gap-2">{closurePending.map((item) => <li key={item.projectId + item.id} className="rounded-lg bg-[#FFF4DC] p-3 text-sm">
          <strong>{item.projectName} · {item.label}</strong><p>{item.detail}</p><p>Motivo do encerramento: {item.reason}</p>
          {item.id === 'quality' ? <ClosedChecklistReview uid={uid} data={data} projectId={item.projectId} />
            : item.id === 'installments' ? <button type="button" className={button + ' mt-2'} onClick={() => updateViewUrl({ route: 'financial', 'financial.aba': 'A receber', registro: undefined }, { push: true })}>Abrir parcelas no Financeiro</button>
            : <button type="button" className={button + ' mt-2'} onClick={() => { setWorkProject(item.projectId); setTab(item.id === 'invoices' ? 'Notas fiscais' : 'Documentos por obra'); }}>{item.id === 'invoices' ? 'Abrir notas fiscais' : 'Abrir documentos da obra'}</button>}
        </li>)}</ul>
      </section>}
      <Tabs items={tabs} active={tab} onChange={setTab} />
      {tab === 'Notas fiscais'
        ? <ListToolbar key={tab} label="recebimentos e notas" list={invoiceList}
            projects={invoiceOptions.map(([id, name]) => ({ id, name }))}
            month={{ label: 'Mês de recebimento', value: invoiceMonth, change: setInvoiceMonth }} />
        : <ListToolbar key={tab} label={tab.toLocaleLowerCase('pt-BR')} list={recordList}
            projects={tab === 'Documentos por obra' ? data.projects : tab === 'Obrigações' ? [{ id: 'Empresa', name: 'Empresa' }, ...data.projects] : undefined}
            projectSelection={tab === 'Documentos por obra' && currentProject ? { value: currentProject.id, change: setWorkProject } : undefined} />}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Obrigações a vencer ou em atraso" value={summary.obrigacoesAVencerOuAtrasadas?.toString() ?? 'Sem dados'} isEmpty={summary.obrigacoesAVencerOuAtrasadas === null} subtext="Prazo nos próximos 7 dias ou vencido" />
        <KpiCard label="Certidões válidas" value={summary.certidoesValidas?.toString() ?? 'Sem dados'} isEmpty={summary.certidoesValidas === null} subtext="Considera a data de validade" />
        <KpiCard label="Recebido sem nota" value={formatBRL(summary.receitaSemNotaPendente)} isEmpty={summary.receitaSemNotaPendente === null} subtext="Saldo de notas a emitir ou não emitidas" />
        <KpiCard label="Documentos de obra pendentes" value={summary.documentosObraPendentes?.toString() ?? 'Sem dados'} isEmpty={summary.documentosObraPendentes === null} subtext="Itens cadastrados que exigem atenção" />
      </div>

      {tab === 'Obrigações' && <>
        <section className={panel}>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div><h2 className="text-base font-semibold">Calendário de guias e declarações</h2>
              <p className={note}>Vencimentos informados no cadastro.</p></div>
            <div className="flex flex-wrap items-end gap-2">
              <button type="button" className={button} aria-label="Mês anterior"
                onClick={() => { setCalendarMonth(addMonthsISO(calendarMonth + '-01', -1).slice(0, 7)); setOnlyLate(false); }}>←</button>
              <label className={label}>Mês
                <input type="month" className={field} value={calendarMonth} onChange={(event) => {
                  const month = normalizeCompetence(event.target.value);
                  if (month) { setCalendarMonth(month); setOnlyLate(false); }
                }} />
              </label>
              <button type="button" className={button} aria-label="Próximo mês"
                onClick={() => { setCalendarMonth(addMonthsISO(calendarMonth + '-01', 1).slice(0, 7)); setOnlyLate(false); }}>→</button>
              <button type="button" className={button + ' aria-pressed:bg-[#FDECEA]'} aria-pressed={onlyLate}
                onClick={() => setOnlyLate(!onlyLate)}>{late.length ? 'Em atraso (' + late.length + ')' : 'Em atraso'}</button>
            </div>
          </div>
          {!onlyLate && <ObligationsCalendar month={calendarMonth} items={visibleRecords(currentMonth)} today={today} onEdit={openEdit} />}
        </section>
        <h2 className="text-base font-semibold">{onlyLate ? 'Obrigações em atraso' : filteredObligations ? 'Obrigações no recorte' : formatMonthLabelBR(calendarMonth)}</h2>
        {records(onlyLate ? late : filteredObligations ? obligations : currentMonth, 'Obrigação')}
        {!filteredObligations && !onlyLate && obligations.some((row) => !row.dueDate) && <><h3 className="text-sm font-semibold">Registros sem vencimento</h3>
          {records(obligations.filter((row) => !row.dueDate), 'Obrigação')}</>}
      </>}

      {tab === 'Certidões' && <>
        <h2 className="text-base font-semibold">Emissão e validade</h2>
        {records(certificates, 'Certidão')}
      </>}

      {tab === 'Documentos por obra' && <section className={panel}>
        {!currentProject ? <p className={note}>Sem obras cadastradas para conferir documentos.</p> : <>
          {[...WORK_DOCUMENT_TYPES, ...(workDocs.some((row) => categoryOf(row) === 'Outros') ? ['Outros'] : [])].map((type) => {
            const rows = workDocs.filter((row) => categoryOf(row) === type);
            const checked = rows.some((row) => isReady(statusOf(row, today)) && Boolean(row.fileName || row.attachmentId));
            return <section key={type} className="grid gap-2 border-t border-[#E4E1DA] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{type}</h3>
                  <StatusBadge label={checked ? 'Registrado' : rows.length ? 'Pendente' : 'Sem registro'} tone={checked ? 'ok' : 'neutral'} /></div>
                <button type="button" className={button} onClick={() => openNew('Documento de obra', type)}>Adicionar documento</button>
              </div>
              {rows.length > 0 && records(rows, 'Documento de obra')}
            </section>;
          })}
        </>}
      </section>}

      {tab === 'Notas fiscais' && <>
        <section className={panel}>
          <h2 className="text-base font-semibold">Recebimentos e notas fiscais</h2>
          <p className="text-sm">Total pendente no recorte · <strong>{formatBRL(invoiceList.rows.length ? sumPendingInvoices(pendingInvoiceReceipts(invoiceList.rows)) ?? 0 : null)}</strong></p>
        </section>
        <DataList rows={invoiceList.rows} columns={invoiceColumns} sort={invoiceList.sort} keyExtractor={(row) => row.key}
          emptyTitle="Sem recebimentos pendentes de nota no recorte" emptyDescription="Os registros vêm dos recebimentos realizados no Financeiro."
          renderMobileCard={(row) => <article className={panel}>
            <div className="flex flex-wrap items-start justify-between gap-2"><strong className="break-words text-sm">{row.description}</strong></div>
            <p className={note}>{invoicePlace(row)} · {formatDateBR(row.date)}</p>
            <strong className="text-sm">{formatBRL(row.amount)}</strong>
            {invoiceActions(row)}
          </article>} />
      </>}

      {tab === 'Licitações' && <section className={panel}>
        <div className="grid gap-2"><h2 className="text-base font-semibold">Checklist de habilitação</h2>
          <p className="text-sm">Prontidão geral · <strong>{summary.prontidaoLicitacoesPct === null ? 'Sem dados' : summary.prontidaoLicitacoesPct + '%'}</strong></p>
          {summary.prontidaoLicitacoesPct !== null && <ProgressBar pct={summary.prontidaoLicitacoesPct} />}
        </div>
        {tenderCategories.map((category) => {
          const result = readiness.find((row) => row.categoria === category);
          const rows = tenderDocs.filter((row) => categoryOf(row) === category);
          return <section key={category} className="grid gap-2 border-t border-[#E4E1DA] pt-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h3 className="text-sm font-semibold">{category}</h3>
                <p className={note}>{result ? result.pct + '% · ' + result.prontos + ' de ' + result.total + ' itens prontos' : 'Sem dados'}</p>
              </div>
              <button type="button" className={button} onClick={() => openNew('Licitação', category)}>Adicionar item</button>
            </div>
            {result && <ProgressBar pct={result.pct} />}
            {rows.length > 0 && records(rows, 'Licitação')}
          </section>;
        })}
      </section>}

      <Modal open={Boolean(linkedItem)} onClose={() => setRecordId('')} title={linkedItem?.title ?? 'Documento'}>
        {linkedItem && <div className="grid gap-3">
          <p className={note}>{linkedItem.kind} · {categoryOf(linkedItem)}</p>
          <ComplianceStatusBadge status={statusOf(linkedItem, today)} kind={linkedItem.kind} />
          {linkedItem.projectId && <p>Obra · {places.get(linkedItem.projectId) || linkedItem.projectId}</p>}
          {linkedItem.dueDate && <p>Prazo · {formatDateBR(linkedItem.dueDate)}</p>}
          {linkedItem.notes && <p className="break-words text-sm">{linkedItem.notes}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => setAttachmentItemId(linkedItem.id)}>Anexos</button>
            <button type="button" className={button} onClick={() => { setRecordId(''); openEdit(linkedItem); }}>Editar registro</button>
          </div>
        </div>}
      </Modal>
      {attachmentItem && <ComplianceAttachmentsDialog key={attachmentItem.id} item={attachmentItem} onClose={() => setAttachmentItemId('')}
        onEdit={() => { setAttachmentItemId(''); setRecordId(''); openEdit(attachmentItem); }} />}
      <Modal open={Boolean(draft)} onClose={() => setDraft(null)} title={editing ? 'Editar registro' : 'Novo registro'} maxWidth="max-w-2xl">
        {draft && <form className="grid gap-3" onSubmit={async (event) => {
          event.preventDefault();
          if (saving) return;
          setSaving(true); setError('');
          try {
            await saveComplianceItem(uid, actor, draft, editing?.id, pickedFile);
            if (draft.kind === 'Obrigação') { setCalendarMonth(draft.dueDate.slice(0, 7)); setOnlyLate(false); }
            if (draft.kind === 'Documento de obra') setWorkProject(draft.projectId);
            setDraft(null); setFeedback({ tone: 'ok', text: 'Registro salvo.' });
          } catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível salvar o registro.'); }
          finally { setSaving(false); }
        }}>
          <label className={label}>Categoria
            <select className={field} value={draft.category} required onChange={(event) => {
              const category = event.target.value;
              setDraft({ ...draft, category, title: !draft.title || draft.title === draft.category ? category : draft.title });
            }}>
              <option value="">Selecione a categoria</option>
              {[...new Set([...fieldsByKind[draft.kind], 'Outros', ...(draft.category ? [draft.category] : [])])].map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label className={label}>Título
            <input className={field} required maxLength={160} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          </label>
          {(draft.kind === 'Documento de obra' || draft.kind === 'Obrigação') && <label className={label}>Obra vinculada{draft.kind === 'Obrigação' ? ' (opcional)' : ''}
            <select className={field} required={draft.kind === 'Documento de obra'} value={draft.projectId}
              onChange={(event) => setDraft({ ...draft, projectId: event.target.value })}>
              <option value="">{draft.kind === 'Documento de obra' ? 'Selecione a obra' : 'Empresa'}</option>
              {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>}
          <div className="grid gap-2 sm:grid-cols-2">
            {draft.kind === 'Obrigação' ? <label className={label}>Competência
              <input type="month" required className={field} value={draft.competence} onChange={(event) => setDraft({ ...draft, competence: event.target.value })} />
            </label> : <label className={label}>Emissão
              <input type="date" required={draft.kind === 'Certidão'} className={field} value={draft.issuedDate}
                onChange={(event) => setDraft({ ...draft, issuedDate: event.target.value })} />
            </label>}
            <label className={label}>{draft.kind === 'Obrigação' ? 'Vencimento' : 'Validade'}
              <input type="date" required={draft.kind === 'Obrigação' || draft.kind === 'Certidão'} className={field}
                value={draft.dueDate} min={draft.kind !== 'Obrigação' ? draft.issuedDate : undefined}
                onChange={(event) => setDraft({ ...draft, dueDate: event.target.value })} />
            </label>
            <label className={label}>Situação
              <select className={field} value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as ComplianceStatus })}>
                {statusesByKind[draft.kind].map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
          </div>
          <label className={label}>{draft.kind === 'Obrigação' ? 'Comprovante' : 'Arquivo'} (PDF, PNG, JPEG ou DOCX até 10 MB)
            <input type="file" className={field} accept={COMPLIANCE_FILE_ACCEPT} onChange={(event) => setPickedFile(event.target.files?.[0])} />
          </label>
          {!pickedFile && editing?.attachmentId ? <p className={note}>Anexo atual · {editing.fileName}</p> : !pickedFile && (
            <label className={label}>Referência do arquivo ou protocolo
              <input className={field} maxLength={160} value={draft.fileName} onChange={(event) => setDraft({ ...draft, fileName: event.target.value })} />
            </label>
          )}
          <label className={label}>Observações
            <textarea className={field} rows={2} maxLength={500} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
          </label>
          {(draft.kind === 'Documento de obra' || draft.kind === 'Licitação') && <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.mandatory} onChange={(event) => setDraft({ ...draft, mandatory: event.target.checked })} />
            Item obrigatório
          </label>}
          <ActingAs />
          {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
          <button type="submit" className={primary + ' justify-self-end'} disabled={saving}>{saving ? 'Salvando...' : 'Salvar registro'}</button>
        </form>}
      </Modal>

      {invoice && <InvoiceReceiptDialog receipt={invoice} issuer={data.settings?.invoiceIssuerUrl}
        onClose={() => setInvoice(null)} onSaved={() => {
          setInvoice(null); setFeedback({ tone: 'ok', text: 'Nota fiscal registrada.' });
        }} />}
    </div>
  );
}
