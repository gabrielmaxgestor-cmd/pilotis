import { loanInstallments } from '../domain/monthlyFinance';
import { EMPTY_TENDER_CHECKLIST, pncpNoticeParts, pncpTenderId, type PncpNotice } from '../domain/pncp';
import { quickStageDefaults, standardStageChecklist, validateStandardChecklist } from '../domain/stageQuick';
import { stageDelayReason } from '../domain/projectOperations';
import { receiptState } from '../domain/receiptState';
import { validGettingStarted } from '../domain/gettingStarted';
import { receiptSynchronization, type ReceiptCorrection } from '../domain/receiptSynchronization';
import { validCashMinimum, validCashWarningMonths } from '../domain/cashWarnings';
import { validNoticePreferences } from '../domain/externalNotices';
import { resolveReceiptInvoiceTarget, safeInvoiceUrl } from '../domain/receiptInvoices';
import { prepareComplianceDraft, type ComplianceDraft } from '../domain/complianceAttachments';
import { customerMaterialTemplate, describeMaterialDates, MATERIAL_STATUSES, withMaterialHold } from '../domain/customerMaterials';
import { validateWhatsAppTemplate, WHATSAPP_MODEL_KEYS } from '../domain/whatsapp';
import { prepareEditUndo, publishEditUndo } from './editUndo';
import {
  Bytes,
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Transaction,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { listenToPages, readAllPages } from '../lib/firestorePages';
import { canReverseMovement, isReversalStatus } from '../domain/recordLifecycle';
import type {
  ActorRole,
  Allocation,
  Employee,
  CompanySettings,
  Client,
  ComplianceItem,
  CustomerMaterial,
  CustomerMaterialInput,
  ContractSignStatus,
  DailyLog,
  Debt,
  EmployeeOccurrence,
  EmployeeOccurrenceKind,
  FinancialTransaction,
  Installment,
  MarketingPhotoRef,
  PilotisDataState,
  Pop,
  Project,
  ProjectContractKind,
  ProjectFollowUp,
  ProjectStage,
  ProjectType,
  Quote,
  ScheduleBaseline,
  StageStatus,
  Tender,
  WarrantyCall,
} from '../types/pilotis';
import {
  applyFieldStageUpdate,
  type FieldStageUpdate,
  addDaysISO,
  addMonthsISO,
  allocateScheduleBudget,
  calcularCurvaSObra,
  calculateTeamPayroll,
  describeScheduleCycle,
  diffDaysISO,
  getProjectSchedule,
  getContractCostBudget,
  isPublishedPop,
  linkedPopChecklist,
  getClosureReview,
  getWarrantyWindow,
  isReleasedProject,
  getScheduleBaselineStages,
  planningTodayISO,
  normalizeDelayCategory,
  DEFAULT_WORK_IN_PROGRESS_LIMIT,
  resolveTeamWeek,
  validateStageDelay,
  validateStageWorkflow,
  validateWorkInProgressLimit,
  validateReplanJustification,
  roundCents,
  weekStartingOn,
  clampStr,
  formatBRL,
  formatDateBR as domainFormatDateBR,
  gerarParcelas,
  isValidISODate,
  isActualReceipt,
  type InvoiceReceiptTarget,
  validarLancamentoFinanceiro,
  resolverStatusParcela,
  todayISO,
  validarDadosConfirmacaoOrcamento,
} from '../domain';
import { createContractPdf } from '../domain/contractPdf';
import { missingQuoteConditions, quoteMargin } from '../domain/quoteWorkflow';

const formatDateBR = (val: string | null | undefined) => domainFormatDateBR(val, '—');

interface FinancialAuditFieldMeta {
  label: string;
  format: 'brl' | 'pct' | 'date' | 'forecast' | 'text';
}

const FINANCIAL_AUDIT_FIELDS: Record<string, FinancialAuditFieldMeta> = {
  amount: { label: 'Valor', format: 'brl' },
  entryKind: { label: 'Tipo', format: 'text' },
  category: { label: 'Categoria', format: 'text' },
  isForecast: { label: 'Natureza', format: 'forecast' },
  invoiceStatus: { label: 'Nota fiscal', format: 'text' },
  dueDate: { label: 'Vencimento', format: 'date' },
  date: { label: 'Data', format: 'date' },
  principalBalance: { label: 'Saldo devedor', format: 'brl' },
  monthlyCost: { label: 'Custo mensal', format: 'brl' },
  remainingInstallments: { label: 'Parcelas restantes', format: 'text' },
  nextDueDate: { label: 'Próximo vencimento', format: 'date' },
  totalValue: { label: 'Valor total', format: 'brl' },
  laborCost: { label: 'Mão de obra', format: 'brl' },
  subcontractCost: { label: 'Empreita', format: 'brl' },
  equipmentCost: { label: 'Equipamentos', format: 'brl' },
  bdiCost: { label: 'BDI', format: 'brl' },
  taxCost: { label: 'Impostos', format: 'brl' },
  downPaymentPct: { label: 'Entrada', format: 'pct' },
  installmentsCount: { label: 'Parcelas', format: 'text' },
  contractValue: { label: 'Valor do contrato', format: 'brl' },
  budgetedLabor: { label: 'Orçamento mão de obra', format: 'brl' },
  budgetedSubcontract: { label: 'Orçamento empreita', format: 'brl' },
  budgetedEquipment: { label: 'Orçamento equipamentos', format: 'brl' },
  budgetedBdi: { label: 'Orçamento BDI', format: 'brl' },
  budgetedTax: { label: 'Orçamento impostos', format: 'brl' },
  budgetedCost: { label: 'Custo orçado', format: 'brl' },
  baseSalary: { label: 'Salário base', format: 'brl' },
  employmentType: { label: 'Vínculo', format: 'text' },
  estimatedValue: { label: 'Valor estimado', format: 'brl' },
  cost: { label: 'Custo', format: 'brl' },
  inssRate: { label: 'INSS', format: 'pct' },
  fgtsRate: { label: 'FGTS', format: 'pct' },
  vacationRate: { label: 'Férias', format: 'pct' },
  thirteenthRate: { label: '13º salário', format: 'pct' },
  targetMarginPct: { label: 'Meta de margem', format: 'pct' },
  cashMinimum: { label: 'Caixa mínimo', format: 'brl' },
  cashWarningMonths: { label: 'Meses de antecedência', format: 'text' },
  addendaTotalValue: { label: 'Total em aditivos', format: 'brl' },
  contractSignStatus: { label: 'Assinatura do contrato', format: 'text' },
  version: { label: 'Versão do orçamento', format: 'text' },
  lossReason: { label: 'Motivo da perda', format: 'text' },
  discardReason: { label: 'Motivo do descarte', format: 'text' },
};

const AUDIT_TEXT_LIMIT = 16_000;

const RECORD_AUDIT_LABELS: Record<string, string> = {
  invoiceIssuerUrl: 'URL do emissor da prefeitura', invoiceAlertDays: 'Dias para alerta de nota fiscal',
  name: 'Nome', title: 'Título', description: 'Descrição', notes: 'Observações', origin: 'Origem',
  referredBy: 'Quem indicou', city: 'Localidade', phone: 'Telefone', email: 'E-mail',
  referralsCount: 'Indicações', testimonialStatus: 'Depoimento', status: 'Situação',
  clientId: 'Identificador do cliente', clientName: 'Cliente', type: 'Tipo de obra', areaM2: 'Área',
  estimatedMonths: 'Prazo em meses', validityDays: 'Validade em dias', probabilityPct: 'Probabilidade (%)',
  contractSigned: 'Contrato assinado', contractSignedAt: 'Data da assinatura', contractAddenda: 'Aditivos',
  versionHistory: 'Histórico de versões', agency: 'Órgão', subject: 'Objeto', openingDate: 'Abertura',
  readiness: 'Prontidão', qualificationChecklist: 'Habilitação', creditor: 'Credor',
  closingDate: 'Prazo final', openingTime: 'Hora de abertura', closingTime: 'Hora limite',
  debtType: 'Tipo da dívida', projectId: 'Identificador da obra', projectName: 'Obra', stageId: 'Identificador da etapa',
  category: 'Categoria', impact: 'Impacto', role: 'Especialidade', paymentMethod: 'Forma de pagamento',
  paymentFrequency: 'Frequência de pagamento', admissionDate: 'Admissão', startDate: 'Data de início',
  asoExpiry: 'Validade do ASO', nr18Expiry: 'Validade da NR-18', nr35Expiry: 'Validade da NR-35',
  ppeStatus: 'Entrega de EPIs', onboardingStart: 'Início da integração', onboardingEnd: 'Fim da integração',
  onboardingDone: 'Integração concluída', vacationPeriod: 'Período aquisitivo',
  vacationScheduled: 'Férias programadas', vacationStart: 'Início das férias', vacationEnd: 'Fim das férias',
  issuedDate: 'Data de emissão', fileName: 'Nome do arquivo',
};

const COLLECTIONS_WITH_STATUS_FINANCIAL_AUDIT = new Set([
  'transactions',
  'debts',
  'quotes',
  'projects',
]);

function formatAuditValue(val: unknown, format: FinancialAuditFieldMeta['format']): string {
  if (val === undefined || val === null || val === '') return '—';
  if (format === 'brl' && typeof val === 'number') return formatBRL(val);
  if (format === 'pct' && typeof val === 'number') return `${val}%`;
  if (format === 'date' && typeof val === 'string') return formatDateBR(val);
  if (format === 'forecast') return val ? 'Previsto' : 'Realizado';
  if (typeof val === 'boolean') return val ? 'Sim' : 'Não';
  return typeof val === 'object' ? JSON.stringify(val) : String(val);
}

function buildRecordDiff(
  collectionName: string,
  prevData: Record<string, unknown>,
  nextData: Record<string, unknown>,
  includeAllFields = false,
): { before: string; after: string } | null {
  const beforeParts: string[] = [];
  const afterParts: string[] = [];

  for (const [key, nextVal] of Object.entries(nextData)) {
    if (nextVal === undefined || (collectionName === 'companySettings' && key === 'whatsappTemplates')) continue;
    let meta = FINANCIAL_AUDIT_FIELDS[key];
    if (!meta && key === 'status' && COLLECTIONS_WITH_STATUS_FINANCIAL_AUDIT.has(collectionName)) {
      meta = { label: 'Status', format: 'text' };
    }
    if (!meta && includeAllFields) meta = { label: RECORD_AUDIT_LABELS[key] ?? key, format: 'text' };
    if (!meta) continue;

    const prevVal = prevData[key];
    if (Object.is(prevVal, nextVal) || (
      (Array.isArray(prevVal) || (prevVal && typeof prevVal === 'object')) &&
      JSON.stringify(prevVal) === JSON.stringify(nextVal)
    )) continue;

    beforeParts.push(`${meta.label}: ${formatAuditValue(prevVal, meta.format)}`);
    afterParts.push(`${meta.label}: ${formatAuditValue(nextVal, meta.format)}`);
  }

  if (beforeParts.length === 0) return null;
  return {
    before: beforeParts.join(' · '),
    after: afterParts.join(' · '),
  };
}

export function generateId(prefix = 'rec'): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${cleanPrefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `${cleanPrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function subscribePilotisCollections(
  uid: string,
  onUpdate: (partial: Partial<PilotisDataState>) => void,
  onError: (key: keyof PilotisDataState) => void,
  onSettingsReady?: () => void,
): () => void {
  const unsubs: Unsubscribe[] = [];

  const settingsRef = doc(db, 'companySettings', uid);
  unsubs.push(
    onSnapshot(
      settingsRef,
      { includeMetadataChanges: true },
      (snap) => {
        onUpdate({
          settings: snap.exists()
            ? ({ id: snap.id, ...snap.data() } as CompanySettings)
            : null,
        });
        if (!snap.metadata.fromCache) onSettingsReady?.();
      },
      () => onError('settings')
    )
  );

  const collectionMappings: Array<{
    colName: string;
    stateKey: keyof Omit<PilotisDataState, 'settings'>;
  }> = [
    { colName: 'clients', stateKey: 'clients' },
    { colName: 'quotes', stateKey: 'quotes' },
    { colName: 'projects', stateKey: 'projects' },
    { colName: 'parcelas', stateKey: 'installments' },
    { colName: 'stages', stateKey: 'stages' },
    { colName: 'customerMaterials', stateKey: 'customerMaterials' },
    { colName: 'projectRisks', stateKey: 'projectRisks' },
    { colName: 'baselines', stateKey: 'baselines' },
    { colName: 'scheduleProgress', stateKey: 'scheduleProgress' },
    { colName: 'dailyLogs', stateKey: 'dailyLogs' },
    { colName: 'transactions', stateKey: 'transactions' },
    { colName: 'debts', stateKey: 'debts' },
    { colName: 'employees', stateKey: 'employees' },
    { colName: 'allocations', stateKey: 'allocations' },
    { colName: 'pops', stateKey: 'pops' },
    { colName: 'popVersions', stateKey: 'popVersions' },
    { colName: 'complianceItems', stateKey: 'complianceItems' },
    { colName: 'tenders', stateKey: 'tenders' },
    { colName: 'warrantyCalls', stateKey: 'warrantyCalls' },
    { colName: 'projectClosures', stateKey: 'projectClosures' },
    { colName: 'projectFollowUps', stateKey: 'projectFollowUps' },
    { colName: 'auditLogs', stateKey: 'auditLogs' },
  ];

  for (const { colName, stateKey } of collectionMappings) {
    const q = query(collection(db, colName), where('ownerUid', '==', uid));
    unsubs.push(
      listenToPages(
        q,
        (rows) => {
          const items = rows.map((d) => ({ id: d.id, ...d.data() }));
          onUpdate({ [stateKey]: items } as Partial<PilotisDataState>);
        },
        () => onError(stateKey)
      )
    );
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export async function followPncpNotice(uid: string, actor: ActorRole, notice: PncpNotice): Promise<{ id: string; created: boolean }> {
  if (!pncpNoticeParts(notice.number)) throw new Error('Número de controle do PNCP inválido.');
  const id = pncpTenderId(notice.number);
  const ref = doc(db, 'tenders', id);
  const auditRef = doc(db, 'auditLogs', generateId('aud'));
  return runTransaction(db, async (transaction) => {
    const existing = await transaction.get(ref);
    if (existing.exists()) {
      if (existing.data().ownerUid !== uid || existing.data().pncpNumber !== notice.number) {
        throw new Error('Não foi possível localizar o edital acompanhado.');
      }
      return { id, created: false };
    }
    const timestamp = serverTimestamp();
    const tender: Omit<Tender, 'id'> = {
      ownerUid: uid, createdBy: actor, updatedBy: actor, createdAt: timestamp, updatedAt: timestamp,
      pncpNumber: notice.number, agency: notice.agency, objectTitle: notice.objectTitle, estimatedValue: notice.estimatedValue,
      openingDate: notice.openingDate, openingTime: notice.openingTime, closingDate: notice.closingDate, closingTime: notice.closingTime,
      qualificationChecklist: { ...EMPTY_TENDER_CHECKLIST }, status: 'Acompanhando', notes: '',
    };
    transaction.set(ref, tender);
    transaction.set(auditRef, {
      ownerUid: uid, registeredBy: actor, action: 'Criação', entityType: 'tenders', entityId: id,
      summary: 'Edital do PNCP acompanhado · ' + notice.number, createdAt: timestamp,
    });
    return { id, created: true };
  });
}

function quoteClosed(status: unknown) {
  return status === 'Ganho' || status === 'Perdido';
}

export async function createRecord<T extends Record<string, unknown>>(
  collectionName: string,
  uid: string,
  actor: ActorRole,
  payload: T,
  auditSummary: string,
  customId?: string
): Promise<string> {
  const id = customId || generateId(collectionName.slice(0, 4));
  const ref = doc(db, collectionName, id);
  const auditRef = doc(db, 'auditLogs', generateId('aud'));
  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      ...payload,
      ...(collectionName === 'quotes' && quoteClosed(payload.status) ? { closedOn: planningTodayISO() } : {}),
      ownerUid: uid,
      createdBy: actor,
      updatedBy: actor,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(auditRef, {
      ownerUid: uid,
      registeredBy: actor,
      action: 'Criação',
      entityType: clampStr(collectionName, 60),
      summary: clampStr(auditSummary, 240),
      beforeValue: '',
      afterValue: clampStr(auditSummary, 240),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${collectionName}/${id}`);
  }
}

