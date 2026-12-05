import { TodayView } from '../../src/modules/TodayView';
import { TeamView } from '../../src/modules/TeamView';
import { HistoryReportsView } from '../../src/modules/HistoryReportsView';
import { ClientsQuotesView } from '../../src/modules/ClientsQuotesView';
import { useCallback, useEffect, useState } from 'react';
import { synchronizeReceiptView } from '../../src/domain/receiptState';
import { ActorProvider } from '../../src/hooks/useActor';
import { createRoot } from 'react-dom/client';
import { Sidebar, type AppRouteKey } from '../../src/components/ui/Sidebar';
import { MobileTopBar } from '../../src/components/ui/MobileNav';
import { GlobalSearch, SearchButton, useGlobalSearchShortcut } from '../../src/components/ui/GlobalSearch';
import { updateViewUrl, useViewSearch } from '../../src/hooks/useViewUrl';
import { ToastProvider } from '../../src/components/ui/Toast';
import { AgendaView } from '../../src/modules/AgendaView';
import { MaisView } from '../../src/pages/MaisView';
import { ComplianceView } from '../../src/modules/ComplianceView';
import { DashboardView } from '../../src/modules/DashboardView';
import { FinancialView } from '../../src/modules/FinancialView';
import { ProjectClosureView } from '../../src/modules/ProjectClosureView';
import { getClosureReview } from '../../src/domain/projectClosure';
import { ProjectPlanningView } from '../../src/modules/ProjectPlanningView';
import { SettingsView } from '../../src/modules/SettingsView';
import type { FinancialTransaction, PilotisDataState } from '../../src/types/pilotis';
import '../../src/index.css';

const data: PilotisDataState = {
  settings: null, clients: [], quotes: [], projects: [], installments: [], stages: [],
  transactions: [], debts: [], employees: [], allocations: [], pops: [], complianceItems: [],
  tenders: [], warrantyCalls: [], dailyLogs: [], auditLogs: [],
};

function noAction() {}