export async function updateRecord<T extends Record<string, unknown>>(
  collectionName: string,
  id: string,
  uid: string,
  actor: ActorRole,
  payload: T,
  auditSummary: string,
  beforeValue = '',
  afterValue = ''
): Promise<void> {
  const receiptFields = ['date', 'receivedDate', 'amount', 'dueDate', 'paymentMethod', 'invoiceStatus'];
  if (['transactions', 'parcelas'].includes(collectionName) && Object.keys(payload).some((key) => receiptFields.includes(key))) {
    const current = (await getDoc(doc(db, collectionName, id))).data();
    const received = collectionName === 'parcelas' ? current?.status === 'Recebida'
      : current?.entryKind === 'income' && current.status === 'Recebido' && !current.isForecast;
    if (received && current?.ownerUid === uid) {
      if (Object.keys(payload).some((key) => !receiptFields.includes(key))) throw new Error('Use a correção de recebimento para alterar os dados financeiros vinculados.');
      const { receivedDate, ...fields } = payload;
      return correctReceipt(uid, actor, collectionName === 'parcelas' ? { installmentId: id } : { transactionId: id },
        { ...fields, ...(receivedDate !== undefined ? { date: receivedDate } : {}) } as ReceiptCorrection);
    }
  }
  const ref = doc(db, collectionName, id);
  const auditRef = doc(db, 'auditLogs', generateId('aud'));
  try {
    const undo = await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      const current = snapshot.data();
      if (!snapshot.exists() || current?.ownerUid !== uid) throw new Error('Registro indisponível.');

      const changes = collectionName === 'quotes' && payload.status !== undefined && payload.status !== current.status
        ? { ...payload, closedOn: quoteClosed(payload.status) ? planningTodayISO() : '' } : payload;
      const diff = buildRecordDiff(collectionName, current, changes, true);
      tx.update(ref, { ...changes, updatedBy: actor, updatedAt: serverTimestamp() });
      tx.set(auditRef, {
        ownerUid: uid,
        registeredBy: actor,
        action: 'Atualização',
        entityType: clampStr(collectionName, 60),
        summary: clampStr(auditSummary, 240),
        beforeValue: clampStr(diff?.before ?? beforeValue, AUDIT_TEXT_LIMIT),
        afterValue: clampStr(diff?.after ?? (afterValue || auditSummary), AUDIT_TEXT_LIMIT),
        createdAt: serverTimestamp(),
      });
      return prepareEditUndo(uid, actor, [{ ref, before: current, after: changes }]);
    });
    publishEditUndo(undo);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${collectionName}/${id}`);
  }
}

export async function saveContractSignature(
  uid: string, actor: ActorRole, quoteId: string, status: ContractSignStatus, date: string,
) {
  const ref = doc(db, 'quotes', quoteId);
  const auditRef = doc(db, 'auditLogs', generateId('aud'));
  const undo = await runTransaction(db, async (tx) => {
    const quote = (await tx.get(ref)).data() as Quote | undefined;
    if (!quote || quote.ownerUid !== uid || quote.archive) throw new Error('Orçamento indisponível.');
    const projectRef = quote.projectId ? doc(db, 'projects', quote.projectId) : null;
    const project = projectRef ? (await tx.get(projectRef)).data() as Project | undefined : undefined;
    if (projectRef && (!project || project.ownerUid !== uid || project.archive)) {
      throw new Error('Restaure a obra vinculada antes de editar a assinatura.');
    }
    const signed = status === 'Assinado pelo cliente' || status === 'Assinado pelas partes';
    const signature = { contractSignStatus: status, contractSignedAt: signed ? date : '' };
    if (signed && !isValidISODate(date)) throw new Error('Informe a data da assinatura.');
    const auditFields = { updatedAt: serverTimestamp(), updatedBy: actor };
    tx.update(ref, { ...signature, ...auditFields });
    if (projectRef) tx.update(projectRef, { contractSigned: signed, ...auditFields });
    tx.set(auditRef, {
      ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: 'quotes', entityId: quoteId,
      summary: clampStr('Assinatura do contrato · ' + quote.code, 240),
      beforeValue: quote.contractSignStatus ?? 'Não gerado', afterValue: status, createdAt: serverTimestamp(),
    });
    return prepareEditUndo(uid, actor, [
      { ref, before: quote, after: signature },
      ...(projectRef && project ? [{ ref: projectRef, before: project, after: { contractSigned: signed } }] : []),
    ]);
  });
  publishEditUndo(undo);
}

export async function deleteRecord(
  collectionName: string,
  id: string,
  uid: string,
  actor: ActorRole,
  auditSummary: string
): Promise<void> {
  const ref = doc(db, collectionName, id);
  const auditRef = doc(db, 'auditLogs', generateId('aud'));
  try {
    const batch = writeBatch(db);
    batch.delete(ref);
    batch.set(auditRef, {
      ownerUid: uid,
      registeredBy: actor,
      action: 'Exclusão',
      entityType: clampStr(collectionName, 60),
      summary: clampStr(auditSummary, 240),
      beforeValue: clampStr(auditSummary, 240),
      afterValue: 'Excluído',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${id}`);
  }
}

export async function upsertCompanySettings(
  uid: string,
  actor: ActorRole,
  _existing: CompanySettings | null,
  data: Partial<CompanySettings>
): Promise<void> {
  const ref = doc(db, 'companySettings', uid);
  const auditRef = doc(db, 'auditLogs', generateId('aud'));
  if (data.gettingStarted !== undefined && !validGettingStarted(data.gettingStarted)) throw new Error('Progresso de primeiros passos inválido.');
  if ((data.cashMinimum !== undefined && !validCashMinimum(data.cashMinimum)) ||
    (data.cashWarningMonths !== undefined && !validCashWarningMonths(data.cashWarningMonths))) {
    throw new Error('Confira o valor do caixa mínimo e os meses de antecedência.');
  }
  if (data.noticePreferences !== undefined && !validNoticePreferences(data.noticePreferences)) {
    throw new Error('Confira as preferências de avisos externos.');
  }
  if ((data.invoiceIssuerUrl && !safeInvoiceUrl(data.invoiceIssuerUrl)) ||
    (data.invoiceAlertDays !== undefined && (!Number.isInteger(data.invoiceAlertDays) || data.invoiceAlertDays < 0 || data.invoiceAlertDays > 365))) {
    throw new Error('Informe uma URL HTTPS válida e um prazo de 0 a 365 dias.');
  }
  if (data.whatsappTemplates !== undefined) {
    const templates = data.whatsappTemplates;
    data = { ...data, whatsappTemplates: Object.fromEntries(WHATSAPP_MODEL_KEYS.map((model) =>
      [model, validateWhatsAppTemplate(model, templates[model] ?? '')])) as typeof templates };
  }
  try {
    const undo = await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      const existing = snapshot.exists() ? snapshot.data() : null;
      let beforeValue = '';
      let afterValue = '';
      let summary = 'Configurações da empresa atualizadas';

      if (!existing) {
        const initialSettings = {
          ownerUid: uid,
          companyName: clampStr(data.companyName || 'Pilotis Soluções Construtivas', 120),
          cnpj: clampStr(data.cnpj || '', 24),
          fiscalAddress: clampStr(data.fiscalAddress || '', 240),
          city: clampStr(data.city ?? '', 80),
          email: clampStr(data.email || '', 120),
          phone: clampStr(data.phone || '', 40),
          accentColor: clampStr(data.accentColor || '#9A6212', 20),
          logoDataUrl: clampStr(data.logoDataUrl || '', 200000),
          pdfShowLogo: data.pdfShowLogo ?? true,
          popPdfHeader: clampStr(data.popPdfHeader || '', 120),
          popPdfFooter: clampStr(data.popPdfFooter || '', 120),
          ...(data.whatsappTemplates ? { whatsappTemplates: data.whatsappTemplates } : {}),
          ...(data.noticePreferences ? { noticePreferences: data.noticePreferences } : {}),
          ...(data.invoiceIssuerUrl !== undefined ? { invoiceIssuerUrl: data.invoiceIssuerUrl } : {}),
          ...(data.invoiceAlertDays !== undefined ? { invoiceAlertDays: data.invoiceAlertDays } : {}),
          ...(data.cashMinimum !== undefined ? { cashMinimum: data.cashMinimum } : {}),
          ...(data.gettingStarted !== undefined ? { gettingStarted: data.gettingStarted } : {}),
          ...(data.cashWarningMonths !== undefined ? { cashWarningMonths: data.cashWarningMonths } : {}),
          inssRate: data.inssRate ?? 0,
          fgtsRate: data.fgtsRate ?? 0,
          vacationRate: data.vacationRate ?? 0,
          thirteenthRate: data.thirteenthRate ?? 0,
          targetMarginPct: data.targetMarginPct ?? 0,
          taxParamsEffectiveDate: clampStr(data.taxParamsEffectiveDate || '', 20),
          taxParamsSource: clampStr(data.taxParamsSource || '', 120),
          createdBy: actor,
          updatedBy: actor,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        tx.set(ref, initialSettings);
        afterValue = `Empresa: ${initialSettings.companyName}`;
        const diff = buildRecordDiff('companySettings', {}, data as Record<string, unknown>);
        if (data.cashMinimum !== undefined || data.cashWarningMonths !== undefined) {
          summary = 'Parâmetros financeiros e encargos atualizados';
          beforeValue = diff?.before ?? '';
          afterValue = diff?.after ?? afterValue;
        }
      } else {
        const diff = buildRecordDiff(
          'companySettings',
          existing as unknown as Record<string, unknown>,
          data as Record<string, unknown>,
        );
        if (diff) {
          beforeValue = diff.before;
          afterValue = diff.after;
          summary = 'Parâmetros financeiros e encargos atualizados';
        } else {
          const changedLabels: string[] = [];
          if (data.noticePreferences !== undefined) summary = 'Preferências de avisos externos atualizadas';
          if (data.invoiceIssuerUrl !== undefined || data.invoiceAlertDays !== undefined) summary = 'Configurações de notas fiscais atualizadas';
          if (data.whatsappTemplates) {
            summary = 'Modelos do WhatsApp atualizados';
            changedLabels.push('Modelos do WhatsApp');
          }
          if (data.companyName !== undefined && data.companyName !== existing.companyName) {
            changedLabels.push(`Nome: ${data.companyName}`);
          }
          if (data.accentColor !== undefined && data.accentColor !== existing.accentColor) {
            changedLabels.push(`Cor: ${data.accentColor}`);
          }
          if (data.logoDataUrl !== undefined && data.logoDataUrl !== (existing.logoDataUrl || '')) {
            changedLabels.push(data.logoDataUrl ? 'Logo atualizada' : 'Logo removida');
          }
          beforeValue = existing.companyName || '';
          afterValue =
            changedLabels.length > 0
              ? changedLabels.join(' · ')
              : data.companyName || existing.companyName || summary;
        }
        tx.update(ref, { ...data, updatedAt: serverTimestamp(), updatedBy: actor });
      }

      tx.set(auditRef, {
        ownerUid: uid,
        registeredBy: actor,
        action: existing ? 'Atualização' : 'Criação',
        entityType: 'companySettings',
        summary: clampStr(summary, 240),
        beforeValue: clampStr(beforeValue, AUDIT_TEXT_LIMIT),
        afterValue: clampStr(afterValue, AUDIT_TEXT_LIMIT),
        createdAt: serverTimestamp(),
      });
      return existing ? prepareEditUndo(uid, actor, [{ ref, before: existing, after: data }]) : null;
    });
    if (undo) publishEditUndo(undo);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `companySettings/${uid}`);
  }
}

export async function logSecurityAudit(
  uid: string,
  actor: ActorRole,
  summary: string,
  beforeValue = '',
  afterValue = ''
): Promise<void> {
  const auditRef = doc(db, 'auditLogs', generateId('aud'));
  try {
    const batch = writeBatch(db);
    batch.set(auditRef, {
      ownerUid: uid,
      registeredBy: actor,
      action: 'Atualização',
      entityType: 'authSecurity',
      summary: clampStr(summary, 240),
      beforeValue: clampStr(beforeValue, 240),
      afterValue: clampStr(afterValue, 240),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'auditLogs/security');
  }
}

export async function recordAccountingPackageExport(uid: string, actor: ActorRole, start: string, end: string) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'auditLogs', generateId('aud')), {
    ownerUid: uid, registeredBy: actor, action: 'Criação', entityType: 'accountingPackage',
    summary: 'Pacote para o contador gerado',
    afterValue: formatDateBR(start) + ' a ' + formatDateBR(end),
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

interface StageTemplateItem {
  wbsCode: string;
  phase: string;
  name: string;
  responsible: string;
  startWeek: number;
  durationWeeks: number;
  budgetPct: number;
  depWbs: string[];
  deliverable?: string;
  isMilestone?: boolean;
}

export function getStageTemplatesForType(type: ProjectType): StageTemplateItem[] {
  if (type === 'Obra satélite') {
    return [
      { wbsCode: '1.1', phase: '1 · Mobilização', name: 'Preparação e proteção do local', responsible: 'Equipe geral', startWeek: 0, durationWeeks: 1, budgetPct: 0.2, depWbs: [] },
      { wbsCode: '2.1', phase: '2 · Execução', name: 'Serviço principal da obra satélite', responsible: 'Pedreiros', startWeek: 1, durationWeeks: 2, budgetPct: 0.6, depWbs: ['1.1'] },
      { wbsCode: '3.1', phase: '3 · Entrega', deliverable: 'Serviço vistoriado e entregue', name: 'Vistoria e limpeza final', responsible: 'Sócios', startWeek: 3, durationWeeks: 1, budgetPct: 0.2, depWbs: ['2.1'] },
      { wbsCode: '3.2', phase: '3 · Entrega', deliverable: 'Serviço vistoriado e entregue', name: 'Entrega do serviço', responsible: 'Sócios', startWeek: 4, durationWeeks: 0, budgetPct: 0, depWbs: ['3.1'], isMilestone: true },
    ];
  }
  if (type === 'Reforma') {
    return [
      { wbsCode: '1.1', phase: '1 · Demolição e preparo', name: 'Demolição e limpeza inicial', responsible: 'Equipe geral', startWeek: 0, durationWeeks: 2, budgetPct: 0.15, depWbs: [] },
      { wbsCode: '2.1', phase: '2 · Instalações', name: 'Instalações hidráulicas e elétricas', responsible: 'Eletricistas e hidráulica', startWeek: 2, durationWeeks: 3, budgetPct: 0.25, depWbs: ['1.1'] },
      { wbsCode: '3.1', phase: '3 · Revestimentos', name: 'Revestimentos e pisos', responsible: 'Ladrilheiro', startWeek: 5, durationWeeks: 3, budgetPct: 0.3, depWbs: ['2.1'] },
      { wbsCode: '4.1', phase: '4 · Pintura e entrega', deliverable: 'Ambientes acabados e entregues', name: 'Pintura e acabamentos finais', responsible: 'Pintores', startWeek: 8, durationWeeks: 2, budgetPct: 0.2, depWbs: ['3.1'] },
      { wbsCode: '4.2', phase: '4 · Pintura e entrega', deliverable: 'Ambientes acabados e entregues', name: 'Entrega ao cliente', responsible: 'Sócios', startWeek: 10, durationWeeks: 0, budgetPct: 0.1, depWbs: ['4.1'], isMilestone: true },
    ];
  }
  return [
    { wbsCode: '1.1', phase: '1 · Fundação, estrutura e cobertura', deliverable: 'Estrutura coberta', name: 'Fundação e estrutura', responsible: 'Sócios e pedreiros', startWeek: 0, durationWeeks: 8, budgetPct: 0.2, depWbs: [] },
    { wbsCode: '1.2', phase: '1 · Fundação, estrutura e cobertura', deliverable: 'Estrutura coberta', name: 'Cobertura', responsible: 'Equipe de cobertura', startWeek: 8, durationWeeks: 5, budgetPct: 0.1, depWbs: ['1.1'] },
    { wbsCode: '2.1', phase: '2 · Instalações', name: 'Instalações hidráulicas', responsible: 'Hidráulica', startWeek: 9, durationWeeks: 4, budgetPct: 0.08, depWbs: ['1.1'] },
    { wbsCode: '2.2', phase: '2 · Instalações', name: 'Instalações elétricas', responsible: 'Eletricistas', startWeek: 9, durationWeeks: 6, budgetPct: 0.1, depWbs: ['1.1'] },
    { wbsCode: '3.1', phase: '3 · Revestimentos', name: 'Revestimento interno', responsible: 'Ladrilheiro e pedreiros', startWeek: 13, durationWeeks: 6, budgetPct: 0.18, depWbs: ['1.2', '2.1'] },
    { wbsCode: '3.2', phase: '3 · Revestimentos', name: 'Revestimento externo', responsible: 'Pedreiros', startWeek: 13, durationWeeks: 5, budgetPct: 0.1, depWbs: ['1.2'] },
    { wbsCode: '4.1', phase: '4 · Pintura e acabamentos', name: 'Pintura', responsible: 'Pintores', startWeek: 19, durationWeeks: 3, budgetPct: 0.1, depWbs: ['3.1'] },
    { wbsCode: '4.2', phase: '4 · Pintura e acabamentos', name: 'Acabamentos finais', responsible: 'Pedreiros', startWeek: 22, durationWeeks: 2, budgetPct: 0.08, depWbs: ['4.1', '2.2'] },
    { wbsCode: '5.1', phase: '5 · Entrega', deliverable: 'Casa vistoriada e entregue', name: 'Limpeza e vistoria final', responsible: 'Equipe geral', startWeek: 24, durationWeeks: 1, budgetPct: 0.06, depWbs: ['4.2'] },
    { wbsCode: '5.2', phase: '5 · Entrega', deliverable: 'Casa vistoriada e entregue', name: 'Entrega ao cliente', responsible: 'Sócios', startWeek: 25, durationWeeks: 0, budgetPct: 0, depWbs: ['5.1'], isMilestone: true },
  ];
}

export interface ConfirmQuoteParams {
  uid: string;
  actor: ActorRole;
  quoteId: string;
  clientId?: string;
  totalValue: number;
  expectedTotalValue?: number;
  downPaymentPct: number;
  installmentsCount: number;
  startDate: string;
  contractKind?: ProjectContractKind;
}

export interface ConfirmQuoteResult {
  projectId: string;
  parcelasCount: number;
  checklistCount: number;
}

class ConfirmValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfirmValidationError';
  }
}

class InstallmentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InstallmentValidationError';
  }
}

export async function confirmQuoteAndGenerateProject(
  params: ConfirmQuoteParams
): Promise<ConfirmQuoteResult> {
  const { uid, actor, quoteId } = params;
  const projectId = generateId('proj');
  let permissionStep = 'a leitura do orçamento';

  try {
    const result = await runTransaction(db, async (tx) => {
      permissionStep = 'a leitura do orçamento';
      const quoteRef = doc(db, 'quotes', quoteId);
      const quoteSnap = await tx.get(quoteRef);
      if (!quoteSnap.exists()) {
        throw new ConfirmValidationError('Orçamento não encontrado no banco de dados.');
      }

      const quoteData = quoteSnap.data() as Quote;
      if (quoteData.ownerUid !== uid) {
        throw new ConfirmValidationError('Orçamento não pertence à empresa autenticada.');
      }

      const resolvedClientId = (params.clientId ?? quoteData.clientId ?? '').trim();
      const resolvedTotalValue = params.totalValue;
      if ((params.expectedTotalValue ?? params.totalValue) !== quoteData.totalValue) {
        throw new ConfirmValidationError('O valor do orçamento mudou. Reabra a confirmação e revise os dados.');
      }
      if (quoteData.status === 'Ganho' && (
        resolvedTotalValue !== quoteData.totalValue ||
        resolvedClientId !== quoteData.clientId ||
        (quoteData.downPaymentPct != null && params.downPaymentPct !== quoteData.downPaymentPct) ||
        (quoteData.installmentsCount != null && params.installmentsCount !== quoteData.installmentsCount)
      )) {
        throw new ConfirmValidationError('O cliente e as condições de pagamento aprovadas estão congelados.');
      }

      const priceChanged = resolvedTotalValue !== quoteData.totalValue;
      const adjustedMargin = quoteMargin({ ...quoteData, totalValue: resolvedTotalValue });
      const missing = missingQuoteConditions({ ...quoteData, clientId: resolvedClientId,
        totalValue: resolvedTotalValue, downPaymentPct: params.downPaymentPct, installmentsCount: params.installmentsCount,
        ...(priceChanged ? { pricingMarginPct: adjustedMargin } : {}) });
      if (missing.length) throw new ConfirmValidationError('Falta preencher · ' + missing.join(', '));

      const validation = validarDadosConfirmacaoOrcamento({
        clienteId: resolvedClientId,
        valorTotal: resolvedTotalValue,
        entradaPct: params.downPaymentPct,
        nParcelas: params.installmentsCount,
        dataInicio: params.startDate,
        status: quoteData.status,
        projectId: quoteData.projectId,
      });

      if (!validation.valido || !validation.dataInicioISO) {
        throw new ConfirmValidationError(validation.erros.join(' '));
      }

      const clientRef = doc(db, 'clients', resolvedClientId);
      permissionStep = 'a leitura do cliente vinculado';
      const clientSnap = await tx.get(clientRef);
      if (!clientSnap.exists()) {
        throw new ConfirmValidationError('Cliente vinculado não encontrado. Cadastre ou selecione um cliente válido.');
      }
      const clientData = clientSnap.data() as { ownerUid?: string; name?: string };
      if (clientData.ownerUid !== uid) {
        throw new ConfirmValidationError('Cliente vinculado não pertence à empresa autenticada.');
      }

      const resolvedClientName = clampStr(clientData.name || quoteData.clientName, 140);
      const startISO = validation.dataInicioISO;
      const endBaseline = quoteData.estimatedMonths > 0 ? addMonthsISO(startISO, quoteData.estimatedMonths) : '';
      const contractKind: ProjectContractKind =
        params.contractKind || (quoteData.type === 'Obra satélite' ? 'Satélite' : 'Principal');

      const generatedParcelas = gerarParcelas(
        resolvedTotalValue,
        params.downPaymentPct,
        params.installmentsCount,
        startISO
      ).filter((installment) => installment.valor > 0);
      permissionStep = 'a leitura das configurações da empresa';
      const settingsSnap = await tx.get(doc(db, 'companySettings', uid));
      const contractPdf = Bytes.fromUint8Array(createContractPdf({
        code: quoteData.code,
        companyName: settingsSnap.data()?.companyName || 'Pilotis Soluções Construtivas',
        clientName: resolvedClientName,
        projectName: quoteData.title,
        contractKind,
        city: quoteData.city,
        description: quoteData.description,
        estimatedMonths: quoteData.estimatedMonths,
        totalValue: resolvedTotalValue,
        startDate: startISO,
        installments: generatedParcelas,
      }));

      permissionStep = 'a gravação conjunta da confirmação';

      // 1. Criar a obra (Obra/Contrato) com status "Contratada" e aguardando modelo no Planejamento
      const projectRef = doc(db, 'projects', projectId);
      tx.set(projectRef, {
        ownerUid: uid,
        name: clampStr(quoteData.title, 160),
        quoteId,
        clientId: resolvedClientId,
        clientName: resolvedClientName,
        type: quoteData.type,
        contractKind,
        planningStatus: 'Aguardando modelo de cronograma',
        contractValue: resolvedTotalValue,
        contractPdf,
        downPaymentPct: params.downPaymentPct,
        installmentsCount: params.installmentsCount,
        addendaTotalValue: quoteData.addendaTotalValue || 0,
        budgetedLabor: quoteData.laborCost || 0,
        budgetedSubcontract: quoteData.subcontractCost || 0,
        budgetedEquipment: quoteData.equipmentCost || 0,
        budgetedBdi: quoteData.bdiCost || 0,
        budgetedTax: quoteData.taxCost || 0,
        startDate: startISO,
        baselineEndDate: endBaseline,
        forecastEndDate: endBaseline,
        status: 'Contratada',
        contractSigned:
          quoteData.contractSignStatus === 'Assinado pelo cliente' ||
          quoteData.contractSignStatus === 'Assinado pelas partes',
        warrantyStartDate: '',
        createdBy: actor,
        updatedBy: actor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // 2. Congelar o orçamento como "Ganho" e vincular à obra
      const nextSignStatus =
        quoteData.contractSignStatus && quoteData.contractSignStatus !== 'Não gerado'
          ? quoteData.contractSignStatus
          : 'Aguardando assinatura';

      const quoteUpdate: Record<string, unknown> = {
        status: 'Ganho',
        probabilityPct: 100,
        projectId,
        clientId: resolvedClientId,
        clientName: resolvedClientName,
        downPaymentPct: params.downPaymentPct,
        installmentsCount: params.installmentsCount,
        contractSignStatus: nextSignStatus,
        updatedBy: actor,
        updatedAt: serverTimestamp(),
      };
      tx.update(quoteRef, { ...quoteUpdate,
        ...(priceChanged ? { totalValue: resolvedTotalValue, pricingMarginPct: adjustedMargin } : {}) });

      // 3. Atualizar cliente para Ativo
      tx.update(clientRef, {
        status: 'Ativo',
        updatedBy: actor,
        updatedAt: serverTimestamp(),
      });

      // 4. Gerar as parcelas (entrada + saldo) exclusivamente em /parcelas (fonte única das contas a receber)
      // /transactions recebe lançamento realizado somente quando a parcela for efetivamente recebida.
      // O status "Em atraso" nunca é gravado: é calculado dinamicamente na leitura.
      for (const parcela of generatedParcelas) {
        const instId = generateId('par');

        tx.set(doc(db, 'parcelas', instId), {
          ownerUid: uid,
          projectId,
          projectName: clampStr(quoteData.title, 160),
          quoteId,
          clientId: resolvedClientId,
          clientName: resolvedClientName,
          number: parcela.numero,
          label: clampStr(parcela.rotulo, 40),
          dueDate: parcela.vencimento,
          amount: parcela.valor,
          status: 'A vencer',
          invoiceStatus: parcela.notaFiscal,
          receivedDate: '',
          transactionId: '',
          createdBy: actor,
          updatedBy: actor,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // 5. Gerar checklist de documentos da obra
      const requiredDocs = [
        'Contrato assinado',
        'ART/RRT',
        'Matrícula CNO',
      ];
      for (const docTitle of requiredDocs) {
        tx.set(doc(db, 'complianceItems', generateId('cmp')), {
          ownerUid: uid,
          kind: 'Documento de obra',
          title: docTitle,
          category: 'Obra',
          projectId,
          projectName: clampStr(quoteData.title, 160),
          competence: '',
          dueDate: '',
          issuedDate: '',
          fileName: '',
          mandatory: true,
          status: 'Pendente',
          notes: `Checklist obrigatório gerado na confirmação do orçamento ${quoteData.code}.`,
          createdBy: actor,
          updatedBy: actor,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // 6. Gravar auditoria completa da confirmação transacional
      tx.set(doc(db, 'auditLogs', generateId('aud')), {
        ownerUid: uid,
        registeredBy: actor,
        action: 'Criação',
        entityType: 'quote->project',
        summary: clampStr(
          `Orçamento ${quoteData.code} confirmado (${contractKind}): obra contratada, ${generatedParcelas.length} parcela(s) em /parcelas, contrato em PDF, checklist e envio ao Planejamento.`,
          240
        ),
        beforeValue: clampStr(`Status: ${quoteData.status}`, 240),
        afterValue: clampStr(
          `Contratada (${contractKind}) · ${formatBRL(resolvedTotalValue)}`,
          240
        ),
        createdAt: serverTimestamp(),
      });

      return {
        projectId,
        parcelasCount: generatedParcelas.length,
        checklistCount: requiredDocs.length,
      };
    });

    return result;
  } catch (err) {
    if (err instanceof ConfirmValidationError) {
      throw err;
    }
    if (err instanceof Error && 'code' in err && err.code === 'permission-denied') {
      throw new ConfirmValidationError(`O Firestore recusou ${permissionStep}. Nenhum registro da confirmação foi gravado.`);
    }
    handleFirestoreError(err, OperationType.WRITE, `quotes/${quoteId}`);
  }
}

type StagePayload = Omit<ProjectStage, keyof import('../types/pilotis').AuditMeta | 'id'>;

function validateScheduleInput(date: string, months: number | undefined, budget: number) {
  if (!isValidISODate(date)) throw new Error('Informe uma data de início válida.');
  if (months !== undefined && (!Number.isInteger(months) || months < 1 || months > 120)) {
    throw new Error('Informe um prazo entre 1 e 120 meses ou use a duração do modelo.');
  }
  if (!Number.isFinite(budget) || budget < 0) throw new Error('Informe um custo orçado válido.');
}

function normalizePopTerm(value: string | undefined): string {
  return (value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/^[\d\s·.-]+/, '').trim();
}

function buildScheduleStages(
  uid: string, actor: ActorRole, project: Project, type: ProjectType,
  months: number | undefined, budget: number, pops: Pop[],
) {
  const template = getStageTemplatesForType(type);
  const costs = allocateScheduleBudget(budget, template.map((item) => item.budgetPct));
  const templateWeeks = Math.max(...template.map((item) => item.startWeek + item.durationWeeks));
  const durationWeeks = months === undefined ? (type === 'Casa residencial' ? 52 : templateWeeks)
    : Math.ceil((diffDaysISO(addMonthsISO(project.startDate, months), project.startDate) ?? 0) / 7);
  const scaleWeek = (week: number) => Math.round(week * durationWeeks / templateWeeks);
  const wbsToId = new Map(template.map((item) => [item.wbsCode, generateId('stg')]));
  const currentPops = pops.filter((pop) => isPublishedPop(pop) && (pop.status === 'Vigente' || (pop.publicationNumber ?? 0) > 0));
  const deliverables = new Map<string, Map<string, number>>();

  const stages: ProjectStage[] = template.map((item, index) => {
    const deliverable = item.deliverable ?? item.name;
    const packages = deliverables.get(item.phase) ?? new Map<string, number>();
    deliverables.set(item.phase, packages);
    const packageNumber = (packages.get(deliverable) ?? 0) + 1;
    packages.set(deliverable, packageNumber);
    const wbsCode = `${item.wbsCode.split('.')[0]}.${[...packages.keys()].indexOf(deliverable) + 1}.${packageNumber}`;
    const phase = normalizePopTerm(item.phase);
    const activity = normalizePopTerm(item.name);
    const linkedPop = currentPops.find((pop) => {
      const service = normalizePopTerm(pop.serviceType);
      return service && activity.includes(service);
    }) ?? currentPops.find((pop) => {
      const linkedPhase = normalizePopTerm(pop.linkedStagePhase);
      return linkedPhase && phase.includes(linkedPhase);
    });
    const startWeek = scaleWeek(item.startWeek);
    const duration = item.isMilestone ? 0 : Math.max(1, scaleWeek(item.startWeek + item.durationWeeks) - startWeek);
    return {
      id: wbsToId.get(item.wbsCode)!,
      ownerUid: uid,
      createdBy: actor,
      updatedBy: actor,
      projectId: project.id,
      wbsCode,
      phase: item.phase,
      deliverable,
      name: item.name,
      responsible: item.responsible,
      startWeek,
      durationWeeks: duration,
      baselineStartWeek: startWeek,
      baselineDurationWeeks: duration,
      baselineBudgetedCost: costs[index],
      progressPct: 0,
      budgetedCost: costs[index],
      popId: linkedPop?.id ?? '',
      dependsOn: item.depWbs.map((code) => wbsToId.get(code)!),
      isMilestone: Boolean(item.isMilestone),
      status: 'A fazer',
      materialExpectedDate: '',
      delayCategory: '',
      delayJustification: '',
      checklistCompleted: [],
    };
  });
  const schedule = getProjectSchedule(project, stages);
  const endDate = schedule.forecastEndDate;
  if (!endDate) throw new Error('Não foi possível calcular o prazo do modelo.');
  return {
    endDate,
    stages: stages.map((stage) => ({
      ...stage, baselineStartWeek: schedule.details.get(stage.id)!.inicioMaisCedo,
    })),
  };
}

function scheduleBaselineRef(projectId: string, version: number) {
  return doc(db, 'baselines', `${projectId}_v${version}`);
}

function scheduleBaselineData(
  projectId: string,
  stages: ScheduleBaseline['stages'],
  endDate: string,
  uid: string,
  actor: ActorRole,
  version = 1,
  justification = '',
): Omit<ScheduleBaseline, 'id'> {
  return {
    ...auditFields(uid, actor), projectId, version, recordedDate: planningTodayISO(),
    endDate, justification, stages,
  };
}

export async function applyScheduleTemplateToProject(params: {
  uid: string;
  actor: ActorRole;
  project: Project;
  templateType: ProjectType;
  startDate: string;
  estimatedMonths?: number;
  pops: Pop[];
}): Promise<void> {
  const { uid, actor, project, templateType, startDate, estimatedMonths } = params;
  // A navegação pode ocorrer antes da primeira assinatura de POPs responder.
  const pops = (await readAllPages(query(collection(db, 'pops'), where('ownerUid', '==', uid))))
    .map((snapshot) => ({ ...snapshot.data(), id: snapshot.id } as Pop));
  const projectRef = doc(db, 'projects', project.id);
  await runTransaction(db, async (tx) => {
    const snapshot = await tx.get(projectRef);
    const current = { ...snapshot.data(), id: project.id } as Project;
    if (!snapshot.exists() || current.ownerUid !== uid) throw new Error('Obra indisponível.');
    if (current.planningStatus === 'Cronograma criado' || current.status !== 'Contratada' || current.scheduleStageIds?.length) {
      throw new Error('A obra já tem cronograma ou não está aguardando um modelo.');
    }
    const budget = getContractCostBudget(current) ?? 0;
    validateScheduleInput(startDate, estimatedMonths, budget);
    const { stages, endDate } = buildScheduleStages(uid, actor, { ...current, startDate }, templateType, estimatedMonths, budget, pops);
    for (const { id, ...stage } of stages) {
      tx.set(doc(db, 'stages', id), { ...stage, ...auditFields(uid, actor) });
    }
    tx.update(projectRef, {
      type: templateType,
      startDate,
      baselineEndDate: endDate,
      forecastEndDate: endDate,
      status: 'Em execução',
      planningStatus: 'Cronograma criado',
      scheduleRevision: (current.scheduleRevision ?? 0) + 1,
      scheduleBaselineVersion: 1,
      scheduleStageIds: stages.map((stage) => stage.id),
      updatedBy: actor,
      updatedAt: serverTimestamp(),
    });
    tx.set(scheduleBaselineRef(project.id, 1), scheduleBaselineData(project.id, getScheduleBaselineStages(stages), endDate, uid, actor));
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: 'projects',
      summary: clampStr(`Modelo "${templateType}" aplicado à obra ${current.name} (${stages.length} etapas).`, 240),
      createdAt: serverTimestamp(),
    });
  });
}

async function readProjectStages(tx: Transaction, project: Project, knownStages: Pick<ProjectStage, 'id'>[]) {
  const ids = project.scheduleStageIds ?? knownStages.map((stage) => stage.id);
  const snapshots = await Promise.all(ids.map((id) => tx.get(doc(db, 'stages', id))));
  const stages = snapshots.filter((snapshot) => snapshot.exists()).map((snapshot) => (
    { ...snapshot.data(), id: snapshot.id } as ProjectStage
  ));
  if (stages.some((stage) => stage.projectId !== project.id)) throw new Error('Há etapas vinculadas a outra obra.');
  return stages;
}

async function readProjectCustomerMaterials(tx: Transaction, project: Project) {
  const ids = project.customerMaterialIds ?? [];
  const rows = await Promise.all(ids.map(async (id) => {
    const snapshot = await tx.get(doc(db, 'customerMaterials', id));
    const row = snapshot.data() as CustomerMaterial | undefined;
    if (!row || row.ownerUid !== project.ownerUid || row.projectId !== project.id) {
      throw new Error('A lista de materiais mudou. Reabra a obra para revisar os itens.');
    }
    return { ...row, id };
  }));
  return rows;
}

type CustomerMaterialMutation = {
  uid: string; actor: ActorRole; project: Pick<Project, 'id' | 'scheduleRevision'>;
  knownStages: Pick<ProjectStage, 'id'>[]; restoringEdit?: boolean;
} & ({ itemId?: string; item: CustomerMaterialInput } | { templateLeadDays: number });

function requireMaterialLeadDays(days: number) {
  if (!Number.isInteger(days) || days < 0 || days > 3650) {
    throw new Error('Informe uma antecedência em dias inteiros entre 0 e 3650.');
  }
}

function normalizeMaterial(item: CustomerMaterialInput, today: string): CustomerMaterialInput {
  requireMaterialLeadDays(item.leadDays);
  const description = clampStr(item.description.trim(), 160);
  const promisedDate = item.promisedDate.trim();
  const deliveredDate = item.status === 'Entregue' ? item.deliveredDate.trim() : '';
  if (!description) throw new Error('Informe a descrição do material.');
  if (item.quantity !== null && (!Number.isFinite(item.quantity) || item.quantity <= 0)) {
    throw new Error('Informe uma quantidade maior que zero ou deixe o campo em branco.');
  }
  if (!MATERIAL_STATUSES.includes(item.status)) throw new Error('Selecione a situação da compra.');
  if (promisedDate && !isValidISODate(promisedDate)) throw new Error('Informe uma data prometida válida.');
  if (item.status === 'Entregue' && (!isValidISODate(deliveredDate) || deliveredDate > today)) {
    throw new Error('Informe a data efetiva da entrega, até hoje.');
  }
  return {
    stageId: item.stageId, description, quantity: item.quantity, unit: clampStr(item.unit.trim(), 24),
    leadDays: item.leadDays, promisedDate, deliveredDate, status: item.status,
    clientContact: clampStr(item.clientContact.trim(), 140), notes: clampStr(item.notes.trim(), 600),
    ...(item.templateKey ? { templateKey: item.templateKey } : {}),
  };
}

export async function saveCustomerMaterials(params: CustomerMaterialMutation): Promise<number> {
  const { uid, actor, project, knownStages } = params;
  const today = planningTodayISO();
  const projectRef = doc(db, 'projects', project.id);
  const result = await runTransaction(db, async (tx) => {
    const snapshot = await tx.get(projectRef);
    const current = { ...snapshot.data(), id: project.id } as Project;
    if (!snapshot.exists() || current.ownerUid !== uid || current.archive || current.status === 'Concluída') {
      throw new Error('Selecione uma obra ativa para editar os materiais.');
    }
    if ((current.scheduleRevision ?? 0) !== (project.scheduleRevision ?? 0)) {
      throw new Error('O cronograma ou a lista de materiais mudou. Reabra o formulário para revisar.');
    }
    const [stages, previousItems] = await Promise.all([
      readProjectStages(tx, current, knownStages), readProjectCustomerMaterials(tx, current),
    ]);
    const before = getProjectSchedule(current, stages, today, previousItems);
    if (!before.forecastEndDate) throw new Error('Defina as etapas e a data de início da obra antes de cadastrar materiais.');
    const previous = 'item' in params && params.itemId ? previousItems.find((row) => row.id === params.itemId) : undefined;
    if ('item' in params && params.itemId && !previous) throw new Error('Material indisponível.');

    let inputs: CustomerMaterialInput[];
    if ('item' in params) {
      inputs = [{ ...params.item, templateKey: previous?.templateKey }];
    } else {
      requireMaterialLeadDays(params.templateLeadDays);
      inputs = customerMaterialTemplate(current.type, stages, previousItems, params.templateLeadDays);
    }
    if (!inputs.length) return { count: 0 };
    const rows = inputs.map((input) => {
      const fields = normalizeMaterial(input, today);
      const stage = stages.find((row) => row.id === fields.stageId);
      if (!stage || (stage.status === 'Concluída' && previous?.stageId !== stage.id)) {
        throw new Error('Selecione uma etapa ativa desta obra.');
      }
      return {
        ...fields, id: previous?.id ?? generateId('mat'), projectId: current.id,
        ownerUid: uid, createdBy: previous?.createdBy ?? actor, updatedBy: actor, auditId: generateId('aud'),
      };
    });
    const nextItems = previousItems.filter((row) => row.id !== previous?.id).concat(rows);
    const next = getProjectSchedule(current, stages, today, nextItems);
    const necessaryBefore = new Map(before.materials.rows.map((row) => [row.item.id, row.necessaryDate]));
    const necessaryAfter = new Map(next.materials.rows.map((row) => [row.item.id, row.necessaryDate]));

    for (const row of rows) {
      const { id, ownerUid, createdBy, updatedBy, ...fields } = row;
      const ref = doc(db, 'customerMaterials', id);
      if (previous) tx.update(ref, { ...fields, updatedBy: actor, updatedAt: serverTimestamp() });
      else tx.set(ref, { ...fields, ...auditFields(uid, actor) });
      tx.set(doc(db, 'auditLogs', row.auditId), {
        ownerUid: uid, registeredBy: actor, action: previous ? 'Atualização' : 'Criação', entityType: 'customerMaterials',
        entityId: id, summary: clampStr((params.restoringEdit ? 'Edição desfeita' : previous ? 'Material atualizado' : 'Material registrado') +
          ' · ' + row.description, 240),
        beforeValue: previous ? describeMaterialDates(previous, necessaryBefore.get(id) ?? null) : '',
        afterValue: describeMaterialDates(row, necessaryAfter.get(id) ?? null),
        createdAt: serverTimestamp(),
      });
    }
    const revision = (current.scheduleRevision ?? 0) + 1;
    tx.update(projectRef, {
      customerMaterialIds: nextItems.map((row) => row.id),
      forecastEndDate: next.forecastEndDate ?? current.forecastEndDate,
      scheduleRevision: revision, updatedBy: actor, updatedAt: serverTimestamp(),
    });
    const undo = previous && !params.restoringEdit ? async () => {
      await saveCustomerMaterials({
        uid, actor, project: { id: current.id, scheduleRevision: revision }, knownStages: stages,
        itemId: previous.id, item: previous, restoringEdit: true,
      });
    } : undefined;
    return { count: rows.length, undo };
  });
  publishEditUndo(result.undo);
  return result.count;
}

export async function replanProjectSchedule(params: {
  uid: string;
  actor: ActorRole;
  project: Project;
  knownStages: ProjectStage[];
  justification: string;
}): Promise<void> {
  const { uid, actor, project, knownStages } = params;
  const justification = validateReplanJustification(params.justification);
  const projectRef = doc(db, 'projects', project.id);

  await runTransaction(db, async (tx) => {
    const snapshot = await tx.get(projectRef);
    const current = { ...snapshot.data(), id: project.id } as Project;
    if (!snapshot.exists() || current.ownerUid !== uid) throw new Error('Obra indisponível.');
    if (current.status === 'Concluída') throw new Error('O cronograma da obra encerrada está consolidado.');
    if ((current.scheduleRevision ?? 0) !== (project.scheduleRevision ?? 0)) {
      throw new Error('O cronograma foi atualizado. Reabra o replanejamento para revisar as datas.');
    }

    const stages = await readProjectStages(tx, current, knownStages);
    const previousVersion = current.scheduleBaselineVersion ?? 1;
    const previousSnapshot = current.scheduleBaselineVersion ? await tx.get(scheduleBaselineRef(current.id, previousVersion)) : null;
    const previousBaseline = previousSnapshot?.data() as Omit<ScheduleBaseline, 'id'> | undefined;
    const materials = await readProjectCustomerMaterials(tx, current);
    const schedule = getProjectSchedule(current, stages, planningTodayISO(), materials);
    const cycle = describeScheduleCycle(stages, schedule.criticalPath);
    if (cycle) throw new Error(cycle);
    const endDate = schedule.forecastEndDate;
    if (!endDate) throw new Error('Cadastre as etapas e a data de início antes de replanejar.');

    if (previousVersion === 1 && !previousBaseline) {
      const startDate = current.startDate;
      const originalStages = getScheduleBaselineStages(stages);
      const originalWeeks = Math.max(0, ...originalStages.map((stage) => stage.startWeek + stage.durationWeeks));
      const originalEndDate = isValidISODate(current.baselineEndDate)
        ? current.baselineEndDate
        : addDaysISO(startDate, Math.ceil(originalWeeks * 7));
      tx.set(scheduleBaselineRef(current.id, 1), scheduleBaselineData(current.id, originalStages, originalEndDate, uid, actor));
    } else if (!previousBaseline) {
      throw new Error('A versão anterior está indisponível. Reabra o cronograma para revisar o histórico.');
    }

    const version = previousVersion + 1;
    tx.set(scheduleBaselineRef(current.id, version), scheduleBaselineData(
      current.id, getScheduleBaselineStages(stages, schedule), endDate, uid, actor, version, justification,
    ));
    tx.update(projectRef, {
      scheduleBaselineVersion: version,
      scheduleRevision: (current.scheduleRevision ?? 0) + 1,
      scheduleStageIds: stages.map((stage) => stage.id),
      forecastEndDate: endDate,
      updatedBy: actor, updatedAt: serverTimestamp(),
    });
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: 'projects',
      summary: clampStr(`Cronograma replanejado · ${current.name} · versão ${version}`, 240),
      beforeValue: formatDateBR(previousBaseline?.endDate ?? current.baselineEndDate),
      afterValue: formatDateBR(endDate), createdAt: serverTimestamp(),
    });
  });
}

export async function saveWorkInProgressLimit(uid: string, actor: ActorRole, projectId: string, limit: number) {
  validateWorkInProgressLimit(limit);
  const ref = doc(db, 'projects', projectId);
  const undo = await runTransaction(db, async (tx) => {
    const snapshot = await tx.get(ref);
    const project = snapshot.data() as Project | undefined;
    if (!project || project.ownerUid !== uid) throw new Error('Obra indisponível.');
    tx.update(ref, { workInProgressLimit: limit, updatedBy: actor, updatedAt: serverTimestamp() });
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: 'projects',
      summary: clampStr(`Limite de etapas em andamento · ${project.name}`, 240),
      beforeValue: String(project.workInProgressLimit ?? DEFAULT_WORK_IN_PROGRESS_LIMIT), afterValue: String(limit), createdAt: serverTimestamp(),
    });
    return prepareEditUndo(uid, actor, [{ ref, before: project, after: { workInProgressLimit: limit } }]);
  });
  publishEditUndo(undo);
}

export async function saveProjectStage(params: {
  uid: string; actor: ActorRole; project: Pick<Project, 'id' | 'scheduleRevision'>; knownStages: Pick<ProjectStage, 'id'>[]; restoringEdit?: boolean;
  onCommitted?: (scheduleRevision: number) => void;
} & ({ stageId?: string; payload: StagePayload } | { stageId: string; moveTo: StageStatus }
  | { stageId: string; fieldUpdate: FieldStageUpdate; operationId: string })): Promise<void> {
  const { uid, actor, project, knownStages } = params;
  const stageId = params.stageId ?? generateId('stg');
  const projectRef = doc(db, 'projects', project.id);
  const stageRef = doc(db, 'stages', stageId);
  const receiptRef = 'operationId' in params ? doc(db, 'fieldSync', params.operationId) : null;
  let committedRevision: number | undefined;
  const undo = await runTransaction(db, async (tx) => {
    committedRevision = undefined;
    if (receiptRef && (await tx.get(receiptRef)).exists()) return;
    const projectSnapshot = await tx.get(projectRef);
    const current = { ...projectSnapshot.data(), id: project.id } as Project;
    if (!projectSnapshot.exists() || current.ownerUid !== uid) {
      throw new Error('Obra indisponível.');
    }
    if (current.status === 'Concluída') throw new Error('As etapas desta obra já foram encerradas.');
    if (!receiptRef && (current.scheduleRevision ?? 0) !== (project.scheduleRevision ?? 0)) {
      throw new Error('O cronograma foi atualizado. Feche e reabra a etapa para revisar a versão atual.');
    }
    const stages = await readProjectStages(tx, current, knownStages);
    const materials = await readProjectCustomerMaterials(tx, current);
    const today = planningTodayISO();
    const beforeSchedule = getProjectSchedule(current, stages, today, materials);
    const previous = stages.find((stage) => stage.id === stageId);
    if (params.stageId && !previous) throw new Error('Etapa indisponível.');
    let payload: StagePayload;
    if ('fieldUpdate' in params) {
      if (!previous) throw new Error('Etapa indisponível.');
      const next = applyFieldStageUpdate(previous, params.fieldUpdate);
      const { id, ownerUid, createdAt, createdBy, updatedAt, updatedBy, ...fields } = next;
      payload = { ...fields, dependsOn: fields.dependsOn ?? [], checklistCompleted: fields.checklistCompleted ?? [] };
      if (!Number.isFinite(payload.progressPct) || payload.progressPct < 0 || payload.progressPct > 100) {
        throw new Error('Informe um progresso entre 0 e 100.');
      }
      if (payload.materialExpectedDate && !isValidISODate(payload.materialExpectedDate)) {
        throw new Error('Informe uma data válida para o material do cliente.');
      }
    } else if ('moveTo' in params) {
      if (!previous) throw new Error('Etapa indisponível.');
      const { id, ownerUid, createdAt, createdBy, updatedAt, updatedBy, ...fields } = previous;
      payload = { ...fields, status: params.moveTo, dependsOn: fields.dependsOn ?? [], checklistCompleted: fields.checklistCompleted ?? [] };
      if (previous.status === params.moveTo && !beforeSchedule.materials.blockedStages.has(stageId)) return;
    } else {
      payload = params.payload;
    }
    const { status } = payload;
    const forecastProgress = status === 'Concluída' ? 100
      : previous?.status === 'Concluída' && payload.progressPct === previous.progressPct ? 0 : payload.progressPct;
    payload = {
      ...payload, progressPct: forecastProgress,
      ...(!previous ? { wbsCode: payload.wbsCode || quickStageDefaults(stages).wbsCode, phase: payload.phase || quickStageDefaults(stages).phase } : {}),
      ...(!payload.popId ? { standardChecklist: standardStageChecklist(payload) } : {}),
      completedDate: status === 'Concluída'
        ? previous?.status === 'Concluída' ? previous.completedDate ?? ''
          : params.restoringEdit ? (isValidISODate(payload.completedDate) ? payload.completedDate : '') : today
        : '',
      delayCategory: normalizeDelayCategory(payload.delayCategory ?? ''),
      delayJustification: stageDelayReason(payload.delayCategory ?? '', payload.delayJustification),
    };
    if (payload.projectId !== project.id) throw new Error('A etapa pertence a outra obra.');
    if (!payload.wbsCode || !payload.phase || !payload.name) {
      throw new Error('Preencha o código, a fase e o nome do pacote de trabalho.');
    }
    if (!payload.popId) validateStandardChecklist(payload.standardChecklist!);
    if (![payload.startWeek, payload.durationWeeks].every((value) => Number.isInteger(value) && value >= 0)) {
      throw new Error('Informe semanas de início e de duração inteiras e não negativas.');
    }
    if (payload.dependsOn.length > 10) throw new Error('Selecione até 10 etapas predecessoras.');
    const others = stages.filter((stage) => stage.id !== stageId);
    if (others.some((stage) => stage.wbsCode === payload.wbsCode)) {
      throw new Error('Esse código EAP já existe nesta obra. Informe um código diferente.');
    }
    if (payload.dependsOn.some((id) => !stages.some((stage) => stage.id === id))) {
      throw new Error('Uma etapa predecessora está indisponível. Revise as dependências.');
    }
    const baselineBudgetedCost = previous?.baselineBudgetedCost ?? previous?.budgetedCost ?? payload.budgetedCost;
    const candidate = {
      ...payload, baselineBudgetedCost, id: stageId, ownerUid: uid,
      createdBy: previous?.createdBy ?? actor, updatedBy: actor,
    };
    const nextStages = [...others, candidate];
    const schedule = getProjectSchedule(current, nextStages, today, materials);
    const guardSchedule = candidate.status === 'Concluída' && previous?.status !== 'Concluída'
      ? getProjectSchedule(current, [...others, { ...candidate, status: 'A fazer' }], today, materials)
      : schedule;
    const advancing = ('moveTo' in params || candidate.status !== previous?.status) &&
      ['Em andamento', 'Em conferência', 'Concluída'].includes(candidate.status);
    if (guardSchedule.materials.blockedStages.has(stageId) &&
      (advancing || (previous && candidate.progressPct > previous.progressPct))) {
      throw new Error('A etapa está aguardando material do cliente. Atualize a entrega dos itens em atraso antes de avançar.');
    }
    const cycle = describeScheduleCycle(nextStages, schedule.criticalPath);
    if (cycle) throw new Error(cycle);
    const changedPop = Boolean(candidate.popId && candidate.popId !== previous?.popId);
    const retainedReview = candidate.status === 'Concluída' && previous?.status === 'Concluída' &&
      previous.popReview?.popId === candidate.popId ? previous.popReview : undefined;
    const readLivePop = candidate.popId && (changedPop || (candidate.status === 'Concluída' && !retainedReview));
    const popSnapshot = readLivePop ? await tx.get(doc(db, 'pops', candidate.popId)) : null;
    const livePop = popSnapshot?.exists() ? { ...popSnapshot.data(), id: candidate.popId } as Pop : undefined;
    if (readLivePop && (!livePop || livePop.ownerUid !== uid || !isPublishedPop(livePop))) {
      throw new Error('Vincule um POP publicado para conferir a etapa.');
    }
    const popReview = candidate.status === 'Concluída' && candidate.popId
      ? retainedReview ?? linkedPopChecklist({ ...candidate, popReview: null }, livePop) ?? null
      : null;
    const effectiveOthers = others.map((stage) => withMaterialHold(stage, schedule.materials.blockedStages));
    validateStageWorkflow(candidate, previous, effectiveOthers, current, popReview ?? undefined);
    const criteria = popReview?.acceptanceCriteria ?? (!candidate.popId ? payload.standardChecklist : undefined);
    if (criteria) payload.checklistCompleted = criteria.filter((item) => payload.checklistCompleted.includes(item));

    const oldEnd = previous ? beforeSchedule.details.get(stageId)?.terminoMaisCedo : undefined;
    const newEnd = schedule.details.get(stageId)?.terminoMaisCedo;
    const baselineEnd = previous ? (previous.baselineStartWeek ?? previous.startWeek) + (previous.baselineDurationWeeks ?? previous.durationWeeks) : undefined;
    const delayChanged = !previous || payload.delayCategory !== normalizeDelayCategory(previous.delayCategory ?? '') ||
      payload.delayJustification !== (previous.delayJustification ?? '').trim();
    const extended = oldEnd !== undefined && newEnd !== undefined && baselineEnd !== undefined &&
      newEnd > oldEnd && newEnd > baselineEnd;
    if (delayChanged || extended) validateStageDelay(candidate, extended || (
      baselineEnd !== undefined && newEnd !== undefined && newEnd > baselineEnd && delayChanged
    ));

    if (previous) {
      tx.update(stageRef, {
        ...payload, popReview,
        baselineStartWeek: previous.baselineStartWeek ?? previous.startWeek ?? payload.startWeek,
        baselineDurationWeeks: previous.baselineDurationWeeks ?? previous.durationWeeks ?? payload.durationWeeks,
        baselineBudgetedCost,
        updatedBy: actor, updatedAt: serverTimestamp(),
      });
    } else {
      tx.set(stageRef, {
        ...payload, popReview, baselineBudgetedCost: payload.budgetedCost,
        baselineStartWeek: schedule.details.get(stageId)!.inicioMaisCedo,
        ...auditFields(uid, actor),
      });
    }
    if (receiptRef) tx.set(receiptRef, { ...auditFields(uid, actor), projectId: project.id, stageId });
    const scheduleRevision = (current.scheduleRevision ?? 0) + 1;
    committedRevision = scheduleRevision;
    if (!previous || candidate.progressPct !== previous.progressPct || candidate.status !== previous.status) {
      const progress = calcularCurvaSObra(nextStages, schedule.referenceWeek, undefined, false, schedule.criticalPath);
      if (progress.possuiDados) {
        tx.set(doc(db, 'scheduleProgress', `${project.id}_r${scheduleRevision}`), {
          ...auditFields(uid, actor), projectId: project.id, scheduleRevision,
          date: planningTodayISO(), progressPct: progress.progressoRealizadoPct,
        });
      }
    }
    tx.update(projectRef, {
      forecastEndDate: schedule.forecastEndDate ?? current.forecastEndDate,
      scheduleRevision,
      scheduleStageIds: nextStages.map((stage) => stage.id),
      updatedBy: actor,
      updatedAt: serverTimestamp(),
    });
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: previous ? 'Atualização' : 'Criação',
      entityType: 'stages', summary: clampStr(`Etapa ${params.restoringEdit ? 'restaurada após desfazer' : previous ? 'atualizada' : 'criada'}: ${payload.name}`, 240),
      beforeValue: previous?.status ?? '', afterValue: clampStr([payload.status, payload.delayCategory, payload.delayJustification].filter(Boolean).join(' · '), 240),
      createdAt: serverTimestamp(),
    });
    if (!previous || !('payload' in params) || params.restoringEdit) return;
    const { id, ownerUid, createdBy, updatedBy, createdAt, updatedAt, ...previousFields } = previous;
    return () => saveProjectStage({
      uid, actor, project: { id: project.id, scheduleRevision }, knownStages: nextStages,
      stageId, payload: previousFields, restoringEdit: true,
    });
  });
  publishEditUndo(undo);
  if (committedRevision !== undefined) params.onCommitted?.(committedRevision);
}