function Fixture() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  const params = useViewSearch();
  const route = (params.get('route') || 'dashboard') as AppRouteKey;
  const navigate = (next: AppRouteKey, tab?: string, selection: Record<string, string> = {}) =>
    updateViewUrl({ route: next, registro: undefined, 'financial.caixaMes': undefined, ...(tab ? { [next + '.aba']: tab } : {}), ...selection }, { push: true });
  const [searchOpen, setSearchOpen] = useState(false);
  const showSearch = () => setSearchOpen(true);
  useGlobalSearchShortcut(searchOpen, showSearch);
  const [newExpense, setNewExpense] = useState(false);
  const [stageRevision, setStageRevision] = useState(1);
  useEffect(() => {
    const receive = (event: Event) => setStageRevision((event as CustomEvent<number>).detail);
    window.addEventListener('test-stage-revision', receive);
    return () => window.removeEventListener('test-stage-revision', receive);
  }, []);
  const [receiptMutation, setReceiptMutation] = useState<{ patch: Partial<FinancialTransaction>; revision: number }>({ patch: {}, revision: 0 });
  useEffect(() => {
    const receive = (event: Event) => setReceiptMutation((before) => ({ patch: { ...before.patch, ...(event as CustomEvent).detail }, revision: before.revision + 1 }));
    window.addEventListener('test-receipt-mutation', receive);
    return () => window.removeEventListener('test-receipt-mutation', receive);
  }, []);
  const quoteData: PilotisDataState = {
    ...data,
    clients: [{
      id: 'quote-client', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      name: 'Cliente do orçamento', origin: 'Google', status: 'Potencial', city: 'Valença',
      referredBy: '', phone: '', email: '', notes: '', referralsCount: 0, testimonialStatus: 'Aguardando conclusão',
    }],
    quotes: params.get('quotes') ? [{
      id: 'quote-complete', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      code: 'Orç. 01', clientId: 'quote-client', clientName: 'Cliente do orçamento',
      title: 'Reforma do escritório', type: 'Reforma', city: 'Valença', areaM2: 40,
      estimatedMonths: 2, validityDays: 30, description: '', origin: 'Google',
      laborCost: 900, subcontractCost: 0, equipmentCost: 0, bdiCost: 0, taxCost: 0,
      pricingMarginPct: 10, totalValue: 1000, downPaymentPct: 20, installmentsCount: 2,
      probabilityPct: 80, status: 'Em negociação', discardReason: '', projectId: '',
      version: 'v1.0', versionHistory: [], promisedStartDate: params.get('quotes') === 'promised' ? '2027-01-15' : '',
    }] : [],
  };
  const planningData: PilotisDataState = {
    ...data,
    projects: [{
      id: 'construction', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      name: 'Obra contratada', quoteId: 'quote', clientId: 'client', clientName: 'Cliente',
      type: 'Reforma', planningStatus: 'Aguardando modelo de cronograma', contractValue: 12000,
      budgetedLabor: 0, budgetedSubcontract: 0, budgetedEquipment: 0, budgetedBdi: 0, budgetedTax: 0,
      status: 'Contratada', contractSigned: false, warrantyStartDate: '',
      startDate: '2026-11-27', baselineEndDate: '2027-03-27', forecastEndDate: '2027-03-27',
    }],
  };
  const financeData: PilotisDataState = {
    ...data,
    transactions: [{
      id: 'expense', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      date: '2026-11-27', description: 'Comprovante de despesa', entryKind: 'expense',
      category: 'Empresa', projectId: 'Empresa', projectName: 'Empresa', amount: 135,
      status: 'Pago', isForecast: false, paymentMethod: 'Pix', invoiceStatus: 'Não se aplica',
      dueDate: '', installmentLabel: '', quoteId: '', debtId: '', source: 'manual',
    }],
  };
  const stageQuickData: PilotisDataState = {
    ...data, projects: [{ ...planningData.projects[0], status: 'Em execução', planningStatus: 'Cronograma criado', scheduleStageIds: ['quick-stage'], scheduleRevision: stageRevision }],
    stages: [{ id: 'quick-stage', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio', projectId: 'construction',
      wbsCode: '7.2', phase: '7 · Pintura', name: 'Pintura inicial', responsible: '', durationWeeks: 1, startWeek: 0,
      baselineStartWeek: 0, baselineDurationWeeks: 1, progressPct: 20, budgetedCost: 0, popId: params.get('stageQuick') === 'missing-pop' ? 'missing-pop' : '', dependsOn: [], isMilestone: false,
      status: 'Em andamento', materialExpectedDate: '', delayCategory: '', delayJustification: '', checklistCompleted: [] }],
  };
  const closureMode = params.get('closure');
  const closureClosed = ['closed', 'resolved'].includes(closureMode || '');
  const closureProject = { ...planningData.projects[0], quoteId: '', contractValue: 0,
    status: closureClosed ? 'Concluída' as const : 'Em execução' as const,
    warrantyStartDate: closureClosed ? '2026-11-28' : '', closureDate: closureClosed ? '2026-11-28' : undefined };
  const closureData: PilotisDataState = {
    ...data, projects: [closureProject],
    stages: [{ id: 'closure-stage', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio', projectId: closureProject.id,
      wbsCode: '1', phase: 'Entrega', name: 'Entrega final', responsible: '', durationWeeks: 1, startWeek: 0,
      baselineStartWeek: 0, baselineDurationWeeks: 1, progressPct: closureMode === 'blocked' ? 50 : 100,
      budgetedCost: 0, popId: '', dependsOn: [], isMilestone: false, status: closureMode === 'blocked' ? 'Em andamento' : 'Concluída',
      materialExpectedDate: '', delayCategory: '', delayJustification: '', checklistCompleted: [] }],
    complianceItems: ['ART/RRT', 'CNO'].map((title) => ({ id: 'closure-' + title, ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      projectId: closureProject.id, projectName: closureProject.name, kind: 'Documento de obra', title, category: title, competence: '', dueDate: '', issuedDate: '', mandatory: true,
      status: title === 'CNO' || closureMode === 'resolved' ? 'Anexado' : 'Pendente', fileName: title === 'CNO' || closureMode === 'resolved' ? title + '.pdf' : '', notes: '' })),
  };
  if (closureClosed) closureData.projectClosures = [{ id: closureProject.id, ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
    projectId: closureProject.id, date: '2026-11-28', dre: getClosureReview(closureProject, closureData, '2026-11-28').dre,
    pendingIds: ['art'], pendingDescriptions: ['ART/RRT sem arquivo'], pendingReason: 'Aguardando emissão pelo responsável técnico' }];
  const chartProject = { ...planningData.projects[0], budgetedLabor: 4000, budgetedTax: 600 };
  const quickFinanceData: PilotisDataState = {
    ...financeData, projects: [chartProject],
    transactions: [
      { ...financeData.transactions[0], description: 'Aluguel de betoneira', category: 'Equipamentos e EPI', projectId: chartProject.id, projectName: chartProject.name },
      ...Array.from({ length: 5 }, (_, index) => ({ ...financeData.transactions[0], id: 'bill-' + index,
        description: 'Conta ' + (index + 1), amount: 100, isForecast: true, status: 'A vencer' as const })),
      { ...financeData.transactions[0], id: 'received-movement', entryKind: 'income', installmentId: 'received', status: 'Recebido' },
    ],
    installments: [...Array.from({ length: 5 }, (_, index) => ({
      id: 'parcel-' + index, ownerUid: 'browser-test', createdBy: 'Sócio' as const, updatedBy: 'Sócio' as const,
      projectId: chartProject.id, projectName: chartProject.name, quoteId: 'quote', clientId: 'client', clientName: 'Cliente',
      number: index + 1, label: 'Parcela ' + (index + 1), dueDate: '2026-11-27', amount: 100,
      status: 'A vencer' as const, invoiceStatus: 'A emitir' as const, receivedDate: '', transactionId: '',
    })), { id: 'received', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      projectId: chartProject.id, projectName: chartProject.name, quoteId: 'quote', clientId: 'client', clientName: 'Cliente',
      number: 6, label: 'Parcela recebida', dueDate: '2026-11-27', amount: 100, status: 'Recebida',
      invoiceStatus: 'A emitir', receivedDate: '2026-11-27', transactionId: 'received-movement' }],
    debts: [{ id: 'creditor', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio', creditor: 'Banco anterior',
      debtType: 'Empréstimo bancário', principalBalance: 1000, status: 'Em uso', monthlyCost: 0, remainingInstallments: 1, nextDueDate: '2026-12-27', notes: '' }],
  };
  const chartEntry = (id: string, amount: number, category: string, fields: Partial<FinancialTransaction> = {}): FinancialTransaction => ({
    ...financeData.transactions[0], id, amount, category, description: category,
    projectId: chartProject.id, projectName: chartProject.name, ...fields,
  });
  const chartData: PilotisDataState = {
    ...data, projects: [chartProject],
    transactions: [
      chartEntry('income', 500, 'Receita de obra', { entryKind: 'income', status: 'Recebido' }),
      chartEntry('contracted', 300, 'Receita de obra', { entryKind: 'income', status: 'A vencer', isForecast: true }),
      chartEntry('credit', 100, 'Empréstimo', { entryKind: 'loan', status: 'Não é receita' }),
      chartEntry('payroll', 1000, 'Folha'),
      chartEntry('taxes', 250, 'Tributos'),
      chartEntry('interest', 100, 'Juros e tarifas', { projectId: 'Empresa', projectName: 'Empresa' }),
      chartEntry('materials', 150, 'Materiais'),
      chartEntry('unpaid', 200, 'Materiais', { status: 'A vencer', isForecast: true }),
    ],
    quotes: [{
      id: 'funnel', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      code: 'ORC-1', clientId: 'client', clientName: 'Cliente', title: 'Obra em negociação',
      type: 'Reforma', city: 'Valença', areaM2: 1, estimatedMonths: 1, validityDays: 30, description: '', origin: '',
      laborCost: 0, subcontractCost: 0, equipmentCost: 0, bdiCost: 0, taxCost: 0, totalValue: 1000,
      downPaymentPct: 40, installmentsCount: 1, probabilityPct: 50, status: 'Em negociação', discardReason: '', projectId: '',
    }],
  };
  const fromMaterials = params.get('materials') === 'delayed';
  const fromWhatsApp = params.get('finance') === 'whatsapp';
  const fromAgenda = params.get('agenda') === 'events';
  const todayScenario = params.get('today');
  const fromInvoices = params.get('invoices') === 'pending';
  const agendaData: PilotisDataState = fromAgenda || fromMaterials || fromWhatsApp || fromInvoices || todayScenario ? {
    ...planningData,
    projects: [...planningData.projects, {
      ...planningData.projects[0], id: 'closed', name: 'Obra encerrada', status: 'Concluída',
      closureDate: '2025-11-26', warrantyStartDate: '2025-11-26',
    }],
    stages: [{
      id: 'agenda-stage', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio', projectId: 'construction',
      wbsCode: '1.1', phase: 'Estrutura', name: 'Alvenaria', responsible: '', startWeek: 0, durationWeeks: 1,
      baselineStartWeek: 0, baselineDurationWeeks: 1, progressPct: 0, budgetedCost: 0, popId: '', dependsOn: [],
      isMilestone: false, status: 'Aguardando material', materialExpectedDate: '2026-11-26',
      delayCategory: '', delayJustification: '', checklistCompleted: [],
    }],
    warrantyCalls: [{
      id: 'agenda-call', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio', projectId: 'closed',
      projectName: 'Obra encerrada', description: 'Ajuste de vedação', openedDate: '2026-11-22',
      deadlineDate: '2026-11-25', cost: 500, status: 'Aberto',
    }],
    installments: [{
      id: 'agenda-parcel', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      projectId: 'construction', projectName: 'Obra contratada', quoteId: 'quote', clientId: 'client', clientName: 'Cliente',
      number: 1, label: '01/04', dueDate: '2026-11-27', amount: 5000, status: 'A vencer',
      invoiceStatus: 'A emitir', receivedDate: '', transactionId: '',
    }],
    transactions: [{
      ...financeData.transactions[0], id: 'agenda-bill', description: 'Aluguel de equipamento R$ 135,00',
      dueDate: '2026-11-27', status: 'A vencer', isForecast: true, projectId: 'construction', projectName: 'Obra contratada',
    }],
    complianceItems: [{
      id: 'agenda-guide', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      kind: 'Obrigação', title: 'Guia de novembro', category: 'INSS', projectId: '', projectName: '',
      competence: '2026-11', dueDate: '2026-11-27', issuedDate: '', fileName: '', mandatory: true, status: 'Pendente', notes: '',
    }],
  } : data;
  const materialsData: PilotisDataState = fromMaterials ? {
    ...planningData,
    projects: [{ ...planningData.projects[0], planningStatus: 'Cronograma criado' }],
    stages: [{ ...agendaData.stages[0], status: 'A fazer', materialExpectedDate: '' }],
    customerMaterials: [{
      id: 'material-fixture', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      projectId: 'construction', stageId: 'agenda-stage', auditId: 'fixture-audit',
      description: 'Tubos hidráulicos', quantity: 12, unit: 'm', leadDays: 2, promisedDate: '2026-12-02',
      deliveredDate: '', status: 'Comprado', clientContact: 'Contato do cliente', notes: '',
    }],
  } : data;
  const whatsappData: PilotisDataState = fromWhatsApp ? {
    ...agendaData,
    clients: [{
      id: 'client', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio', name: 'Lívia do teste',
      origin: 'Indicação', city: 'Valença', phone: '(24) 99999-1212', email: '', notes: '',
      status: 'Ativo', referralsCount: 0, testimonialStatus: '',
    }],
  } : data;
  const complianceData: PilotisDataState = params.get('compliance') === 'attachments' ? {
    ...planningData,
    complianceItems: [{
      id: 'test-contract', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio',
      kind: 'Documento de obra', title: 'Contrato assinado', category: 'Contrato', projectId: 'construction', projectName: 'Obra contratada',
      competence: '', dueDate: '', issuedDate: '', fileName: 'contrato.pdf', attachmentId: 'version-current',
      mandatory: true, status: 'Anexado', notes: '',
    }],
  } : agendaData;
  const fiscalData: PilotisDataState = fromInvoices ? {
    ...agendaData,
    settings: { invoiceIssuerUrl: 'https://example.invalid/emissor', invoiceAlertDays: 2 } as PilotisDataState['settings'],
    installments: [{ ...agendaData.installments[0], status: 'Recebida', receivedDate: '2026-11-20' }],
  } : data;
  const receiptData = synchronizeReceiptView({ ...planningData,
    transactions: [{ ...financeData.transactions[0], id: 'sync-tx', projectId: 'construction', projectName: 'Obra contratada',
      amount: 100, entryKind: 'income' as const, category: 'Receita de obra', description: 'Recebimento sincronizado',
      status: 'Recebido' as const, isForecast: false, date: '2026-11-20', dueDate: '2026-11-27', installmentId: 'sync-parcel',
      invoiceStatus: 'A emitir' as const, ...receiptMutation.patch, updatedAt: { toMillis: () => receiptMutation.revision + 1 } }],
    installments: [{ id: 'sync-parcel', ownerUid: 'browser-test', createdBy: 'Sócio' as const, updatedBy: 'Sócio' as const,
      projectId: 'construction', projectName: 'Obra contratada', clientId: 'client', clientName: 'Cliente', quoteId: 'quote',
      number: 1, label: '01', amount: 100, dueDate: '2026-11-27', receivedDate: '2026-11-20', status: 'Recebida' as const,
      invoiceStatus: 'A emitir' as const, transactionId: 'sync-tx' }],
  });
  const todayData: PilotisDataState = todayScenario ? {
    ...agendaData,
    settings: { cashMinimum: todayScenario === 'reserve' ? 10000 : 0, cashWarningMonths: 1 } as PilotisDataState['settings'],
    employees: [{
      id: 'today-employee', ownerUid: 'browser-test', createdBy: 'Sócio', updatedBy: 'Sócio', name: 'Marta do teste',
      role: 'Construção', employmentType: 'CLT', startDate: '2026-11-01', asoExpiry: '2026-11-30',
      baseSalary: 0, paymentMethod: '', currentProjectId: '', currentProjectName: '',
      nr18Expiry: '', nr35Expiry: '', epiStatus: 'Em dia', onboardingStatus: 'Concluída', vacationPeriod: '',
      vacationScheduled: '', occurrencesNote: '',
    }],
    transactions: agendaData.transactions.map((row) => todayScenario === 'paid' ? { ...row, status: 'Pago', isForecast: false } : row),
  } : data;
  const finance = params.has('receiptSync') ? receiptData : params.get('finance') === 'quick' ? quickFinanceData : todayScenario ? todayData : fromInvoices ? fiscalData : fromWhatsApp ? whatsappData : fromAgenda ? agendaData : params.get('finance') === 'charts' ? chartData : params.get('finance') === 'empty' ? data : financeData;
  const title = route === 'today' ? 'Hoje' : route === 'financial' ? 'Financeiro' : route === 'planning' ? 'Obras'
     : route === 'settings' ? 'Configurações' : route === 'agenda' ? 'Agenda' : route === 'more' ? 'Mais' : 'Dashboard';
  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#F6F5F2]">
      <Sidebar active={route} onSelect={navigate} onLogout={noAction} mobileOpen={mobileMenuOpen} onMobileClose={closeMobileMenu} />
      <MobileTopBar onSearch={showSearch} title={title} onGoHome={() => navigate('today')} onGoMore={() => setMobileMenuOpen(true)} />
      <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 px-4 py-4 pb-24 md:px-8 md:py-6 md:pb-8 max-w-[1360px]">
        <div className="hidden md:flex md:justify-end"><SearchButton onClick={showSearch} /></div>
        {route === 'today' && <TodayView data={todayData} onOpen={(target) => navigate(target.module, target.tab, target.params)} />}
        {route === 'dashboard' && <DashboardView data={closureMode ? closureData : todayScenario ? todayData : fromInvoices ? fiscalData : materialsData} onNavigate={navigate}
          onOpenProject={noAction} onOpenNewTransaction={() => { navigate('financial'); setNewExpense(true); }}
          onOpenNewQuote={noAction} />}
        {route === 'more' && <MaisView onSelect={navigate} onLogout={noAction} />}
        {route === 'agenda' && <AgendaView data={agendaData} onOpen={(target) => navigate(target.module, target.tab, target.params)} />}
        {route === 'compliance' && <ComplianceView uid="browser-test" data={params.has('receiptSync') ? receiptData : closureMode ? closureData : todayScenario ? todayData : fromInvoices ? fiscalData : complianceData} />}
        {route === 'team' && <TeamView uid="browser-test" data={todayData} />}
        {route === 'reports' && <HistoryReportsView data={params.get('history') === 'empty' ? data : chartData} />}
        {route === 'clients' && <ClientsQuotesView uid="browser-test" data={params.has('quoteWorkflow') ? quoteData : data} />}
        {route === 'financial' && <FinancialView uid="browser-test" data={finance} externalNewTxOpen={newExpense}
          onCloseExternalNewTx={() => setNewExpense(false)} />}
        {route === 'planning' && (closureMode ? <ProjectClosureView uid="browser-test" project={closureProject} data={closureData} onAftercare={noAction} /> : <ProjectPlanningView uid="browser-test" data={params.has('stageQuick') ? stageQuickData : todayScenario ? todayData : fromMaterials ? materialsData : fromAgenda ? agendaData : planningData}
          selectedProjectId={fromAgenda || todayScenario ? params.get('planning.obra') ?? '' : 'construction'} onSelectProject={noAction} />)}
        {route === 'settings' && <SettingsView uid="browser-test" data={todayScenario ? todayData : data} initialTab={params.get('settings.aba') || 'Importar dados'} />}
      </main>
      {searchOpen && <GlobalSearch data={financeData} onClose={() => setSearchOpen(false)} onSelect={(result) => {
        setSearchOpen(false);
        updateViewUrl({ route: result.module, ...result.params }, { push: true });
      }} />}
    </div>
  );
}

const actorLogin = new URLSearchParams(location.search).get('actorLogin');
createRoot(document.getElementById('root')!).render(
  <ActorProvider actor={actorLogin === 'admin' ? 'Responsável administrativo' : 'Sócio'}>
    <ToastProvider><Fixture /></ToastProvider>
  </ActorProvider>,
);