type TransactionPayload = Omit<FinancialTransaction, keyof import('../types/pilotis').AuditMeta | 'id'>;
type LoanDetails = Pick<Debt, 'creditor' | 'debtType'> & Partial<Pick<Debt, 'remainingInstallments' | 'nextDueDate' | 'monthlyCost'>>;

function auditFields(uid: string, actor: ActorRole) {
  return {
    ownerUid: uid, createdBy: actor, updatedBy: actor,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  };
}

function validateTransaction(row: TransactionPayload) {
  const result = validarLancamentoFinanceiro({
    descricao: row.description, categoria: row.category,
    tipoInformado: row.entryKind, obraId: row.projectId, valor: row.amount,
  });
  const error = result.erroEmprestimoComoReceita ?? result.erroCentroCusto ?? result.erroValorOuDescricao;
  if (error) throw new Error(error);
  if (!isValidISODate(row.date) || (row.dueDate && !isValidISODate(row.dueDate))) {
    throw new Error('Informe uma data e um vencimento válidos.');
  }
}

function stageLoanInstallments(
  writer: { set(ref: DocumentReference, data: DocumentData): void }, uid: string, actor: ActorRole,
  debtId: string, creditor: string, principal: number, count: number, firstDue: string,
  center: { projectId: string; projectName?: string; paymentMethod?: string },
) {
  for (const part of loanInstallments(principal, count, firstDue)) {
    writer.set(doc(db, 'transactions', 'repay-' + debtId + '-' + part.number), {
      ...auditFields(uid, actor), debtId, entryKind: 'expense', category: 'Amortização de empréstimo',
      projectId: center.projectId, projectName: center.projectName || center.projectId,
      paymentMethod: center.paymentMethod || '', invoiceStatus: 'Não se aplica', source: 'manual',
      description: clampStr(creditor + ' · parcela ' + part.number + '/' + count, 200),
      date: part.dueDate, dueDate: part.dueDate, amount: part.amount, isForecast: true, status: 'A vencer',
    });
  }
}

export async function generateDebtPayables(uid: string, actor: ActorRole, id: string) {
  const ref = doc(db, 'debts', id);
  await runTransaction(db, async (tx) => {
    const debt = (await tx.get(ref)).data() as Debt | undefined;
    if (!debt || debt.ownerUid !== uid || debt.status === 'Quitada') throw new Error('Dívida indisponível.');
    const first = await tx.get(doc(db, 'transactions', 'repay-' + id + '-1'));
    if (first.exists()) return;
    stageLoanInstallments(tx, uid, actor, id, debt.creditor, debt.principalBalance, debt.remainingInstallments ?? 0,
      debt.nextDueDate ?? '', { projectId: 'Empresa' });
    tx.set(doc(db, 'auditLogs', generateId('aud')), { ownerUid: uid, registeredBy: actor, action: 'Criação',
      entityType: 'debts', entityId: id, summary: 'Parcelas da dívida lançadas em contas a pagar', createdAt: serverTimestamp() });
  });
}

function stageNewTransaction(
  writer: { set(ref: DocumentReference, data: DocumentData): void },
  uid: string,
  actor: ActorRole,
  row: TransactionPayload,
  id: string,
  loan?: LoanDetails,
) {
  const debtRef = row.entryKind === 'loan' ? doc(db, 'debts', 'debt-' + id) : null;
  if (debtRef) {
    if (loan?.remainingInstallments || loan?.nextDueDate) {
      stageLoanInstallments(writer, uid, actor, debtRef.id, loan.creditor, row.amount, loan.remainingInstallments ?? 0, loan.nextDueDate ?? '', row);
    }
    writer.set(debtRef, {
      creditor: clampStr(loan?.creditor || row.description, 140),
      debtType: loan?.debtType ?? 'Empréstimo bancário',
      ...(loan?.remainingInstallments != null ? { remainingInstallments: loan.remainingInstallments } : {}),
      ...(loan?.nextDueDate ? { nextDueDate: loan.nextDueDate } : {}),
      ...(loan?.monthlyCost != null ? { monthlyCost: loan.monthlyCost } : {}),
      principalBalance: row.amount,
      status: 'Em uso',
      ...auditFields(uid, actor),
    });
  }
  writer.set(doc(db, 'transactions', id), {
    ...row,
    ...(debtRef ? { debtId: debtRef.id } : {}),
    ...auditFields(uid, actor),
  });
}

export async function recordFinancialTransaction(
  uid: string, actor: ActorRole, row: TransactionPayload, receipt?: File, loan?: LoanDetails,
): Promise<void> {
  validateTransaction(row);
  if (!row.paymentMethod.trim()) throw new Error('Informe a forma de pagamento ou recebimento.');
  if (row.entryKind === 'loan' && !loan?.creditor.trim()) throw new Error('Informe o credor do empréstimo.');
  const receiptFile = receipt ? await readReceiptFile(receipt) : undefined;
  const id = generateId('tx');
  const batch = writeBatch(db);
  stageNewTransaction(batch, uid, actor, {
    ...row, ...(receiptFile ? { receiptFile } : {}),
  }, id, loan);
  batch.set(doc(db, 'auditLogs', generateId('aud')), {
    ownerUid: uid, registeredBy: actor, action: 'Criação', entityType: 'transactions',
    summary: clampStr('Lançamento ' + row.description + ' (' + formatBRL(row.amount) + ')', 240),
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

const RECEIPT_MAX_BYTES = 700 * 1024;

async function readReceiptFile(file: File) {
  if (file.size === 0 || file.size > RECEIPT_MAX_BYTES) {
    throw new Error('Anexe um comprovante de até 700 KB.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isPdf = bytes.length >= 5 && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
  const isPng = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  const isJpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const mimeType = isPdf ? 'application/pdf' : isPng ? 'image/png' : isJpeg ? 'image/jpeg' : '';
  if (!mimeType) throw new Error('Anexe um comprovante em PDF, PNG ou JPEG.');
  return { name: clampStr(file.name, 160), mimeType, content: Bytes.fromUint8Array(bytes) };
}

async function readInstallmentForReceipt(tx: Transaction, uid: string, installmentId: string) {
  const ref = doc(db, 'parcelas', installmentId);
  const snap = await tx.get(ref);
  if (!snap.exists()) throw new InstallmentValidationError('Parcela não encontrada.');
  const installment = snap.data() as Installment;
  if (installment.ownerUid !== uid || installment.status === 'Recebida') {
    throw new InstallmentValidationError('A parcela já foi recebida ou não pertence à empresa.');
  }

  let previousRef = installment.transactionId ? doc(db, 'transactions', installment.transactionId) : null;
  let previous = previousRef ? (await tx.get(previousRef)).data() as FinancialTransaction | undefined : undefined;
  if (!previous) {
    const matches = await receiptLookup<FinancialTransaction>(tx, uid, 'transactions', 'installmentId', installmentId);
    const usable = matches.filter((row) => row.entryKind === 'income' && !isReversalStatus(row.status));
    if (usable.length > 1) throw new InstallmentValidationError('Há recebimentos duplicados para a parcela. Nenhum valor foi alterado.');
    if (usable.length) { previous = usable[0]; previousRef = doc(db, 'transactions', usable[0].id); }
  }
  if (previous && (
    previous.ownerUid !== uid || previous.entryKind !== 'income' || isReversalStatus(previous.status) ||
    previous.projectId !== installment.projectId ||
    (previous.installmentId && previous.installmentId !== installmentId)
  )) {
    throw new InstallmentValidationError('O recebimento aponta para outro registro. Nenhum valor foi alterado.');
  }
  return { ref, installment, previousRef, previous };
}

function stageInstallmentReceipt(
  tx: Transaction,
  uid: string,
  actor: ActorRole,
  installmentId: string,
  context: Awaited<ReturnType<typeof readInstallmentForReceipt>>,
  receipt: { date: string; paymentMethod: string; statementKey?: string },
  newTransactionId = generateId('tx'),
) {
  const { ref, installment, previousRef, previous } = context;
  const txRef = previous && previousRef ? previousRef : doc(db, 'transactions', newTransactionId);
  const invoice = receiptState(previous, installment);
  const movement = {
    date: receipt.date,
    dueDate: installment.dueDate,
    amount: installment.amount,
    installmentId,
    isForecast: false,
    status: 'Recebido',
    invoiceStatus: invoice.invoiceStatus,
    ...(invoice.invoiceDetails ? { invoiceDetails: invoice.invoiceDetails } : {}),
    paymentMethod: receipt.paymentMethod,
    ...(receipt.statementKey ? { statementKey: receipt.statementKey } : {}),
    updatedBy: actor,
    updatedAt: serverTimestamp(),
  };
  if (previous && previousRef) {
    tx.update(txRef, movement);
  } else {
    tx.set(txRef, {
      ...auditFields(uid, actor), ...movement,
      entryKind: 'income',
      category: 'Receita de obra',
      description: clampStr('Parcela ' + installment.label + ' · ' + installment.projectName, 200),
      projectId: installment.projectId,
      projectName: installment.projectName || '',
      installmentLabel: installment.label,
      quoteId: installment.quoteId,
      source: 'orcamento',
    });
  }
  tx.update(ref, {
    status: 'Recebida', receivedDate: receipt.date, transactionId: txRef.id,
    invoiceStatus: invoice.invoiceStatus, ...(invoice.invoiceDetails ? { invoiceDetails: invoice.invoiceDetails } : {}),
    updatedBy: actor, updatedAt: serverTimestamp(),
  });
  tx.set(doc(db, 'auditLogs', generateId('aud')), {
    ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: 'parcelas',
    summary: clampStr('Parcela recebida: ' + installment.label + ' · ' + installment.projectName, 240),
    beforeValue: resolverStatusParcela({ status: installment.status, vencimento: installment.dueDate }, receipt.date),
    afterValue: 'Recebida · ' + formatDateBR(receipt.date) + ' · ' + formatBRL(installment.amount),
    createdAt: serverTimestamp(),
  });
}

export async function markInstallmentReceived(
  uid: string,
  actor: ActorRole,
  installment: Installment,
  date: string,
  paymentMethod: string,
): Promise<void> {
  if (!isValidISODate(date) || date > planningTodayISO() || !paymentMethod.trim()) {
    throw new InstallmentValidationError('Informe a data efetiva e a forma de recebimento.');
  }
  await runTransaction(db, async (tx) => {
    const context = await readInstallmentForReceipt(tx, uid, installment.id);
    stageInstallmentReceipt(tx, uid, actor, installment.id, context, {
      date, paymentMethod: clampStr(paymentMethod, 60),
    });
  });
}

function requireReversalReason(reason: string) {
  const trimmed = reason.trim();
  if (!trimmed || trimmed.length > 200) throw new Error('Informe um motivo de até 200 caracteres.');
  return trimmed;
}

function writeReversal(
  tx: Transaction, uid: string, actor: ActorRole, originalId: string,
  original: FinancialTransaction, reversalId: string, auditId: string, reason: string,
) {
  tx.update(doc(db, 'transactions', originalId), {
    status: 'Estornado', reversalId, reversalReason: reason, reversalAuditId: auditId,
    updatedBy: actor, updatedAt: serverTimestamp(),
  });
  tx.set(doc(db, 'transactions', reversalId), {
    ...auditFields(uid, actor),
    date: original.date, dueDate: original.dueDate || original.date,
    projectId: original.projectId, projectName: original.projectName || '',
    entryKind: original.entryKind, category: original.category, amount: original.amount,
    isForecast: original.isForecast, status: 'Estorno', invoiceStatus: 'Não se aplica',
    paymentMethod: original.paymentMethod || '',
    description: clampStr('Estorno · ' + original.description, 200),
    reversalOfId: originalId, reversalAuditId: auditId,
  });
}

function writeReversalAudit(
  tx: Transaction, uid: string, actor: ActorRole, auditId: string,
  entityType: 'parcelas' | 'transactions', entityId: string, description: string,
  beforeValue: string, reason: string,
) {
  tx.set(doc(db, 'auditLogs', auditId), {
    ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType, entityId,
    summary: clampStr(description, 240), beforeValue, afterValue: reason, createdAt: serverTimestamp(),
  });
}

export async function reverseFinancialMovement(uid: string, actor: ActorRole, id: string, reason: string) {
  const detail = requireReversalReason(reason);
  const reversalId = generateId('tx');
  const auditId = generateId('aud');
  await runTransaction(db, async (tx) => {
    const original = (await tx.get(doc(db, 'transactions', id))).data() as FinancialTransaction | undefined;
    if (!original || original.ownerUid !== uid || !canReverseMovement(original)) {
      throw new Error('Lançamento indisponível para estorno. Se for uma parcela, use Desfazer recebimento.');
    }
    const debtRef = original.entryKind === 'loan' && original.debtId ? doc(db, 'debts', original.debtId) : null;
    let debtKept = false;
    if (debtRef) {
      const debt = (await tx.get(debtRef)).data() as Debt | undefined;
      if (!debt || debt.ownerUid !== uid) throw new Error('A dívida vinculada está indisponível.');
      const repayments = await receiptLookup<FinancialTransaction>(tx, uid, 'transactions', 'debtId', debtRef.id);
      if (repayments.some((row) => row.id.startsWith('repay-') && row.status === 'Pago')) {
        throw new Error('Estorne as parcelas já pagas antes de estornar o empréstimo.');
      }
      debtKept = debtRef.id !== 'debt-' + id || debt.status !== 'Em uso' || debt.principalBalance !== original.amount;
      if (!debtKept) {
        tx.update(debtRef, {
          status: 'Quitada', principalBalance: 0, remainingInstallments: 0,
          updatedBy: actor, updatedAt: serverTimestamp(),
        });
      }
    }
    writeReversal(tx, uid, actor, id, original, reversalId, auditId, detail);
    writeReversalAudit(tx, uid, actor, auditId, 'transactions', id,
      (debtKept ? 'Estorno com dívida vinculada preservada · ' : 'Estorno · ') + original.description,
      original.status + ' · ' + formatBRL(original.amount), detail);
  });
}

export async function undoInstallmentReceipt(uid: string, actor: ActorRole, id: string, reason: string) {
  const detail = requireReversalReason(reason);
  const auditId = generateId('aud');
  const reversalId = generateId('tx');
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'parcelas', id);
    const installment = (await tx.get(ref)).data() as Installment | undefined;
    if (!installment || installment.ownerUid !== uid || installment.status !== 'Recebida') {
      throw new Error('A parcela precisa estar recebida para desfazer a baixa.');
    }
    if (installment.transactionId) {
      const original = (await tx.get(doc(db, 'transactions', installment.transactionId))).data() as FinancialTransaction | undefined;
      if (!original || original.ownerUid !== uid || !isActualReceipt(original) ||
        original.projectId !== installment.projectId || (original.installmentId && original.installmentId !== id)) {
        throw new Error('Revise o lançamento vinculado à parcela antes de desfazer o recebimento.');
      }
      writeReversal(tx, uid, actor, installment.transactionId, original, reversalId, auditId, detail);
    }
    tx.update(ref, {
      status: 'A vencer', receivedDate: '', transactionId: '', receiptReversalAuditId: auditId,
      updatedBy: actor, updatedAt: serverTimestamp(),
    });
    writeReversalAudit(tx, uid, actor, auditId, 'parcelas', id,
      'Recebimento desfeito · ' + installment.label + ' · ' + installment.projectName,
      'Recebida · ' + formatDateBR(installment.receivedDate) + ' · ' + formatBRL(installment.amount), detail);
  });
}

function stageTransactionSettlement(
  tx: Transaction, uid: string, actor: ActorRole, id: string,
  record: FinancialTransaction, date: string, statementKey?: string, paymentMethod?: string,
) {
  if (record.ownerUid !== uid || !record.isForecast || record.installmentId || record.entryKind === 'loan' || isReversalStatus(record.status)) {
    throw new Error('O lançamento já foi baixado ou deve ser recebido pela parcela.');
  }
  const status = record.entryKind === 'income' ? 'Recebido' : 'Pago';
  tx.update(doc(db, 'transactions', id), {
    date, dueDate: record.dueDate || record.date,
    status, isForecast: false, wasForecast: true,
    updatedBy: actor, updatedAt: serverTimestamp(),
    ...(paymentMethod ? { paymentMethod: clampStr(paymentMethod, 60) } : {}),
    ...(statementKey ? { statementKey, paymentMethod: 'Extrato' } : {}),
  });
  tx.set(doc(db, 'auditLogs', generateId('aud')), {
    ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: 'transactions',
    summary: clampStr('Baixa de lançamento: ' + record.description, 240),
    beforeValue: record.status, afterValue: status + ' · ' + formatDateBR(date), createdAt: serverTimestamp(),
  });
}

export async function settleFinancialTransaction(uid: string, actor: ActorRole, id: string, date: string) {
  if (!isValidISODate(date) || date > planningTodayISO()) throw new Error('Informe a data efetiva da baixa.');
  await runTransaction(db, async (tx) => {
    const record = await readPayable(tx, uid, id);
    stageTransactionSettlement(tx, uid, actor, id, record, date);
  });
}

async function readPayable(tx: Transaction, uid: string, id: string): Promise<FinancialTransaction> {
  const record = (await tx.get(doc(db, 'transactions', id))).data() as FinancialTransaction | undefined;
  if (!record || record.ownerUid !== uid) throw new Error('Lançamento não encontrado.');
  if (id.startsWith('repay-') && record.debtId) {
    const debt = (await tx.get(doc(db, 'debts', record.debtId))).data();
    if (!debt || debt.ownerUid !== uid || debt.status === 'Quitada') throw new Error('A dívida já foi encerrada.');
  }
  return record;
}

export type FinancialSettlementTarget = { kind: 'installment' | 'transaction'; id: string };
export async function settleFinancialBatch(uid: string, actor: ActorRole, targets: FinancialSettlementTarget[], date: string, paymentMethod: string) {
  if (!isValidISODate(date) || date > planningTodayISO() || !paymentMethod.trim()) throw new Error('Informe a data efetiva e a forma de pagamento.');
  if (!targets.length || targets.length > 10 || new Set(targets.map((row) => row.kind + ':' + row.id)).size !== targets.length) {
    throw new Error('Selecione de 1 a 10 registros distintos para a baixa.');
  }
  await runTransaction(db, async (tx) => {
    // Read every document before staging writes: the entire selection commits atomically.
    const contexts = await Promise.all(targets.map(async (target) => {
      if (target.kind === 'installment') return { target, installment: await readInstallmentForReceipt(tx, uid, target.id) };
      return { target, record: await readPayable(tx, uid, target.id) };
    }));
    for (const context of contexts) {
      if (context.installment) stageInstallmentReceipt(tx, uid, actor, context.target.id, context.installment, { date, paymentMethod: clampStr(paymentMethod, 60) });
      else stageTransactionSettlement(tx, uid, actor, context.target.id, context.record!, date, undefined, paymentMethod);
    }
  });
}

async function receiptLookup<T>(tx: Transaction, uid: string, name: string, field: string, value: string): Promise<(T & { id: string })[]> {
  const snapshots = await readAllPages(query(collection(db, name), where('ownerUid', '==', uid), where(field, '==', value)));
  const current = await Promise.all(snapshots.map((row) => tx.get(row.ref)));
  return current.filter((row) => row.exists()).map((row) => ({ ...row.data(), id: row.id } as T & { id: string }));
}
async function resolveReceipt(tx: Transaction, uid: string, target: InvoiceReceiptTarget) {
  return resolveReceiptInvoiceTarget(uid, target, {
    transaction: async (id) => (await tx.get(doc(db, 'transactions', id))).data() as FinancialTransaction | undefined,
    installment: async (id) => (await tx.get(doc(db, 'parcelas', id))).data() as Installment | undefined,
    transactionsForInstallment: (id) => receiptLookup<FinancialTransaction>(tx, uid, 'transactions', 'installmentId', id),
    installmentsForTransaction: (id) => receiptLookup<Installment>(tx, uid, 'parcelas', 'transactionId', id),
  });
}
function writeReceiptSynchronization(tx: Transaction, uid: string, actor: ActorRole, row: Awaited<ReturnType<typeof resolveReceipt>>, correction: ReceiptCorrection) {
  const plan = receiptSynchronization(row, generateId('tx'), correction);
  const audit = { updatedBy: actor, updatedAt: serverTimestamp() };
  if (row.transaction) tx.update(doc(db, 'transactions', plan.transactionId), { ...plan.transactionPatch, ...audit });
  else tx.set(doc(db, 'transactions', plan.transactionId), { ...plan.newTransaction!, ...auditFields(uid, actor) });
  if (plan.installmentPatch) tx.update(doc(db, 'parcelas', row.installmentId), { ...plan.installmentPatch, ...audit });
  return plan;
}
export async function correctReceipt(uid: string, actor: ActorRole, target: InvoiceReceiptTarget, correction: ReceiptCorrection) {
  if (correction.date !== undefined && (!isValidISODate(correction.date) || correction.date > planningTodayISO()) ||
    correction.amount !== undefined && (!Number.isFinite(correction.amount) || roundCents(correction.amount) <= 0) ||
    correction.dueDate !== undefined && !isValidISODate(correction.dueDate) ||
    correction.paymentMethod !== undefined && !correction.paymentMethod.trim()) throw new Error('Confira data, valor, vencimento e forma do recebimento.');
  if (correction.invoiceDetails) throw new Error('Registre a nota fiscal pela ação de nota fiscal.');
  await runTransaction(db, async (tx) => {
    const row = await resolveReceipt(tx, uid, target);
    const before = receiptState(row.transaction, row.installment);
    const changes = { ...correction, ...(correction.amount !== undefined ? { amount: roundCents(correction.amount) } : {}),
      ...(correction.paymentMethod !== undefined ? { paymentMethod: clampStr(correction.paymentMethod.trim(), 60) } : {}) };
    const plan = writeReceiptSynchronization(tx, uid, actor, row, changes);
    tx.set(doc(db, 'auditLogs', generateId('aud')), { ownerUid: uid, registeredBy: actor, action: 'Atualização',
      entityType: row.installment ? 'parcelas' : 'transactions', entityId: row.installmentId || row.transactionId,
      summary: 'Recebimento sincronizado', beforeValue: [before.date, formatBRL(before.amount), before.dueDate, before.paymentMethod, before.invoiceStatus].join(' · '),
      afterValue: [plan.state.date, formatBRL(plan.state.amount), plan.state.dueDate, plan.state.paymentMethod, plan.state.invoiceStatus].join(' · '), createdAt: serverTimestamp() });
  });
}
export async function correctInstallmentReceipt(uid: string, actor: ActorRole, id: string, date: string, paymentMethod: string, amount?: number) {
  return correctReceipt(uid, actor, { installmentId: id }, { date, paymentMethod, ...(amount !== undefined ? { amount } : {}) });
}

export async function markReceiptInvoiceIssued(uid: string, actor: ActorRole, target: InvoiceReceiptTarget): Promise<void> {
  await runTransaction(db, async (tx) => {
    const row = await resolveReceipt(tx, uid, target);
    const { transaction, installment, transactionId, installmentId } = row;

    const previous = receiptState(transaction, installment).invoiceStatus;
    if (previous === 'Não se aplica') throw new Error('A nota está registrada como “Não se aplica” no Financeiro.');
    writeReceiptSynchronization(tx, uid, actor, row, { invoiceStatus: 'Emitida' });
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: installment ? 'parcelas' : 'transactions',
      summary: clampStr('Nota fiscal emitida · ' + (transaction?.description || installment?.label || 'Recebimento'), 240),
      beforeValue: previous || 'A emitir', afterValue: 'Emitida', createdAt: serverTimestamp(),
    });
  });
}

export function markInstallmentInvoiceIssued(uid: string, actor: ActorRole, installment: Installment) {
  return markReceiptInvoiceIssued(uid, actor, { installmentId: installment.id });
}

export async function saveComplianceItem(
  uid: string, actor: ActorRole, payload: ComplianceDraft, itemId?: string, file?: File,
) {
  const normalized = prepareComplianceDraft(payload);
  const id = itemId ?? generateId('cmp');
  const ref = doc(db, 'complianceItems', id);
  if (file) {
    const previous = itemId ? (await getDoc(ref)).data() as ComplianceItem | undefined : undefined;
    if (itemId && (!previous || previous.ownerUid !== uid)) throw new Error('Registro de conformidade indisponível.');
    const { uploadComplianceAttachment } = await import('./complianceAttachmentService');
    const row = await uploadComplianceAttachment(id, actor, normalized, file, Boolean(itemId), previous?.attachmentId ?? '');
    publishEditUndo(previous ? prepareEditUndo(uid, actor, [{ ref, before: previous, after: row }]) : undefined);
    return;
  }

  const undo = await runTransaction(db, async (tx) => {
    const previous = itemId ? (await tx.get(ref)).data() as ComplianceItem | undefined : undefined;
    if (itemId && (!previous || previous.ownerUid !== uid || previous.kind !== payload.kind)) {
      throw new Error('Registro de conformidade indisponível.');
    }
    const project = normalized.projectId ? (await tx.get(doc(db, 'projects', normalized.projectId))).data() as Project | undefined : undefined;
    if (normalized.projectId && (!project || project.ownerUid !== uid)) throw new Error('Obra indisponível.');
    const fileName = previous?.attachmentId ? previous.fileName : normalized.fileName;
    if (normalized.status === 'Anexado' && !fileName) throw new Error('Anexe um arquivo ou informe a referência do documento.');
    const row = { ...normalized, projectName: project?.name ?? '', fileName };

    if (previous) tx.update(ref, { ...row, updatedBy: actor, updatedAt: serverTimestamp() });
    else tx.set(ref, { ...row, ...auditFields(uid, actor) });
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: previous ? 'Atualização' : 'Criação', entityType: 'complianceItems',
      summary: clampStr('Conformidade · ' + normalized.title, 240),
      beforeValue: previous?.status ?? '', afterValue: normalized.status, createdAt: serverTimestamp(),
    });
    return previous ? prepareEditUndo(uid, actor, [{ ref, before: previous, after: row }]) : undefined;
  });
  publishEditUndo(undo);
}

export async function linkProjectClient(uid: string, actor: ActorRole, projectId: string, clientId: string) {
  const ref = doc(db, 'projects', projectId);
  const clientRef = doc(db, 'clients', clientId);
  const undo = await runTransaction(db, async (tx) => {
    const [projectSnap, clientSnap] = await Promise.all([tx.get(ref), tx.get(clientRef)]);
    const project = projectSnap.data() as Project | undefined;
    const client = clientSnap.data() as Client | undefined;
    if (!project || project.ownerUid !== uid || project.archive || project.clientId) {
      throw new Error('Selecione uma obra ativa sem cadastro de cliente vinculado.');
    }
    if (!client || client.ownerUid !== uid || client.archive) throw new Error('Selecione um cliente ativo.');
    const change = { clientId, clientName: client.name };
    tx.update(ref, { ...change, updatedBy: actor, updatedAt: serverTimestamp() });
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: 'projects', entityId: projectId,
      summary: 'Cliente vinculado à obra', beforeValue: project.clientName || '', afterValue: client.name, createdAt: serverTimestamp(),
    });
    return prepareEditUndo(uid, actor, [{ ref, before: project, after: change }]);
  });
  publishEditUndo(undo);
}

export async function createProjectFromTemplate(
  uid: string,
  actor: ActorRole,
  params: {
    name: string;
    clientName: string;
    type: ProjectType;
    contractKind?: ProjectContractKind;
    contractValue: number;
    costBudget: number;
    startDate: string;
    estimatedMonths?: number;
    pops: Pop[];
  }
): Promise<string> {
  if (!params.name.trim() || !Number.isFinite(params.contractValue) || params.contractValue < 0) {
    throw new Error('Informe o nome da obra e um valor de contrato válido.');
  }
  validateScheduleInput(params.startDate, params.estimatedMonths, params.costBudget);
  const projectId = generateId('proj');
  const contractKind = params.contractKind ?? (params.type === 'Obra satélite' ? 'Satélite' : 'Principal');
  const project: Project = {
    id: projectId,
    ...auditFields(uid, actor),
    name: clampStr(params.name, 160),
    quoteId: '',
    clientId: '',
    clientName: clampStr(params.clientName, 140),
    type: params.type,
    contractKind,
    planningStatus: 'Cronograma criado',
    contractValue: roundCents(params.contractValue),
    budgetedLabor: 0,
    budgetedSubcontract: 0,
    budgetedEquipment: 0,
    budgetedBdi: 0,
    budgetedTax: 0,
    startDate: params.startDate,
    baselineEndDate: '',
    forecastEndDate: '',
    status: 'Em execução',
    contractSigned: false,
    warrantyStartDate: '',
  };
  const { stages, endDate } = buildScheduleStages(uid, actor, project, params.type, params.estimatedMonths, params.costBudget, params.pops);
  const { id, ...record } = project;
  const batch = writeBatch(db);
  batch.set(doc(db, 'projects', id), {
    ...record, baselineEndDate: endDate, forecastEndDate: endDate,
    scheduleRevision: 1, scheduleBaselineVersion: 1, scheduleStageIds: stages.map((stage) => stage.id),
  });
  for (const { id, ...stage } of stages) {
    batch.set(doc(db, 'stages', id), { ...stage, ...auditFields(uid, actor) });
  }
  batch.set(scheduleBaselineRef(projectId, 1), scheduleBaselineData(projectId, getScheduleBaselineStages(stages), endDate, uid, actor));
  batch.set(doc(db, 'auditLogs', generateId('aud')), {
    ownerUid: uid, registeredBy: actor, action: 'Criação', entityType: 'projects',
    summary: clampStr(`Obra (${contractKind}) criada a partir do modelo ${params.type}: ${params.name}`, 240),
    createdAt: serverTimestamp(),
  });
  await batch.commit();
  return projectId;
}

export async function importTransactionsBatch(
  uid: string,
  actor: ActorRole,
  rows: Array<Omit<FinancialTransaction, 'id' | 'ownerUid' | 'createdBy' | 'createdAt' | 'updatedBy' | 'updatedAt'>>,
  sourceLabel: string
): Promise<void> {
  const batch = writeBatch(db);
  for (const row of rows) {
    validateTransaction(row);
    stageNewTransaction(batch, uid, actor, row, generateId('tx'));
  }
  batch.set(doc(db, 'auditLogs', generateId('aud')), {
    ownerUid: uid,
    registeredBy: actor,
    action: 'Importação',
    entityType: 'transactions',
    summary: clampStr(`${rows.length} movimento(s) importado(s) via ${sourceLabel}`, 240),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'transactions/import');
  }
}

interface StatementImportRow {
  movement: TransactionPayload;
  installmentId?: string;
  settleTransactionId?: string;
}

export async function importBankStatement(uid: string, actor: ActorRole, rows: StatementImportRow[]) {
  const ids = new Set<string>();
  const targets = new Set<string>();
  if (!rows.length) return;
  const prepared = await Promise.all(rows.map(async ({ movement, installmentId, settleTransactionId }) => {
    validateTransaction(movement);
    if (!movement.statementKey || movement.date > todayISO()) throw new Error('Revise a data e a identificação no extrato.');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(movement.statementKey));
    const id = 'stmt-' + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const target = installmentId ? 'installment/' + installmentId : settleTransactionId ? 'movement/' + settleTransactionId : '';
    if (ids.has(id) || (target && targets.has(target))) throw new Error('Existem movimentos ou vínculos duplicados na seleção.');
    ids.add(id);
    if (target) targets.add(target);
    return { movement, installmentId, settleTransactionId, id };
  }));

  await runTransaction(db, async (tx) => {
    const existing = await Promise.all(prepared.map(async (row) => {
      if (row.installmentId) {
        return { installment: await readInstallmentForReceipt(tx, uid, row.installmentId) };
      }
      if (row.settleTransactionId) {
        return { transaction: await readPayable(tx, uid, row.settleTransactionId) };
      }
      return {};
    }));

    prepared.forEach(({ movement, installmentId, settleTransactionId, id }, index) => {
      const { installment, transaction } = existing[index];
      if (installmentId && installment) {
        const record = installment.installment;
        if (movement.entryKind !== 'income' || movement.amount !== record.amount || movement.projectId !== record.projectId) {
          throw new Error('A parcela mudou ou não corresponde ao movimento do extrato.');
        }
        stageInstallmentReceipt(tx, uid, actor, installmentId, installment, {
          date: movement.date, paymentMethod: 'Extrato', statementKey: movement.statementKey,
        }, id);
      } else if (settleTransactionId && transaction) {
        if (movement.entryKind !== transaction.entryKind || movement.amount !== transaction.amount ||
            movement.projectId !== transaction.projectId) {
          throw new Error('O lançamento previsto mudou. Revise a conciliação.');
        }
        stageTransactionSettlement(tx, uid, actor, settleTransactionId, transaction, movement.date, movement.statementKey);
      } else {
        stageNewTransaction(tx, uid, actor, movement, id);
      }
    });
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: 'Importação', entityType: 'transactions',
      summary: prepared.length + ' movimento(s) conciliado(s) ou importado(s) via extrato.',
      createdAt: serverTimestamp(),
    });
  });
}

export function subscribeEmployeeOccurrences(
  uid: string, employeeId: string, onChange: (rows: EmployeeOccurrence[]) => void, onError: () => void,
): Unsubscribe {
  return listenToPages(
    query(collection(db, 'employees', employeeId, 'occurrences'), where('ownerUid', '==', uid)),
    (rows) => onChange(rows.map((item) => ({ ...item.data(), id: item.id }) as EmployeeOccurrence)
      .sort((a, b) => b.date.localeCompare(a.date))),
    onError,
  );
}

export async function recordEmployeeOccurrence(
  uid: string, employeeId: string, actor: ActorRole, kind: EmployeeOccurrenceKind, date: string, description: string,
) {
  if (!isValidISODate(date) || date > todayISO() || !description.trim()) {
    throw new Error('Informe a data e a descrição da ocorrência.');
  }
  const batch = writeBatch(db);
  batch.set(doc(db, 'employees', employeeId, 'occurrences', generateId('occ')), {
    ...auditFields(uid, actor), kind, date, description: clampStr(description, 1000),
  });
  batch.set(doc(db, 'auditLogs', generateId('aud')), {
    ownerUid: uid, registeredBy: actor, action: 'Criação', entityType: 'employee-occurrence',
    summary: 'Ocorrência registrada: ' + kind + ' em ' + formatDateBR(date), createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function submitTeamPayroll(
  uid: string, actor: ActorRole, data: PilotisDataState, month: string, dueDate: string,
) {
  if (!isValidISODate(dueDate) || dueDate < month + '-01') {
    throw new Error('Informe um vencimento válido a partir do mês de referência.');
  }
  const posted = data.transactions.filter((row) => row.source === 'folha' && (row.payrollPeriod || row.installmentLabel || row.date.slice(0, 7)) === month);
  const payroll = calculateTeamPayroll(data, month);
  const lines = payroll.lines.filter((line) => !posted.some((row) => !row.payrollEmployeeId || row.payrollEmployeeId === line.employeeId));
  if (payroll.conflicts.length) throw new Error('Resolva os conflitos de alocação deste mês antes de enviar.');
  if (lines.length === 0) throw new Error('Sem valores de folha para esta competência.');
  if (lines.length >= 500) throw new Error('Esta folha excede o limite de lançamentos por envio.');
  const batch = writeBatch(db);
  for (const line of lines) {
    const payload: TransactionPayload = {
      date: dueDate, dueDate, description: clampStr(line.category + ' · ' + line.employeeName + (line.vacation ? ' · Férias' : ''), 200),
      entryKind: 'expense', category: line.category, projectId: line.projectId, projectName: line.projectName,
      amount: line.amount, isForecast: true, status: 'A vencer', invoiceStatus: 'Não se aplica',
      paymentMethod: line.paymentMethod, installmentLabel: month, quoteId: '', debtId: '', source: 'folha',
      payrollEmployeeId: line.employeeId, payrollPeriod: month, payrollBase: line.base,
      payrollCharges: line.charges ?? 0, payrollProvisions: line.provisions ?? 0,
    };
    const id = 'salary-' + line.employeeId + '-' + month + '-' + line.projectId + '-' + Number(line.vacation);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
    stageNewTransaction(batch, uid, actor, payload, 'salary-' + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''));
  }
  // Audit records are create-only. This key prevents duplicate sends even across sessions.
  batch.set(doc(db, 'auditLogs', 'payroll-' + uid + '-' + month + (posted.length ? '-' + posted.length : '')), {
    ownerUid: uid, registeredBy: actor, action: 'Criação', entityType: 'payroll',
    summary: 'Folha ' + month + ' enviada: ' + lines.length + ' lançamento(s) · ' + formatBRL(lines.reduce((sum, line) => sum + line.amount, 0)),
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function saveWeeklyAllocation(
  uid: string, actor: ActorRole, employee: Employee, week: string,
  target: { status: Allocation['status']; projectId: string; projectName: string; stageId?: string },
  allocations: Allocation[],
  preventConflictingAssignment = false,
) {
  if (!isValidISODate(week) || weekStartingOn(week) !== week) {
    throw new Error('Escolha a segunda-feira de início da semana.');
  }
  const canonicalId = 'alloc-' + employee.id + '-' + week;
  const legacyIds = allocations.filter((item) => item.id !== canonicalId &&
    item.ownerUid === uid && item.employeeId === employee.id && item.weekStart === week).map((item) => item.id);
  const ref = doc(db, 'allocations', canonicalId);
  const undo = await runTransaction(db, async (tx) => {
    const rows = await Promise.all([canonicalId, ...new Set(legacyIds)].map(async (id) => {
      const snapshot = await tx.get(doc(db, 'allocations', id));
      return snapshot.exists() ? { ...snapshot.data(), id } as Allocation : null;
    }));
    const existing = rows.filter((row): row is Allocation => row !== null);
    const [previous, ...duplicates] = existing;
    const weekEnd = addDaysISO(week, 6);
    const projectIds = [...new Set([target.projectId, employee.currentProjectId, ...existing.map((item) => item.projectId)]
      .filter((id) => /^[a-zA-Z0-9_-]+$/.test(id)))];
    const projects = await readClosureRows<Project>(tx, projectIds.map((id) => doc(db, 'projects', id)));
    const locate = (id: string) => projects.find((project) => project.id === id);
    const targetProject = locate(target.projectId);
    if (targetProject && (targetProject.archive || isReleasedProject(targetProject, weekEnd))) throw new Error('Esta obra está encerrada nesta semana.');
    const activeRows = existing.filter((item) => {
      const project = locate(item.projectId);
      return item.status === 'Férias' || !project || !isReleasedProject(project, weekEnd);
    });
    const recordedBeforeClosure = existing.filter((item) => {
      if (item.status !== 'Obra') return false;
      const project = locate(item.projectId);
      const closed = project?.closureDate || project?.warrantyStartDate;
      return Boolean(project?.status === 'Concluída' && closed && closed > (item.effectiveFrom || week) && closed <= weekEnd);
    });
    const defaultProject = existing.length === 0 ? locate(employee.currentProjectId) : undefined;
    const effectiveFrom = [previous?.effectiveFrom ?? week,
      ...recordedBeforeClosure.map((item) => locate(item.projectId)?.closureDate || locate(item.projectId)?.warrantyStartDate || week),
      defaultProject?.status === 'Concluída' ? (defaultProject.closureDate || defaultProject.warrantyStartDate) : '',
    ].filter((date) => date && date <= weekEnd).sort().at(-1) ?? week;
    const stageId = target.status === 'Obra' ? target.stageId ?? '' : '';
    const liveEmployee = (await tx.get(doc(db, 'employees', employee.id))).data() as Employee | undefined;
    if (!liveEmployee || liveEmployee.ownerUid !== uid || liveEmployee.archive) throw new Error('Colaborador indisponível.');
    if (target.status === 'Obra' && target.projectId !== 'Sem obra' && (!targetProject || targetProject.ownerUid !== uid)) {
      throw new Error('Obra indisponível para alocação.');
    }
    const stage = stageId ? (await tx.get(doc(db, 'stages', stageId))).data() as ProjectStage | undefined : undefined;
    if (stageId) {
      if (!stage || stage.ownerUid !== uid || stage.projectId !== target.projectId) throw new Error('Escolha uma etapa desta obra.');
      const availability = resolveTeamWeek(liveEmployee, week, { employees: [liveEmployee], allocations: [], projects: [] });
      if (!availability.started || availability.vacation || (preventConflictingAssignment && activeRows.some((row) => row.status === 'Férias'))) {
        throw new Error('O colaborador está indisponível nesta semana. Confira a alocação e as férias em Equipe.');
      }
      if (preventConflictingAssignment && activeRows.some((row) =>
        (row.projectId !== target.projectId && row.projectId !== 'Sem obra') || (row.stageId && row.stageId !== stageId),
      )) throw new Error('Conflito de alocação nesta semana. Resolva a atribuição existente na aba Equipe.');
    }
    const historical = recordedBeforeClosure.find((item) => item.id === canonicalId);
    if (historical) {
      const { id, ownerUid, createdBy, createdAt, updatedAt, updatedBy, ...snapshot } = historical;
      tx.set(doc(db, 'allocations', generateId('alloc_history')), { ...snapshot, ...auditFields(uid, actor) });
    }
    const row = { ...target, stageId, effectiveFrom, employeeId: employee.id, employeeName: liveEmployee.name, weekStart: week };
    if (previous?.id === canonicalId) {
      tx.update(ref, { ...row, updatedBy: actor, updatedAt: serverTimestamp() });
    } else {
      tx.set(ref, { ...row, ...auditFields(uid, actor) });
      if (previous && !recordedBeforeClosure.includes(previous)) tx.delete(doc(db, 'allocations', previous.id));
    }
    for (const duplicate of duplicates) {
      if (!recordedBeforeClosure.includes(duplicate)) tx.delete(doc(db, 'allocations', duplicate.id));
    }
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: previous ? 'Atualização' : 'Criação', entityType: 'allocations',
      summary: clampStr('Alocação de ' + employee.name + ' na semana de ' + formatDateBR(week), 240),
      beforeValue: clampStr(existing.map((item) => [item.projectName, item.stageId].filter(Boolean).join(' · ')).join(' / '), 240),
      afterValue: clampStr([target.projectName, stage?.name].filter(Boolean).join(' · '), 240), createdAt: serverTimestamp(),
    });
    return previous?.id === canonicalId && !historical && !duplicates.length
      ? prepareEditUndo(uid, actor, [{ ref, before: previous, after: row }]) : undefined;
  });
  publishEditUndo(undo);
}

function workDocuments(uid: string, projectId: string, name: string) {
  return readAllPages(query(collection(db, name), where('ownerUid', '==', uid), where('projectId', '==', projectId)));
}

async function readClosureRows<T>(tx: Transaction, refs: DocumentReference[]): Promise<T[]> {
  const snapshots = await Promise.all(refs.map((ref) => tx.get(ref)));
  return snapshots.filter((row) => row.exists()).map((row) => ({ ...row.data(), id: row.id } as T));
}

const newFollowUp = {
  testimonialRequestedAt: '', referralRequestedAt: '', testimonial: '', referrals: '',
  marketingPhotos: [], authorizationNote: '',
};

async function verifyMarketingPhotos(
  tx: Transaction, uid: string, projectId: string, photos: MarketingPhotoRef[], authorizationNote: string,
) {
  if (photos.length > 100 || authorizationNote.trim().length > 500 || (photos.length && !authorizationNote.trim())) {
    throw new Error('Registre a autorização para as fotos selecionadas (até 100).');
  }
  const logIds = [...new Set(photos.map((photo) => photo.logId))];
  const logs = await readClosureRows<DailyLog>(tx, logIds.map((id) => doc(db, 'dailyLogs', id)));
  if (photos.some((photo) => !logs.some((log) => log.id === photo.logId && log.ownerUid === uid &&
      log.projectId === projectId && log.photoIds?.includes(photo.photoId)))) {
    throw new Error('Uma das fotos selecionadas está indisponível nesta obra.');
  }
}

export async function closeProject(
  uid: string, actor: ActorRole, projectId: string,
  marketingPhotos: MarketingPhotoRef[] = [], authorizationNote = '',
  pendingReason = '',
) {
  const [stages, installments, transactions, documents] = await Promise.all(
    ['stages', 'parcelas', 'transactions', 'complianceItems'].map((name) => workDocuments(uid, projectId, name)),
  );
  const projectRef = doc(db, 'projects', projectId);
  const date = planningTodayISO();
  return runTransaction(db, async (tx) => {
    const project = (await tx.get(projectRef)).data() as Omit<Project, 'id'> | undefined;
    if (!project || project.ownerUid !== uid) throw new Error('Obra indisponível.');
    const current = { ...project, id: projectId };
    if (current.status !== 'Em execução') throw new Error('A obra precisa estar em execução para ser encerrada.');

    const refs = (snapshots: typeof stages) => snapshots.map((item) => item.ref);
    const stageRefs = current.scheduleStageIds?.map((id) => doc(db, 'stages', id)) ?? refs(stages);
    const [currentStages, currentInstallments, currentTransactions, currentDocuments, client] = await Promise.all([
      readClosureRows<ProjectStage>(tx, stageRefs),
      readClosureRows<Installment>(tx, refs(installments)),
      readClosureRows<FinancialTransaction>(tx, refs(transactions)),
      readClosureRows<ComplianceItem>(tx, refs(documents)),
      current.clientId ? tx.get(doc(db, 'clients', current.clientId)) : Promise.resolve(null),
    ]);
    if (currentStages.length !== stageRefs.length) throw new Error('Há etapas indisponíveis. Revise o cronograma antes de encerrar.');
    const popIds = [...new Set(currentStages.filter((stage) => stage.popReview?.popId !== stage.popId).map((stage) => stage.popId).filter(Boolean))];
    const pops = await readClosureRows<Pop>(tx, popIds.map((id) => doc(db, 'pops', id)));
    const review = getClosureReview(current, {
      stages: currentStages, installments: currentInstallments, transactions: currentTransactions,
      complianceItems: currentDocuments, pops,
    }, date);
    if (!review.canCloseWithPending) {
      throw new Error('Conclua as etapas antes de encerrar: ' + review.blockers.map((item) => item.label).join(', ') + '.');
    }
    const reason = pendingReason.trim();
    if (review.pending.length && (!reason || reason.length > 300)) throw new Error('Para encerrar com pendências, informe um motivo de até 300 caracteres: ' + review.pending.map((item) => item.label).join(', ') + '.');
    if (review.pending.length > 100) throw new Error('Regularize os documentos até restarem no máximo 100 pendências para registrar o encerramento.');

    await verifyMarketingPhotos(tx, uid, projectId, marketingPhotos, authorizationNote);
    tx.set(doc(db, 'projectClosures', projectId), { ...auditFields(uid, actor), projectId, date, dre: review.dre,
      pendingIds: review.pending.map((item) => item.id),
      pendingDescriptions: review.pending.map((item) => clampStr(item.label + ' · ' + item.detail, 1000)),
      pendingReason: review.pending.length ? reason : '',
    });
    tx.set(doc(db, 'projectFollowUps', projectId), {
      ...auditFields(uid, actor), projectId, ...newFollowUp, marketingPhotos, authorizationNote: authorizationNote.trim(),
    });
    tx.update(projectRef, {
      status: 'Concluída', closureDate: date, warrantyStartDate: date,
      updatedBy: actor, updatedAt: serverTimestamp(),
    });
    if (client?.exists() && client.data().ownerUid === uid && !client.data().archive) {
      tx.update(client.ref, { status: 'Em garantia', updatedBy: actor, updatedAt: serverTimestamp() });
    }
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: 'projects',
      summary: clampStr('Encerramento da obra ' + current.name, 240),
      beforeValue: current.status, afterValue: 'Concluída · Garantia iniciada' + (review.pending.length
        ? ' · Pendências: ' + review.pending.map((item) => item.label).join(', ') + ' · Motivo: ' + reason : ''), createdAt: serverTimestamp(),
    });
    return review.dre;
  });
}

export async function regularizeClosedStageChecklist(uid: string, actor: ActorRole, stageId: string, checked: string[]) {
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'stages', stageId);
    const stage = (await tx.get(ref)).data() as ProjectStage | undefined;
    if (!stage || stage.ownerUid !== uid || stage.status !== 'Concluída') throw new Error('Etapa indisponível para regularização.');
    const project = (await tx.get(doc(db, 'projects', stage.projectId))).data() as Project | undefined;
    const closure = (await tx.get(doc(db, 'projectClosures', stage.projectId))).data();
    if (!project || project.ownerUid !== uid || project.status !== 'Concluída' || !closure?.pendingIds?.includes('quality')) throw new Error('Selecione um checklist pendente do encerramento.');
    const pop = stage.popId && stage.popReview?.popId !== stage.popId
      ? (await tx.get(doc(db, 'pops', stage.popId))).data() as Pop | undefined : undefined;
    const review = linkedPopChecklist(stage, pop ? { ...pop, id: stage.popId } : undefined);
    if (!review || !review.acceptanceCriteria.every((item) => checked.includes(item))) throw new Error('Confira todos os critérios do POP publicado antes de confirmar.');
    tx.update(ref, { checklistCompleted: review.acceptanceCriteria, popReview: stage.popId ? review : null,
      ...(!stage.popId ? { standardChecklist: review.acceptanceCriteria } : {}), updatedBy: actor, updatedAt: serverTimestamp() });
    tx.set(doc(db, 'auditLogs', generateId('aud')), { ownerUid: uid, registeredBy: actor, action: 'Atualização', entityType: 'stages', entityId: stageId,
      summary: clampStr('Checklist regularizado após encerramento: ' + stage.name, 240), beforeValue: (stage.checklistCompleted || []).join('; '),
      afterValue: review.acceptanceCriteria.join('; '), createdAt: serverTimestamp() });
  });
}

type FollowUpPayload = Omit<ProjectFollowUp, keyof import('../types/pilotis').AuditMeta | 'id' | 'projectId'>;

export async function saveProjectFollowUp(uid: string, actor: ActorRole, projectId: string, payload: FollowUpPayload) {
  const { testimonial, referrals, authorizationNote, marketingPhotos, testimonialRequestedAt, referralRequestedAt } = payload;
  if (testimonial.trim().length > 3000 || referrals.trim().length > 2000 || authorizationNote.trim().length > 500) {
    throw new Error('Confira o tamanho dos textos antes de salvar.');
  }
  const today = planningTodayISO();
  if (![testimonialRequestedAt, referralRequestedAt].every((date) => !date || (isValidISODate(date) && date <= today))) {
    throw new Error('Informe datas válidas para os pedidos enviados.');
  }
  const ref = doc(db, 'projectFollowUps', projectId);
  const undo = await runTransaction(db, async (tx) => {
    const [projectSnapshot, previous] = await Promise.all([tx.get(doc(db, 'projects', projectId)), tx.get(ref)]);
    const project = projectSnapshot.data() as Project | undefined;
    if (!project || project.ownerUid !== uid || project.status !== 'Concluída') throw new Error('Selecione uma obra encerrada.');
    await verifyMarketingPhotos(tx, uid, projectId, marketingPhotos, authorizationNote);
    const client = project.clientId && (testimonial.trim() || testimonialRequestedAt)
      ? await tx.get(doc(db, 'clients', project.clientId)) : null;
    const row = {
      ...payload, testimonial: testimonial.trim(), referrals: referrals.trim(),
      authorizationNote: authorizationNote.trim(), projectId,
    };
    if (previous.exists()) tx.update(ref, { ...row, updatedBy: actor, updatedAt: serverTimestamp() });
    else tx.set(ref, { ...row, ...auditFields(uid, actor) });
    const clientBefore = client?.data();
    let clientEdit: { ref: DocumentReference; before: object; after: object } | undefined;
    if (clientBefore?.ownerUid === uid && !clientBefore.archive) {
      const currentStatus = String(client.data().testimonialStatus ?? '');
      if (testimonial.trim() || !currentStatus.startsWith('Recebido')) {
        const change = { testimonialStatus: testimonial.trim() ? 'Recebido' : 'Solicitado' };
        tx.update(client.ref, { ...change, updatedBy: actor, updatedAt: serverTimestamp() });
        clientEdit = { ref: client.ref, before: clientBefore, after: change };
      }
    }
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: previous.exists() ? 'Atualização' : 'Criação', entityType: 'projectFollowUps',
      summary: clampStr('Pós-obra atualizado · ' + project.name, 240), createdAt: serverTimestamp(),
    });
    return previous.exists() ? prepareEditUndo(uid, actor, [
      { ref, before: previous.data(), after: row }, ...(clientEdit ? [clientEdit] : []),
    ]) : undefined;
  });
  publishEditUndo(undo);
}

type WarrantyPayload = Pick<WarrantyCall, 'description' | 'openedDate' | 'deadlineDate' | 'cost' | 'status'>;

export async function saveWarrantyCall(uid: string, actor: ActorRole, projectId: string, payload: WarrantyPayload, callId?: string) {
  const today = planningTodayISO();
  if (!payload.description.trim() || !isValidISODate(payload.openedDate) || !isValidISODate(payload.deadlineDate) ||
      payload.openedDate > today || payload.deadlineDate < payload.openedDate ||
      !Number.isFinite(payload.cost) || payload.cost < 0) {
    throw new Error('Confira a descrição, as datas e o custo do chamado.');
  }
  const ref = doc(db, 'warrantyCalls', callId ?? generateId('war'));
  const undo = await runTransaction(db, async (tx) => {
    const project = (await tx.get(doc(db, 'projects', projectId))).data() as Project | undefined;
    const before = callId ? (await tx.get(ref)).data() as WarrantyCall | undefined : undefined;
    if (!project || project.ownerUid !== uid) throw new Error('Obra indisponível.');
    if (callId && (!before || before.ownerUid !== uid || before.projectId !== projectId)) {
      throw new Error('Chamado indisponível.');
    }
    if ((!before || payload.openedDate !== before.openedDate) && !getWarrantyWindow(project, payload.openedDate)?.active) {
      throw new Error('A abertura precisa estar dentro do período de garantia da obra.');
    }
    const row = {
      ...payload, description: clampStr(payload.description.trim(), 400), cost: roundCents(payload.cost),
      projectId, projectName: project.name,
    };
    if (before) tx.update(ref, { ...row, updatedBy: actor, updatedAt: serverTimestamp() });
    else tx.set(ref, { ...row, ...auditFields(uid, actor) });
    tx.set(doc(db, 'auditLogs', generateId('aud')), {
      ownerUid: uid, registeredBy: actor, action: before ? 'Atualização' : 'Criação', entityType: 'warrantyCalls',
      summary: clampStr('Chamado de garantia · ' + project.name, 240),
      beforeValue: before?.status ?? '', afterValue: payload.status, createdAt: serverTimestamp(),
    });
    return before ? prepareEditUndo(uid, actor, [{ ref, before: before, after: row }]) : undefined;
  });
  publishEditUndo(undo);
}
