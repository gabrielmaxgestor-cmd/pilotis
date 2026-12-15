import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { withEmulatorDb } from './helpers/emulatorDb.mjs';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('usa o mesmo e-mail para autorizar o frontend, o backend e o acesso aos dados', async () => {
  const expectedEmail = 'gabrielmaxgestor@gmail.com';
  const files = {
    '../src/config/companyIdentity.ts': /ADMIN_EMAIL = '([^']+)'/,
    '../server.ts': /process\.env\.VITE_COMPANY_EMAIL\s*\?\?\s*'([^']+)'/,
    '../firestore.rules': /function companyEmail\(\)\s*\{\s*return '([^']+)'/,
    '../storage.rules': /token\.email\.lower\(\)\s*==\s*'([^']+)'\s*&&\s*request\.auth\.uid\s*==\s*uid/,
    '../Dockerfile': /^ARG VITE_COMPANY_EMAIL=(.+)$/m,
    '../.env.example': /^VITE_COMPANY_EMAIL="([^"]+)"$/m,
  };
  for (const [file, pattern] of Object.entries(files)) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8');
    assert.equal(pattern.exec(source)?.[1], expectedEmail, file);
  }
  const env = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
  assert.equal(/^COMPANY_EMAIL="([^"]+)"$/m.exec(env)?.[1], expectedEmail);
});

test('somente a conta verificada consulta os próprios registros em páginas limitadas', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, getFirestore,
    limit, query, serverTimestamp, setDoc, terminate, where } = await import('firebase/firestore');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  assert.ok(host === '127.0.0.1' || host === 'localhost', 'Use apenas o emulador local');
  const config = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
  const databases = [];
  const clients = [];
  const email = 'gabrielmaxgestor@gmail.com';
  function client(name, mockUserToken) {
    const app = initializeApp({ projectId: 'demo-pilotis' }, name);
    const db = getFirestore(app, config.firestore[0].database);
    connectFirestoreEmulator(db, host, Number(port), mockUserToken ? { mockUserToken } : {});
    clients.push(app);
    databases.push(db);
    return db;
  }

  try {
    const company = client('company', { sub: 'company', email, email_verified: true });
    const unverified = client('unverified', { sub: 'company', email, email_verified: false });
    const foreign = client('foreign', { sub: 'company', email: 'other@example.invalid', email_verified: true });
    const separateOwner = client('separate', { sub: 'separate', email, email_verified: true });
    const partner = client('partner', { sub: 'partner', email: 'pilotissolucoesconstrutivas@gmail.com', email_verified: true });
    const admin = client('production-owner', { sub: 'cXRaj2P6PGZZ3LrySShiidsZCtw1', email, email_verified: true });
    const partnerSettings = doc(partner, 'companySettings', 'cXRaj2P6PGZZ3LrySShiidsZCtw1');
    await setDoc(partnerSettings, { ownerUid: 'cXRaj2P6PGZZ3LrySShiidsZCtw1', companyName: 'Teste', createdBy: 'Sócio', updatedBy: 'Sócio',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    assert.equal((await getDocFromServer(doc(admin, partnerSettings.path))).get('companyName'), 'Teste');
    await assert.rejects(getDocFromServer(doc(partner, 'companySettings', 'company')), { code: 'permission-denied' });
    const guest = client('guest');
    const record = (db) => doc(db, 'auditLogs', 'integration-permission-check');
    const permission = { code: 'permission-denied' };
    const data = { ownerUid: 'company', registeredBy: 'Sócio', action: 'Criação', entityType: 'tests',
      summary: 'Emulador de regras', createdAt: serverTimestamp() };
    await setDoc(record(company), data);
    assert.ok((await getDocFromServer(record(company))).exists());
    for (const db of [unverified, foreign, separateOwner, guest]) {
      await assert.rejects(getDocFromServer(record(db)), permission);
      await assert.rejects(setDoc(doc(db, 'auditLogs/restricted'), data), permission);
    }
    const source = collection(company, 'auditLogs');
    assert.ok((await getDocsFromServer(query(source, where('ownerUid', '==', 'company'), limit(201)))).size > 0);
    await assert.rejects(getDocsFromServer(query(source, where('ownerUid', '==', 'company'))), permission);
    await assert.rejects(getDocsFromServer(query(source, where('ownerUid', '==', 'company'), limit(202))), permission);
    await assert.rejects(getDocsFromServer(query(source, limit(201))), permission);
    assert.equal((await getDocFromServer(doc(company, 'conversasIA/company/mensagens/private'))).exists(), false);
    await assert.rejects(getDocFromServer(doc(foreign, 'conversasIA/company/mensagens/private')), permission);
    await assert.rejects(getDocFromServer(doc(company, 'unknown/private')), permission);
  } finally {
    await Promise.all(databases.map((db) => terminate(db)));
    await Promise.all(clients.map((app) => deleteApp(app)));
  }
});

async function loadConfirmationService(db) {
  return withEmulatorDb(db, async () => ({
    ...await import('../src/services/pilotisService.ts'),
    ...await import('../src/services/whatsappService.ts'),
    ...await import('../src/domain/whatsapp.ts'),
    ...await import('../src/services/archiveService.ts'),
    ...await import('../src/services/editUndo.ts'),
    ...await import('../src/server/recordDeletion.ts'),
    ...await import('../src/server/workReportStore.ts'),
    ...await import('../src/server/workReportRoutes.ts'),
    ...await import('../src/server/externalNotices.ts'),
    ...await import('../src/domain/pdfDocument.ts'),
    ...await import('../src/domain/projectClosure.ts'),
  }));
}

test('orçamento completo e auditoria cabem nas regras; tipos e IDs inválidos continuam bloqueados', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { connectFirestoreEmulator, doc, getFirestore, serverTimestamp, setDoc, terminate, updateDoc, writeBatch } = await import('firebase/firestore');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  assert.ok(['127.0.0.1', 'localhost'].includes(host));
  const uid = 'quote-budget-' + randomUUID();
  const config = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
  const app = initializeApp({ projectId: 'demo-pilotis' }, uid);
  const db = getFirestore(app, config.firestore[0].database);
  const actor = 'Responsável administrativo';
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: uid, email: 'gabrielmaxgestor@gmail.com', email_verified: true } });
  const meta = { ownerUid: uid, createdBy: actor, updatedBy: actor, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  const client = { ...meta, name: 'Cliente do orçamento completo', origin: 'Google', referredBy: '', city: '', phone: '', email: '', notes: '', status: 'Potencial', referralsCount: 0, testimonialStatus: 'Aguardando conclusão' };
  const clientRef = doc(db, 'clients', 'client-' + uid);
  const quoteRef = doc(db, 'quotes', 'quote-' + uid);
  async function audited(ref, payload, type) {
    const batch = writeBatch(db);
    batch.set(ref, payload);
    batch.set(doc(db, 'auditLogs', type + '-' + uid), { ownerUid: uid, registeredBy: actor, action: 'Criação', entityType: type, summary: 'Cadastro completo', beforeValue: '', afterValue: 'Cadastro completo', createdAt: serverTimestamp() });
    await batch.commit();
  }
  try {
    await audited(clientRef, client, 'clients');
    await audited(quoteRef, { ...meta, code: 'Orç. completo', clientId: clientRef.id, clientName: client.name,
      title: 'Obra com todos os campos do editor', type: 'Obra satélite', city: 'Valença', areaM2: 40, estimatedMonths: 1, validityDays: 30,
      description: '', origin: '', laborCost: 900, subcontractCost: 0, equipmentCost: 0, bdiCost: 0, taxCost: 0,
      pricingMarginPct: 10, totalValue: 1000, downPaymentPct: 0, installmentsCount: 1, probabilityPct: 80, status: 'Em negociação',
      discardReason: '', lossReason: '', version: 'v1.0', versionHistory: ['v1.0|2026-01-01|1000.00|900.00|10.0|' + actor + '|Versão inicial'],
      contractSignStatus: 'Não gerado', contractSignedAt: '', contractAddenda: [], addendaTotalValue: 0, projectId: '', promisedStartDate: '',
    }, 'quotes');
    await assert.rejects(updateDoc(quoteRef, { totalValue: -1, updatedAt: serverTimestamp() }), { code: 'permission-denied' });
    await assert.rejects(updateDoc(quoteRef, { laborCost: '900', updatedAt: serverTimestamp() }), { code: 'permission-denied' });
    for (const id of ['x'.repeat(129), 'ID com espaço']) await assert.rejects(setDoc(doc(db, 'clients', id), client), { code: 'permission-denied' });
  } finally { await terminate(db); await deleteApp(app); }
});

test('a confirmação grava obra, PDF, parcelas e checklist no banco nomeado', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { Bytes, deleteDoc, collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, getFirestore,
    limit, query, serverTimestamp, setDoc, terminate, updateDoc, where, writeBatch } = await import('firebase/firestore');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  assert.ok(host === '127.0.0.1' || host === 'localhost', 'Use apenas o emulador local');
  const config = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
  const app = initializeApp({ projectId: 'demo-pilotis' }, 'quote-confirmation');
  const db = getFirestore(app, config.firestore[0].database);
  const uid = 'confirm-' + randomUUID();
  const actor = 'Sócio';
  connectFirestoreEmulator(db, host, Number(port), {
    mockUserToken: { sub: uid, email: 'gabrielmaxgestor@gmail.com', email_verified: true },
  });

  try {
    const { confirmQuoteAndGenerateProject, createProjectFromTemplate, recordFinancialTransaction, updateRecord, followPncpNotice, createRecord,
      markInstallmentReceived, settleFinancialBatch, correctInstallmentReceipt, correctReceipt, markReceiptInvoiceIssued, closeProject, getActiveClosurePendencies,
      regularizeClosedStageChecklist, reverseFinancialMovement, undoInstallmentReceipt, setRecordArchived,
      prepareEditUndo, permanentRecordDeletion, saveCustomerMaterials, saveProjectStage, linkProjectClient,
      recordWhatsAppSend, upsertCompanySettings, whatsappTemplates, createWorkReportStore, createWorkReportRouter,
      showSharedWorkReport, pdfText, recordAccountingPackageExport, createExternalNoticeRouter } =
      await loadConfirmationService(db);
    const meta = {
      ownerUid: uid, createdBy: actor, updatedBy: actor, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    };
    const searchFilters = { label: 'Busca do emulador', keywords: 'obra, reforma', locations: 'RJ,RJ:3306107', minValue: 1000, maxValue: null };
    const searchId = await createRecord('pncpSearches', uid, actor, searchFilters, 'Busca do PNCP cadastrada');
    const searchRef = doc(db, 'pncpSearches', searchId);
    assert.equal((await getDocFromServer(searchRef)).data().locations, searchFilters.locations);
    await assert.rejects(updateDoc(searchRef, { locations: 'ZZ', updatedAt: serverTimestamp() }), { code: 'permission-denied' });
    await assert.rejects(updateDoc(searchRef, { maxValue: 999, updatedAt: serverTimestamp() }), { code: 'permission-denied' });
    const notice = { number: '12345678000123-1-000001/2027', agency: 'Órgão do emulador',
      objectTitle: 'Objeto do edital testado no emulador. '.repeat(10), estimatedValue: null, state: 'RJ', city: 'Valença',
      openingDate: '2027-01-15', openingTime: '08:30:00', closingDate: '2027-01-30', closingTime: '17:00:00' };
    const [firstFollow, secondFollow] = await Promise.all([followPncpNotice(uid, actor, notice), followPncpNotice(uid, actor, notice)]);
    assert.equal(firstFollow.id, secondFollow.id);
    assert.equal(Number(firstFollow.created) + Number(secondFollow.created), 1);
    const tenderRef = doc(db, 'tenders', firstFollow.id);
    const tender = (await getDocFromServer(tenderRef)).data();
    assert.deepEqual(tender.qualificationChecklist, { fiscal: false, labor: false, technical: false, financial: false });
    assert.equal(tender.openingTime, '08:30:00');
    assert.equal(tender.closingDate, '2027-01-30');
    assert.equal(tender.closingTime, '17:00:00');
    assert.equal(tender.estimatedValue, null);
    const tenderAudit = await getDocsFromServer(query(collection(db, 'auditLogs'), where('ownerUid', '==', uid), where('entityId', '==', firstFollow.id), limit(10)));
    assert.equal(tenderAudit.size, 1);
    await assert.rejects(updateDoc(tenderRef, { 'qualificationChecklist.extraneous': true, updatedAt: serverTimestamp() }), { code: 'permission-denied' });
    await updateDoc(tenderRef, { 'qualificationChecklist.technical': true, updatedAt: serverTimestamp() });
    assert.equal((await getDocFromServer(tenderRef)).data().qualificationChecklist.technical, true);
    const totalValue = 12_000;
    const startDate = '2027-01-15';
    const clientRef = doc(collection(db, 'clients'));
    await setDoc(clientRef, {
      ...meta, name: 'Cliente do teste', origin: 'Indicação', status: 'Potencial',
      city: 'Valença', referredBy: '', phone: '(24) 99999-1212', email: '', notes: '', referralsCount: 0,
      testimonialStatus: 'Aguardando conclusão',
    });
    const matching = (name, projectId) => getDocsFromServer(query(collection(db, name),
      where('ownerUid', '==', uid), where('projectId', '==', projectId), limit(100)));

    const minimalDraft = { code: 'DRAFT', clientId: '', clientName: '', title: 'Rascunho mínimo',
      type: 'Reforma', totalValue: 0, status: 'Rascunho', pricingMarginPct: null,
      downPaymentPct: null, installmentsCount: null, projectId: '', promisedStartDate: '' };
    const draftId = await createRecord('quotes', uid, actor, minimalDraft, 'Rascunho mínimo');
    const draftRef = doc(db, 'quotes', draftId);
    assert.equal((await getDocFromServer(draftRef)).data().title, minimalDraft.title);
    const clientDraftId = await createRecord('quotes', uid, actor,
      { ...minimalDraft, title: '', clientId: clientRef.id, clientName: 'Cliente do teste' }, 'Rascunho com cliente');
    assert.equal((await getDocFromServer(doc(db, 'quotes', clientDraftId))).data().title, '');
    await assert.rejects(updateDoc(draftRef, { status: 'Enviado', updatedAt: serverTimestamp() }), { code: 'permission-denied' });
    await updateDoc(draftRef, { clientId: clientRef.id, clientName: 'Cliente do teste', laborCost: 1000,
      pricingMarginPct: 20, totalValue: 1250, downPaymentPct: 0, installmentsCount: 2,
      promisedStartDate: '2027-01-15', updatedAt: serverTimestamp() });
    const adjusted = await confirmQuoteAndGenerateProject({ uid, actor, quoteId: draftId,
      clientId: clientRef.id, totalValue: 1500, expectedTotalValue: 1250,
      downPaymentPct: 0, installmentsCount: 2, startDate: '2027-01-15' });
    assert.equal((await getDocFromServer(draftRef)).data().totalValue, 1500);
    assert.equal((await getDocFromServer(doc(db, 'projects', adjusted.projectId))).data().contractValue, 1500);
    await assert.rejects(updateDoc(draftRef, { totalValue: 1600, updatedAt: serverTimestamp() }), { code: 'permission-denied' });

    const cases = [
      { installmentsCount: 4, status: 'Ganho' },
      { installmentsCount: 36, status: 'Em negociação' },
    ];
    for (const { installmentsCount, status } of cases) {
      if (status === 'Em negociação') {
        await setDoc(doc(db, 'companySettings', uid), { ...meta, companyName: 'Empresa no teste do emulador' });
      }
      const quoteRef = doc(collection(db, 'quotes'));
      await setDoc(quoteRef, {
        ...meta, code: 'TESTE', title: 'Confirmação no emulador', clientId: clientRef.id, clientName: 'Cliente do teste',
        type: 'Reforma', city: 'Valença', areaM2: 80, estimatedMonths: 4, validityDays: 30,
        description: 'Confirmação no banco do emulador', origin: 'Indicação',
        laborCost: 6000, subcontractCost: 1000, equipmentCost: 500, bdiCost: 500, taxCost: 1000, pricingMarginPct: 25,
        totalValue, downPaymentPct: 40, installmentsCount,
        probabilityPct: status === 'Ganho' ? 100 : 50, status, discardReason: '', lossReason: '',
        version: 'v1.0', versionHistory: ['v1.0|2027-01-15|12000.00|9000.00|25.0|Sócio|Versão inicial'],
        contractSignStatus: status === 'Ganho' ? 'Aguardando assinatura' : 'Não gerado',
        contractSignedAt: '', contractAddenda: [], addendaTotalValue: 0, projectId: '',
      });

      await assert.rejects(updateDoc(quoteRef, {
        status: 'Ganho', probabilityPct: 100, projectId: 'missing-' + randomUUID(),
        contractSignStatus: 'Aguardando assinatura', updatedAt: serverTimestamp(),
      }), { code: 'permission-denied' });

      if (status === 'Em negociação') {
        const orphanProject = doc(collection(db, 'projects'));
        const missingClientId = 'missing-client-' + randomUUID();
        const batch = writeBatch(db);
        batch.set(orphanProject, {
          ...meta, name: 'Obra isolada', type: 'Reforma', quoteId: quoteRef.id, clientId: missingClientId,
          contractValue: totalValue, contractPdf: Bytes.fromUint8Array(new TextEncoder().encode('%PDF-')),
          status: 'Contratada', planningStatus: 'Aguardando modelo de cronograma',
        });
        batch.update(quoteRef, {
          status: 'Ganho', probabilityPct: 100, projectId: orphanProject.id, clientId: missingClientId,
          contractSignStatus: 'Aguardando assinatura', updatedAt: serverTimestamp(),
        });
        await assert.rejects(batch.commit(), { code: 'permission-denied' });
        assert.equal((await getDocFromServer(orphanProject)).exists(), false);
      }

      const { projectId } = await confirmQuoteAndGenerateProject({
        uid, actor, quoteId: quoteRef.id, totalValue, downPaymentPct: 40, installmentsCount, startDate,
      });
      const project = (await getDocFromServer(doc(db, 'projects', projectId))).data();
      assert.equal(project.status, 'Contratada');
      assert.equal(project.planningStatus, 'Aguardando modelo de cronograma');
      assert.equal(new TextDecoder().decode(project.contractPdf.toUint8Array().slice(0, 5)), '%PDF-');
      const quote = (await getDocFromServer(quoteRef)).data();
      assert.equal(quote.status, 'Ganho');
      assert.equal(quote.projectId, projectId);
      assert.equal(quote.totalValue, totalValue);
      await assert.rejects(updateDoc(quoteRef, {
        totalValue: totalValue + 1, updatedAt: serverTimestamp(),
      }), { code: 'permission-denied' });
      const payments = (await matching('parcelas', projectId)).docs.map((item) => item.data());
      assert.equal(payments.length, installmentsCount + 1);
      assert.equal(payments.find((item) => item.number === 0)?.amount, 4800);
      assert.equal(payments.reduce((cents, item) => cents + Math.round(item.amount * 100), 0), totalValue * 100);
      assert.deepEqual((await matching('complianceItems', projectId)).docs.map((item) => item.data().title).sort(),
        ['ART/RRT', 'Contrato assinado', 'Matrícula CNO']);
      await assert.rejects(setDoc(doc(collection(db, 'parcelas')), {
        ...payments[0], ...meta, projectId: 'missing-' + randomUUID(),
      }), { code: 'permission-denied' });
    }
    const audits = await getDocsFromServer(query(collection(db, 'auditLogs'), where('ownerUid', '==', uid), limit(100)));
    assert.equal(audits.docs.filter((item) => item.data().entityType === 'quote->project').length, 3);

    await updateRecord('clients', clientRef.id, uid, actor, { notes: 'a'.repeat(500) }, 'Observações registradas');
    await updateRecord('clients', clientRef.id, uid, actor, { notes: 'b'.repeat(500) }, 'Observações atualizadas');
    const updatedAudits = await getDocsFromServer(query(collection(db, 'auditLogs'), where('ownerUid', '==', uid), limit(100)));
    const change = updatedAudits.docs.map((item) => item.data()).find((item) => item.summary === 'Observações atualizadas');
    assert.equal(change?.beforeValue, 'Observações: ' + 'a'.repeat(500));
    assert.equal(change?.afterValue, 'Observações: ' + 'b'.repeat(500));

    const receipt = new File(['%PDF-1.4'], 'comprovante.pdf', { type: 'application/pdf' });
    await recordFinancialTransaction(uid, actor, {
      date: '2027-01-15', dueDate: '2027-01-15', description: 'Empréstimo conferido',
      entryKind: 'loan', category: 'Empréstimo', projectId: 'Empresa', projectName: 'Empresa',
      amount: 1200, isForecast: false, status: 'Não é receita', invoiceStatus: 'Não se aplica',
      paymentMethod: 'Pix', installmentLabel: '', quoteId: '', debtId: '', source: 'manual',
    }, receipt, { creditor: 'Credor de teste', debtType: 'Empréstimo bancário', remainingInstallments: 3, nextDueDate: '2027-02-15' });
    const loans = await getDocsFromServer(query(collection(db, 'transactions'), where('ownerUid', '==', uid), limit(100)));
    assert.equal(loans.size, 4);
    const credit = loans.docs.find((item) => item.data().entryKind === 'loan');
    const loan = credit.data();
    const repayments = loans.docs.map((item) => item.data()).filter((item) => item.entryKind === 'expense');
    assert.deepEqual(repayments.map((item) => item.dueDate).sort(), ['2027-02-15', '2027-03-15', '2027-04-15']);
    assert.ok(repayments.every((item) => item.debtId === loan.debtId && item.amount === 400 && item.isForecast));
    assert.equal(loan.entryKind, 'loan');
    assert.equal(loan.receiptFile.name, 'comprovante.pdf');
    assert.equal(new TextDecoder().decode(loan.receiptFile.content.toUint8Array()), '%PDF-1.4');
    const debt = (await getDocFromServer(doc(db, 'debts', loan.debtId))).data();
    assert.equal(debt.remainingInstallments, 3);
    assert.equal(debt.nextDueDate, '2027-02-15');
    assert.equal(debt.monthlyCost, undefined);

    const popRef = doc(collection(db, 'pops'));
    await setDoc(popRef, {
      ...meta, title: 'Conferência das instalações', serviceType: 'Instalações', linkedStagePhase: 'Instalações',
      version: 'v1.0', status: 'Vigente', publicationNumber: 1,
    });
    const pop = (await getDocFromServer(popRef)).data();
    const modeledProjectId = await createProjectFromTemplate(uid, actor, {
      name: 'Obra a partir do modelo', clientName: 'Cliente do teste', type: 'Reforma',
      contractValue: totalValue, costBudget: 5000, startDate, pops: [{ ...pop, id: popRef.id }],
    });
    const modeledStages = await matching('stages', modeledProjectId);
    assert.ok(modeledStages.size > 1);
    const linkedStage = modeledStages.docs.find((item) => item.data().phase.endsWith('Instalações'));
    assert.equal(linkedStage?.data().popId, popRef.id);

    const materialProjectRef = doc(db, 'projects', modeledProjectId);
    let materialProject = { id: modeledProjectId, ...(await getDocFromServer(materialProjectRef)).data() };
    const materialStages = modeledStages.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
    const firstStage = materialStages.find((stage) => stage.startWeek === 0 && !stage.isMilestone);
    assert.ok(firstStage, 'O modelo deve ter uma etapa de início');
    const materialInput = {
      stageId: firstStage.id, description: 'Material da etapa no emulador', quantity: 12, unit: 'm',
      leadDays: 2, promisedDate: '2027-01-13', deliveredDate: '', status: 'Comprado', clientContact: 'Cliente', notes: '',
    };
    const originalForecast = materialProject.forecastEndDate;
    const materialParams = { uid, actor, knownStages: materialStages };
    assert.equal(await saveCustomerMaterials({ ...materialParams, project: materialProject, item: materialInput }), 1);
    materialProject = { id: modeledProjectId, ...(await getDocFromServer(materialProjectRef)).data() };
    const materialRef = doc(db, 'customerMaterials', materialProject.customerMaterialIds[0]);
    await assert.rejects(updateDoc(materialRef, { leadDays: 3, updatedAt: serverTimestamp() }), { code: 'permission-denied' });
    await saveCustomerMaterials({ ...materialParams, project: materialProject, itemId: materialRef.id,
      item: { ...materialInput, promisedDate: '2027-01-20' } });
    materialProject = { id: modeledProjectId, ...(await getDocFromServer(materialProjectRef)).data() };
    assert.ok(materialProject.forecastEndDate > originalForecast);
    const material = (await getDocFromServer(materialRef)).data();
    const dateAudit = (await getDocFromServer(doc(db, 'auditLogs', material.auditId))).data();
    assert.match(dateAudit.beforeValue, /Prometida: 13\/01\/2027/);
    assert.match(dateAudit.afterValue, /Prometida: 20\/01\/2027/);
    await assert.rejects(saveProjectStage({
      uid, actor, project: materialProject, knownStages: materialStages, stageId: firstStage.id, moveTo: 'Em andamento',
    }), /aguardando material do cliente/);
    assert.equal(await saveCustomerMaterials({ ...materialParams, project: materialProject, templateLeadDays: 7 }), 3);
    materialProject = { id: modeledProjectId, ...(await getDocFromServer(materialProjectRef)).data() };
    assert.equal(await saveCustomerMaterials({ ...materialParams, project: materialProject, templateLeadDays: 7 }), 0);

    const denial = { code: 'permission-denied' };
    const loanId = credit.id;
    const loanRef = doc(db, 'transactions', loanId);
    await assert.rejects(deleteDoc(loanRef), denial);
    await assert.rejects(updateDoc(loanRef, { status: 'Estornado', updatedAt: serverTimestamp() }), denial);
    await assert.rejects(reverseFinancialMovement(uid, actor, loanId, '   '), /Informe um motivo/);
    await reverseFinancialMovement(uid, actor, loanId, 'Lançado em duplicidade');
    const reversed = (await getDocFromServer(loanRef)).data();
    const inverseRef = doc(db, 'transactions', reversed.reversalId);
    const inverse = (await getDocFromServer(inverseRef)).data();
    assert.equal(reversed.status, 'Estornado');
    assert.equal(inverse.status, 'Estorno');
    assert.equal(inverse.reversalOfId, loanId);
    assert.equal(inverse.amount, reversed.amount);
    const reversalAudit = (await getDocFromServer(doc(db, 'auditLogs', reversed.reversalAuditId))).data();
    assert.equal(reversalAudit.entityId, loanId);
    assert.equal(reversalAudit.afterValue, 'Lançado em duplicidade');
    assert.equal((await getDocFromServer(doc(db, 'debts', loan.debtId))).data().principalBalance, 0);
    await assert.rejects(updateDoc(inverseRef, { amount: 700, updatedAt: serverTimestamp() }), denial);
    await assert.rejects(reverseFinancialMovement(uid, actor, loanId, 'Tentativa repetida'), /indisponível/);
    await recordFinancialTransaction(uid, actor, {
      date: loan.date, description: 'Crédito com baixa parcial', entryKind: 'loan', category: 'Empréstimo',
      projectId: 'Empresa', amount: loan.amount, isForecast: false, status: 'Não é receita', paymentMethod: 'Pix',
    }, undefined, { creditor: 'Credor do teste', debtType: 'Empréstimo bancário' });
    const posted = (await getDocsFromServer(query(collection(db, 'transactions'),
      where('ownerUid', '==', uid), where('description', '==', 'Crédito com baixa parcial'), limit(1)))).docs[0];
    const changedDebt = doc(db, 'debts', posted.data().debtId);
    await updateDoc(changedDebt, { principalBalance: 900, status: 'Em dia', updatedAt: serverTimestamp() });
    await reverseFinancialMovement(uid, actor, posted.id, 'Corrigir o lançamento original');
    assert.equal((await getDocFromServer(posted.ref)).data().status, 'Estornado');
    assert.equal((await getDocFromServer(changedDebt)).data().principalBalance, 900);

    const parcel = (await getDocsFromServer(query(collection(db, 'parcelas'), where('ownerUid', '==', uid), limit(1)))).docs[0];
    const originalParcel = { id: parcel.id, ...parcel.data() };
    const openedPhone = '5524999991212';
    const history = collection(clientRef, 'whatsappHistory');
    const sendParams = { uid, actor, clientId: clientRef.id, openedPhone };
    const reminderId = 'test-reminder';
    const reminderTarget = { model: 'installmentDue', projectId: originalParcel.projectId, sourceId: parcel.id };
    const reminderRef = doc(history, reminderId);
    await assert.rejects(updateDoc(parcel.ref, {
      reminderMessageId: reminderId, reminderSentAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }), denial);
    await assert.rejects(setDoc(reminderRef, { ...meta, ...reminderTarget }), denial);
    await assert.rejects(recordWhatsAppSend({ ...sendParams, openedPhone: '5524999990055', messageId: reminderId,
      target: reminderTarget }), /contato do cliente mudou/);
    await recordWhatsAppSend({ ...sendParams, messageId: reminderId, target: reminderTarget });
    await recordWhatsAppSend({ ...sendParams, messageId: reminderId, target: reminderTarget });
    const reminder = (await getDocFromServer(reminderRef)).data();
    const remindedParcel = (await getDocFromServer(parcel.ref)).data();
    assert.equal(reminder.model, 'installmentDue');
    assert.equal(reminder.createdBy, actor);
    assert.equal(remindedParcel.reminderMessageId, reminderId);
    assert.equal(remindedParcel.reminderSentAt.toMillis(), reminder.createdAt.toMillis());
    assert.deepEqual(Object.keys(reminder).sort(),
      ['createdAt', 'createdBy', 'model', 'ownerUid', 'projectId', 'sourceId', 'updatedAt', 'updatedBy'].sort());
    await assert.rejects(updateDoc(reminderRef, { model: 'installmentOverdue' }), denial);
    await assert.rejects(deleteDoc(reminderRef), denial);
    await assert.rejects(getDocsFromServer(history), denial);
    assert.equal((await getDocsFromServer(query(history, limit(25)))).size, 1);

    const settingsRef = doc(db, 'companySettings', uid);
    const settings = (await getDocFromServer(settingsRef)).data();
    const templates = { ...whatsappTemplates(), installmentDue: 'Olá, {cliente}. A parcela vence em {vencimento}.' };
    await upsertCompanySettings(uid, actor, settings, { whatsappTemplates: templates });
    assert.deepEqual((await getDocFromServer(settingsRef)).data().whatsappTemplates, templates);
    await upsertCompanySettings(uid, actor, settings, { invoiceIssuerUrl: 'https://example.invalid/emissor', invoiceAlertDays: 4 });
    assert.equal((await getDocFromServer(settingsRef)).data().invoiceAlertDays, 4);
    await assert.rejects(updateDoc(settingsRef, { invoiceAlertDays: -1, updatedAt: serverTimestamp() }), denial);
    await upsertCompanySettings(uid, actor, settings, { cashMinimum: 1250.35, cashWarningMonths: 7 });
    const cashSettings = (await getDocFromServer(settingsRef)).data();
    assert.equal(cashSettings.cashMinimum, 1250.35);
    assert.equal(cashSettings.cashWarningMonths, 7);
    const gettingStarted = { completed: ['company', 'access'], skipped: ['charges'], current: 'goals', finished: false };
    await upsertCompanySettings(uid, actor, cashSettings, { gettingStarted });
    assert.deepEqual((await getDocFromServer(settingsRef)).data().gettingStarted, gettingStarted);
    for (const invalid of [{ ...gettingStarted, skipped: ['company'] }, { ...gettingStarted, current: 'unknown' }, { ...gettingStarted, completed: ['company', 'company'] }]) {
      await assert.rejects(updateDoc(settingsRef, { gettingStarted: invalid, updatedAt: serverTimestamp() }), denial);
    }
    for (const invalid of [{ cashMinimum: -1 }, { cashWarningMonths: 2.5 }, { cashWarningMonths: 13 }]) {
      await assert.rejects(updateDoc(settingsRef, { ...invalid, updatedAt: serverTimestamp() }), denial);
    }
    await assert.rejects(updateDoc(settingsRef, { invoiceIssuerUrl: 'javascript:alert(1)', updatedAt: serverTimestamp() }), denial);
    await assert.rejects(updateDoc(settingsRef, { 'whatsappTemplates.unexpected': 'x', updatedAt: serverTimestamp() }), denial);

    await linkProjectClient(uid, actor, modeledProjectId, clientRef.id);
    const milestone = materialStages.find((stage) => stage.isMilestone);
    assert.ok(milestone);
    for (const [model, sourceId] of [['material', materialRef.id], ['milestone', milestone.id]]) {
      await recordWhatsAppSend({ ...sendParams, messageId: 'test-' + model, target: { model, projectId: modeledProjectId, sourceId } });
      assert.equal((await getDocFromServer(doc(history, 'test-' + model))).data().model, model);
    }
    await markInstallmentReceived(uid, actor, originalParcel, '2026-01-15', 'Pix');
    const received = (await getDocFromServer(parcel.ref)).data();
    await assert.rejects(updateDoc(parcel.ref, { status: 'A vencer', updatedAt: serverTimestamp() }), denial);
    await assert.rejects(reverseFinancialMovement(uid, actor, received.transactionId, 'Retorno avulso'), /parcela/);
    await undoInstallmentReceipt(uid, actor, parcel.id, 'Parcela selecionada por engano');
    const reopened = (await getDocFromServer(parcel.ref)).data();
    assert.equal(reopened.status, 'A vencer');
    assert.equal(reopened.receivedDate, '');
    assert.equal(reopened.transactionId, '');
    assert.equal(reopened.amount, originalParcel.amount);
    assert.equal(reopened.reminderMessageId, reminderId);
    const reversedReceipt = (await getDocFromServer(doc(db, 'transactions', received.transactionId))).data();
    assert.equal(reversedReceipt.status, 'Estornado');
    assert.equal(reversedReceipt.reversalAuditId, reopened.receiptReversalAuditId);
    await markInstallmentReceived(uid, actor, originalParcel, '2026-01-16', 'Pix');
    assert.notEqual((await getDocFromServer(parcel.ref)).data().transactionId, received.transactionId);

    const state = (await getDocFromServer(clientRef)).data();
    const undo = prepareEditUndo(uid, actor, [{ ref: clientRef, before: state, after: { notes: 'Editar no teste' } }]);
    await updateRecord('clients', clientRef.id, uid, actor, { notes: 'Editar no teste' }, 'Editar');
    await undo();
    assert.equal((await getDocFromServer(clientRef)).data().notes, state.notes);
    await assert.rejects(undo(), /registro mudou/);

    await assert.rejects(updateDoc(clientRef, {
      archive: { at: serverTimestamp(), by: actor }, updatedAt: serverTimestamp(),
    }), denial);
    await setRecordArchived(uid, actor, 'clients', clientRef.id, true);
    assert.equal((await getDocFromServer(clientRef)).data().archive.by, actor);
    await assert.rejects(updateDoc(clientRef, { name: 'Alteração de arquivado', updatedAt: serverTimestamp() }), denial);
    await assert.rejects(deleteDoc(clientRef), denial);

    const { initializeApp: initializeAdmin, deleteApp: deleteAdmin } = await import('firebase-admin/app');
    const { getFirestore: getAdminFirestore } = await import('firebase-admin/firestore');
    const admin = initializeAdmin({ projectId: 'demo-pilotis' }, 'record-lifecycle');
    try {
      const adminDb = getAdminFirestore(admin, config.firestore[0].database);
      const noticeParcelId = 'external-notice-parcel';
      const noticeDate = '2030-11-29';
      const preferences = { email: true, push: true, time: '08:00', leadDays: 1,
        types: { due: true, overdue: false, certificates: false, cash: false } };
      const uniqueSecret = 's'.repeat(40);
      let now = new Date('2030-11-28T10:59:00Z');
      let pushes = [];
      const transport = (await import('express')).default();
      const router = createExternalNoticeRouter({
        database: () => adminDb, authorizedEmail: 'gabrielmaxgestor@gmail.com',
        verifyToken: async (token) => ({ uid, email: 'gabrielmaxgestor@gmail.com', email_verified: token === 'company' }),
        companyUser: async () => ({ uid, email: 'gabrielmaxgestor@gmail.com', email_verified: true }),
        settings: () => ({ secret: uniqueSecret, origin: 'https://pilotis.example.invalid' }),
        now: () => now, push: async (_token, notice) => pushes.push(notice),
      });
      transport.use('/api/notifications', router);
      const noticeServer = transport.listen(0, '127.0.0.1');
      try {
        if (!noticeServer.listening) await new Promise((resolve) => noticeServer.once('listening', resolve));
        const base = 'http://127.0.0.1:' + noticeServer.address().port + '/api/notifications/';
        const post = (path, key, body) => fetch(base + path, {
          method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        await adminDb.collection('parcelas').doc(noticeParcelId).set({ ownerUid: uid, status: 'A vencer',
          amount: 1345.67, dueDate: noticeDate, label: 'Nome privado', projectId: 'work' });
        const prefs = doc(db, 'companySettings', uid);
        await updateDoc(prefs, { noticePreferences: preferences, updatedBy: actor, updatedAt: serverTimestamp() });
        await assert.rejects(updateDoc(prefs, { noticePreferences: { ...preferences, time: '25:00' },
          updatedAt: serverTimestamp() }), { code: 'permission-denied' });
        assert.equal((await post('run', 'wrong-secret')).status, 401);
        assert.equal((await post('device', 'company', { token: 'x'.repeat(40), enabled: true, actor })).status, 204);
        const early = await (await post('run', uniqueSecret)).json();
        assert.equal(early.email, null);
        assert.equal(early.pushed, 1);
        now = new Date('2030-11-28T11:00:00Z');
        const [a, b] = await Promise.all([post('run', uniqueSecret), post('run', uniqueSecret)]);
        const reports = await Promise.all([a.json(), b.json()]);
        const mail = reports.filter((row) => row.email);
        assert.equal(mail.length, 1, JSON.stringify(reports));
        assert.match(mail[0].email.body, /^Parcela a receber vence amanhã\nhttps:\/\/pilotis\.example\.invalid/);
        assert.doesNotMatch(mail[0].email.body, /1345|Nome privado/);
        assert.equal(pushes.length, 1);
        const next = await (await post('run', uniqueSecret)).json();
        assert.deepEqual(next, { email: null, pushed: 0 });
        await updateDoc(prefs, { noticePreferences: { ...preferences, types: { ...preferences.types, due: false } },
          updatedBy: actor, updatedAt: serverTimestamp() });
        await adminDb.collection('parcelas').doc(noticeParcelId + '-next').set({ ownerUid: uid, status: 'A vencer',
          amount: 1, dueDate: '2030-11-30', label: 'Parcela', projectId: 'work' });
        now = new Date('2030-11-29T11:00:00Z');
        assert.deepEqual(await (await post('run', uniqueSecret)).json(), { email: null, pushed: 0 });
        await adminDb.collection('parcelas').doc(noticeParcelId).delete();
        await adminDb.collection('parcelas').doc(noticeParcelId + '-next').delete();
      } finally {
        await new Promise((resolve) => noticeServer.close(resolve));
      }
      await recordAccountingPackageExport(uid, actor, '2026-11-01', '2026-11-30');
      const exportLog = await adminDb.collection('auditLogs').where('ownerUid', '==', uid)
        .where('entityType', '==', 'accountingPackage').get();
      assert.equal(exportLog.size, 1);
      assert.equal(exportLog.docs[0].get('registeredBy'), actor);
      assert.equal(exportLog.docs[0].get('afterValue'), '01/11/2026 a 30/11/2026');
      assert.equal(typeof exportLog.docs[0].get('createdAt').toMillis(), 'number');
      await assert.rejects(permanentRecordDeletion(adminDb, uid, 'clients', clientRef.id, actor), /vínculos/);
      await setRecordArchived(uid, actor, 'clients', clientRef.id, false);
      assert.equal((await getDocFromServer(clientRef)).data().archive, undefined);
      const quote = (await getDocsFromServer(query(collection(db, 'quotes'),
        where('ownerUid', '==', uid), limit(1)))).docs[0];
      const employee = doc(collection(db, 'employees'));
      await setDoc(employee, { ...meta, name: 'Colaborador do teste', role: 'Alvenaria', employmentType: 'CLT', baseSalary: 4000 });
      for (const [entity, id] of [['quotes', quote.id], ['projects', modeledProjectId], ['employees', employee.id]]) {
        const ref = doc(db, entity, id);
        await setRecordArchived(uid, actor, entity, id, true);
        const archived = (await getDocFromServer(ref)).data();
        assert.equal(archived.archive.by, actor);
        await assert.rejects(deleteDoc(ref), denial);
        await setRecordArchived(uid, actor, entity, id, false);
        assert.equal((await getDocFromServer(ref)).data().archive, undefined);
      }
      const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAYACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKACiiigAooooAKKKKAP/2Q==', 'base64');
      let serverNow = Date.parse('2027-01-29T15:00:00Z');
      const reports = createWorkReportStore(adminDb, async () => jpeg, () => serverNow);
      const reportLogId = 'report-test-' + randomUUID();
      const logRef = adminDb.collection('dailyLogs').doc(reportLogId);
      await logRef.set({
        ownerUid: uid, projectId: modeledProjectId, date: '2027-01-20', photoIds: ['test-photo'], photoBackend: 'firestore',
      });
      await logRef.collection('photos').doc('test-photo').set({ ownerUid: uid, mimeType: 'image/jpeg', content: jpeg });
      await adminDb.collection('companySettings').doc(uid).update({ companyName: 'Marca do emulador',
        accentColor: '#1F3A5F', logoDataUrl: 'data:image/jpeg;base64,' + jpeg.toString('base64'), pdfShowLogo: true });
      await adminDb.collection('stages').doc(firstStage.id).update({ status: 'Concluída', completedDate: '2027-01-18', progressPct: 100 });
      const selected = [{ logId: reportLogId, photoId: 'test-photo', caption: 'Fundação executada' }];
      await reports.saveApproval(uid, actor, modeledProjectId, { id: '', title: 'Aprovar acabamento', dueDate: '2027-02-05', approvedAt: '' });
      await assert.rejects(reports.generate(uid, actor, modeledProjectId, '2027-01', selected, jpeg.toString('base64'), false), /autorização/);
      await assert.rejects(reports.generate(uid, actor, originalParcel.projectId, '2027-01', selected, jpeg.toString('base64'), true), /diário da obra/);

      const express = (await import('express')).default;
      const httpApp = express();
      httpApp.get('/relatorio', showSharedWorkReport);
      httpApp.use('/api/work-reports', createWorkReportRouter({
        store: () => reports, authorizedEmail: 'gabrielmaxgestor@gmail.com',
        verifyToken: async (token) => ({ uid: token === 'company' ? uid : 'outro-usuario', email_verified: true,
          email: 'gabrielmaxgestor@gmail.com' }),
      }));
      const http = httpApp.listen(0, '127.0.0.1');
      try {
        if (!http.listening) await new Promise((resolve) => http.once('listening', resolve));
        const origin = 'http://127.0.0.1:' + http.address().port;
        const api = origin + '/api/work-reports';
        const endpoint = api + '/projects/' + modeledProjectId;
        const send = (url, payload, token = '') => fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
          body: JSON.stringify(payload),
        });
        const generation = { actor, month: '2027-01', photos: selected, photosAuthorized: true, logoJpeg: jpeg.toString('base64') };
        assert.equal((await send(endpoint, generation)).status, 401);
        assert.equal((await send(endpoint, generation, 'other')).status, 404);
        const createdResponse = await send(endpoint, generation, 'company');
        assert.equal(createdResponse.status, 201, await createdResponse.clone().text());
        const created = await createdResponse.json();
        assert.equal(created.month, '2027-01');
        assert.equal(created.createdBy, 'Responsável administrativo');
        const reportRef = doc(db, 'projects', modeledProjectId, 'workReports', created.id);
        await assert.rejects(getDocFromServer(reportRef), denial);
        await assert.rejects(getDocFromServer(doc(db, 'projects', modeledProjectId, 'workReports', created.id, 'pdf', '0')), denial);
        const download = await fetch(endpoint + '/' + created.id + '/pdf', { headers: { Authorization: 'Bearer company' } });
        assert.equal(download.status, 200);
        const pdf = Buffer.from(await download.arrayBuffer());
        const content = pdf.toString('ascii');
        assert.ok(content.startsWith('%PDF-1.4'));
        for (const label of ['Marca do emulador', 'Aprovar acabamento', 'Fundação executada', '20/01/2027', '18/01/2027']) {
          assert.ok(content.includes(pdfText(label)), label);
        }
        assert.equal(content.match(/\/Subtype \/Image/g)?.length, 2);
        assert.ok(!content.includes(pdfText('R$ 12.000,00')));
        assert.ok(!content.includes(pdfText(modeledProjectId)));
        assert.ok(!content.includes(pdfText('Confirmação no emulador')));

        const sharing = endpoint + '/' + created.id;
        const link = await (await send(sharing + '/share', { actor }, 'company')).json();
        assert.match(link.token, /^[A-Za-z0-9_-]{43}$/);
        assert.equal(Date.parse(link.report.shareExpiresAt) - serverNow, 30 * 86_400_000);
        const stored = (await adminDb.doc('projects/' + modeledProjectId + '/workReports/' + created.id).get()).data();
        assert.notEqual(stored.shareHash, link.token);
        await assert.rejects(getDocFromServer(doc(db, 'workReportShares', stored.shareHash)), denial);
        const publicAccess = (token) => send(api + '/public', { token });
        const page = await fetch(origin + '/relatorio');
        assert.match(page.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
        assert.match(await page.text(), /location\.hash/);
        const response = await publicAccess(link.token);
        assert.equal(response.status, 200);
        assert.match(response.headers.get('Cache-Control'), /no-store/);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), pdf);
        assert.equal((await publicAccess('x'.repeat(43))).status, 404);
        assert.equal((await publicAccess(created.id)).status, 404);
        const sent = await (await send(sharing + '/sent', { actor }, 'company')).json();
        assert.ok(sent.report.sentAt);
        assert.equal(sent.report.sentBy, 'Responsável administrativo');
        assert.equal((await send(sharing + '/revoke', { actor }, 'company')).status, 200);
        assert.equal((await publicAccess(link.token)).status, 404);
        const rotated = await (await send(sharing + '/share', { actor }, 'company')).json();
        assert.notEqual(rotated.token, link.token);
        serverNow += 30 * 86_400_000;
        assert.equal((await publicAccess(rotated.token)).status, 404);
        const listed = await (await fetch(endpoint, { headers: { Authorization: 'Bearer company' } })).json();
        assert.equal(listed.reports[0].shareActive, false);
        assert.equal(listed.reports[0].sentAt, sent.report.sentAt);
        const audit = await adminDb.collection('auditLogs').where('entityId', '==', created.id).get();
        assert.ok(audit.docs.some((row) => row.data().summary === 'Relatório gerado'));
        assert.ok(audit.docs.some((row) => row.data().summary === 'Envio do relatório registrado'));
      } finally {
        await new Promise((resolve) => http.close(resolve));
      }

      await adminDb.doc('projects/' + modeledProjectId).update({ status: 'Concluída' });
      const testimonialTarget = { model: 'testimonial', projectId: modeledProjectId, sourceId: modeledProjectId };
      await recordWhatsAppSend({ ...sendParams, messageId: 'test-testimonial', target: testimonialTarget });
      assert.equal((await getDocFromServer(doc(history, 'test-testimonial'))).data().model, 'testimonial');
      assert.match((await getDocFromServer(doc(db, 'projectFollowUps', modeledProjectId))).data().testimonialRequestedAt, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal((await getDocFromServer(clientRef)).data().testimonialStatus, 'Solicitado');

      const legacy = adminDb.collection('parcelas').doc();
      const currentParcel = (await adminDb.doc('parcelas/' + parcel.id).get()).data();
      await legacy.set({ ...currentParcel, status: 'Recebida', transactionId: '', receivedDate: '2026-01-15' });
      await undoInstallmentReceipt(uid, actor, legacy.id, 'Corrigir parcela legada');
      assert.equal((await legacy.get()).data().status, 'A vencer');
      const unlinked = doc(collection(db, 'clients'));
      const unlinkedData = { ...meta, name: 'Cadastro independente no teste', origin: '', status: 'Potencial' };
      await setDoc(unlinked, unlinkedData);
      await setRecordArchived(uid, actor, 'clients', unlinked.id, true);
      await permanentRecordDeletion(adminDb, uid, 'clients', unlinked.id, actor);
      assert.equal((await adminDb.doc('clients/' + unlinked.id).get()).exists, false);
      await assert.rejects(setDoc(unlinked, unlinkedData), denial);

      const template = (await matching('parcelas', adjusted.projectId)).docs[0].data();
      const batchParcels = Array.from({ length: 5 }, (_, index) => ({ kind: 'installment', id: 'batch-parcel-' + index }));
      for (const [index, item] of batchParcels.entries()) await setDoc(doc(db, 'parcelas', item.id), {
        ...template, ...meta, amount: 125, number: index + 1, label: 'Lote ' + (index + 1),
        status: 'A vencer', transactionId: '', receivedDate: '',
      });
      await assert.rejects(settleFinancialBatch(uid, actor,
        [...batchParcels.slice(0, 4), { kind: 'installment', id: 'missing-batch-parcel' }], '2026-01-20', 'Pix'));
      for (const item of batchParcels) assert.equal((await getDocFromServer(doc(db, 'parcelas', item.id))).data().status, 'A vencer');
      await settleFinancialBatch(uid, actor, batchParcels, '2026-01-20', 'Pix');
      for (const item of batchParcels) {
        const result = (await getDocFromServer(doc(db, 'parcelas', item.id))).data();
        assert.equal(result.status, 'Recebida'); assert.equal(result.receivedDate, '2026-01-20');
        const movement = (await getDocFromServer(doc(db, 'transactions', result.transactionId))).data();
        assert.equal(movement.amount, 125); assert.equal(movement.paymentMethod, 'Pix');
      }
      await correctInstallmentReceipt(uid, 'Responsável administrativo', batchParcels[0].id, '2026-01-19', 'Dinheiro');
      const corrected = (await getDocFromServer(doc(db, 'parcelas', batchParcels[0].id))).data();
      const correctedMovement = (await getDocFromServer(doc(db, 'transactions', corrected.transactionId))).data();
      assert.equal(corrected.receivedDate, '2026-01-19'); assert.equal(corrected.createdBy, actor);
      assert.equal(corrected.updatedBy, 'Responsável administrativo');
      assert.equal(correctedMovement.date, '2026-01-19'); assert.equal(correctedMovement.paymentMethod, 'Dinheiro');
      await assert.rejects(updateDoc(doc(db, 'parcelas', batchParcels[0].id), { receivedDate: '2026-01-18', updatedAt: serverTimestamp() }), denial);
      const batchBills = Array.from({ length: 5 }, (_, index) => ({ kind: 'transaction', id: 'batch-bill-' + index }));
      for (const item of batchBills) await setDoc(doc(db, 'transactions', item.id), {
        ...meta, date: '2026-01-20', dueDate: '2026-01-20', description: item.id, entryKind: 'expense',
        category: 'Outros', projectId: 'Empresa', projectName: 'Empresa', amount: 100,
        isForecast: true, status: 'A vencer', invoiceStatus: 'Não se aplica', paymentMethod: 'Pix', source: 'manual',
      });
      await settleFinancialBatch(uid, actor, batchBills, '2026-01-20', 'Dinheiro');
      for (const item of batchBills) {
        const result = (await getDocFromServer(doc(db, 'transactions', item.id))).data();
        assert.equal(result.status, 'Pago'); assert.equal(result.date, '2026-01-20'); assert.equal(result.paymentMethod, 'Dinheiro');
      }
      const pendingBill = doc(db, 'transactions', 'batch-pending');
      const paidBill = (await getDocFromServer(doc(db, 'transactions', batchBills[0].id))).data();
      await setDoc(pendingBill, { ...paidBill, ...meta, status: 'A vencer', isForecast: true });
      await assert.rejects(settleFinancialBatch(uid, actor, [{ kind: 'transaction', id: pendingBill.id }, batchBills[0]], '2026-01-20', 'Pix'));
      assert.equal((await getDocFromServer(pendingBill)).data().isForecast, true);
      const closingStageId = 'closing-stage-pending';
      const stageTemplate = (await adminDb.collection('stages').limit(1).get()).docs[0].data();
      await adminDb.doc('stages/' + closingStageId).set({ ...stageTemplate, ownerUid: uid, projectId: adjusted.projectId,
        status: 'Em andamento', progressPct: 50, popId: '', popReview: null, checklistCompleted: [] });
      await adminDb.doc('projects/' + adjusted.projectId).update({ status: 'Em execução', scheduleStageIds: [closingStageId] });
      await assert.rejects(closeProject(uid, actor, adjusted.projectId, [], '', 'Documentação em emissão'), /etapas/i);
      const closingPopId = 'closing-pop';
      const popTemplate = (await adminDb.collection('pops').limit(1).get()).docs[0].data();
      await adminDb.doc('pops/' + closingPopId).set({ ...popTemplate, ownerUid: uid, publicationNumber: 1, version: 'v1.0', acceptanceCriteria: ['Entrega conferida'] });
      await adminDb.doc('stages/' + closingStageId).update({ status: 'Concluída', progressPct: 100, popId: closingPopId, completedDate: '2026-01-20' });
      await assert.rejects(closeProject(uid, actor, adjusted.projectId), /motivo/i);
      await closeProject(uid, actor, adjusted.projectId, [], '', 'Aguardando regularização dos documentos');
      const closedProject = (await getDocFromServer(doc(db, 'projects', adjusted.projectId))).data();
      const closure = (await getDocFromServer(doc(db, 'projectClosures', adjusted.projectId))).data();
      assert.equal(closedProject.status, 'Concluída'); assert.equal(closedProject.warrantyStartDate, closure.date);
      assert.ok(closure.pendingIds.includes('art')); assert.ok(closure.pendingIds.includes('quality'));
      assert.equal(closure.pendingReason, 'Aguardando regularização dos documentos');
      const closedState = async () => ({ projects: [{ ...closedProject, id: adjusted.projectId }], projectClosures: [{ ...closure, id: adjusted.projectId }],
        stages: (await matching('stages', adjusted.projectId)).docs.map((item) => ({ ...item.data(), id: item.id })),
        pops: [{ ...popTemplate, id: closingPopId, publicationNumber: 1, acceptanceCriteria: ['Entrega conferida'] }],
        transactions: (await matching('transactions', adjusted.projectId)).docs.map((item) => ({ ...item.data(), id: item.id })),
        installments: (await matching('parcelas', adjusted.projectId)).docs.map((item) => ({ ...item.data(), id: item.id })),
        complianceItems: (await matching('complianceItems', adjusted.projectId)).docs.map((item) => ({ ...item.data(), id: item.id })),
      });
      assert.ok(getActiveClosurePendencies(await closedState(), closure.date).some((item) => item.id === 'art'));
      const closingArt = (await matching('complianceItems', adjusted.projectId)).docs.find((item) => item.data().title === 'ART/RRT');
      await updateDoc(closingArt.ref, { fileName: 'ART-regularizada.pdf', status: 'Anexado', updatedBy: actor, updatedAt: serverTimestamp() });
      await assert.rejects(regularizeClosedStageChecklist(uid, actor, closingStageId, []), /critérios/i);
      await regularizeClosedStageChecklist(uid, actor, closingStageId, ['Entrega conferida']);
      assert.equal(getActiveClosurePendencies(await closedState(), closure.date).some((item) => item.id === 'art' || item.id === 'quality'), false);
      const quickProjectId = 'quick-stage-project';
      const { closureDate: oldClosure, ...quickProject } = (await adminDb.doc('projects/' + adjusted.projectId).get()).data();
      await adminDb.doc('projects/' + quickProjectId).set({ ...quickProject, name: 'Criação rápida', status: 'Em execução',
        warrantyStartDate: '', scheduleRevision: 1, scheduleStageIds: [] });
      const quickPayload = { projectId: quickProjectId, name: 'Pintura', wbsCode: '', phase: '', responsible: '', startWeek: 0,
        durationWeeks: 1, baselineStartWeek: 0, baselineDurationWeeks: 1, progressPct: 0, budgetedCost: 0,
        popId: '', dependsOn: [], isMilestone: false, status: 'A fazer', materialExpectedDate: '', delayCategory: '', delayJustification: '', checklistCompleted: [], deliverable: '' };
      await saveProjectStage({ uid, actor, project: { id: quickProjectId, scheduleRevision: 1 }, knownStages: [], payload: quickPayload });
      let quickStage = (await matching('stages', quickProjectId)).docs[0];
      assert.equal(quickStage.data().wbsCode, '1'); assert.equal(quickStage.data().phase, 'Execução');
      assert.equal(quickStage.data().standardChecklist.length, 3);
      const quickArgs = async () => ({ uid, actor, project: { id: quickProjectId,
        scheduleRevision: (await getDocFromServer(doc(db, 'projects', quickProjectId))).data().scheduleRevision }, knownStages: [{ id: quickStage.id }], stageId: quickStage.id });
      const quickFields = (stage) => { const { ownerUid, createdBy, createdAt, updatedBy, updatedAt, ...fields } = stage; return fields; };
      await saveProjectStage({ ...await quickArgs(), payload: { ...quickFields(quickStage.data()), status: 'Em andamento', durationWeeks: 2,
        delayCategory: 'Chuva', delayJustification: '' } });
      quickStage = await getDocFromServer(quickStage.ref);
      assert.equal(quickStage.data().delayJustification, 'Atraso por chuva.'); assert.equal(quickStage.data().baselineDurationWeeks, 1);
      await saveProjectStage({ ...await quickArgs(), moveTo: 'Em conferência' });
      await assert.rejects(saveProjectStage({ ...await quickArgs(), moveTo: 'Concluída' }), /checklist/i);
      quickStage = await getDocFromServer(quickStage.ref);
      await saveProjectStage({ ...await quickArgs(), payload: { ...quickFields(quickStage.data()), status: 'Concluída',
        standardChecklist: ['Acabamento aprovado', 'Local limpo'], checklistCompleted: ['Acabamento aprovado', 'Local limpo'] } });
      quickStage = await getDocFromServer(quickStage.ref);
      assert.equal(quickStage.data().status, 'Concluída'); assert.equal(quickStage.data().popReview, null);
      assert.deepEqual(quickStage.data().standardChecklist, ['Acabamento aprovado', 'Local limpo']);
      const synchronizedId = batchParcels[1].id;
      let synchronized = (await getDocFromServer(doc(db, 'parcelas', synchronizedId))).data();
      let synchronizedMovementId = synchronized.transactionId;
      await adminDb.doc('transactions/' + synchronizedMovementId).update({ installmentId: '' });
      await correctReceipt(uid, actor, { transactionId: synchronizedMovementId }, { date: '2026-01-19', amount: 147.32, dueDate: '2026-01-25' });
      synchronized = (await getDocFromServer(doc(db, 'parcelas', synchronizedId))).data();
      assert.equal(synchronized.amount, 147.32); assert.equal(synchronized.receivedDate, '2026-01-19');
      await assert.rejects(updateDoc(doc(db, 'transactions', synchronizedMovementId), { amount: 199, updatedAt: serverTimestamp() }), denial);
      await markReceiptInvoiceIssued(uid, actor, { installmentId: synchronizedId });
      for (const [name, id] of [['parcelas', synchronizedId], ['transactions', synchronizedMovementId]]) {
        const result = (await getDocFromServer(doc(db, name, id))).data();
        assert.equal(result.invoiceStatus, 'Emitida'); assert.equal(result.amount, 147.32);
      }
      const legacyInvoice = { number: 'LEG-17', issuedDate: '2026-01-19', url: '' };
      await adminDb.doc('parcelas/' + synchronizedId).update({ invoiceDetails: legacyInvoice });
      await adminDb.doc('transactions/' + synchronizedMovementId).delete();
      await markReceiptInvoiceIssued(uid, actor, { installmentId: synchronizedId });
      synchronized = (await getDocFromServer(doc(db, 'parcelas', synchronizedId))).data();
      synchronizedMovementId = synchronized.transactionId;
      assert.deepEqual((await getDocFromServer(doc(db, 'transactions', synchronizedMovementId))).data().invoiceDetails, legacyInvoice);
      await updateRecord('parcelas', synchronizedId, uid, actor, { amount: 151 }, 'Correção pelo cadastro da parcela');
      assert.equal((await getDocFromServer(doc(db, 'transactions', synchronizedMovementId))).data().amount, 151);
    } finally {
      await deleteAdmin(admin);
    }
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
});

test('IA REST usa a sessão, pagina dados da empresa e preserva histórico imutável', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const { initializeApp, deleteApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = initializeApp({ projectId: 'demo-pilotis' }, 'rest-ai-' + randomUUID());
  const database = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8')).firestore[0].database;
  const db = getFirestore(app, database);
  const uid = 'ai-rest-' + randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const tokenFor = (owner, email = 'gabrielmaxgestor@gmail.com', verified = true) => [
    { alg: 'none', typ: 'JWT' },
    { aud: 'demo-pilotis', iss: 'https://securetoken.google.com/demo-pilotis', sub: owner, user_id: owner,
      iat: now, exp: now + 3600, auth_time: now, email, email_verified: verified,
      firebase: { sign_in_provider: 'password', identities: {} } },
  ].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.';
  const { createAiRestStore } = await withEmulatorDb({}, () => import('../src/server/aiRestStore.ts'));
  const target = { projectId: 'demo-pilotis', databaseId: database };
  try {
    const batch = db.batch();
    for (let index = 0; index < 201; index++) batch.set(db.collection('debts').doc(uid + '-' + String(index).padStart(3, '0')),
      { ownerUid: uid, creditor: 'Banco', principalBalance: index + 0.5 });
    batch.set(db.collection('debts').doc(uid + '-foreign'), { ownerUid: 'foreign', creditor: 'Outro banco', principalBalance: 999999 });
    batch.set(db.collection('debts').doc(uid + '-shared'), { ownerUid: 'cXRaj2P6PGZZ3LrySShiidsZCtw1', creditor: uid, principalBalance: 5 });
    await batch.commit();
    const store = createAiRestStore(target, tokenFor(uid), uid);
    const data = await store.read(uid, new Set(['debts']));
    assert.equal(data.debts.length, 201);
    assert.equal(data.debts[0].principalBalance, 0.5);
    assert.ok(data.debts.every((debt) => debt.ownerUid === uid));
    const id = randomUUID();
    const turn = { ownerUid: uid, conversationId: id, mode: 'Analista', question: 'Qual o saldo da dívida?',
      weekly: false, week: '2026-12-07', answer: { text: 'Saldo', facts: [], suggestions: [], guidance: false, consulted: [], explanation: '' },
      createdBy: 'Responsável administrativo', updatedBy: 'Responsável administrativo',
      createdAt: new Date().toISOString(), updatedAt: '' };
    turn.updatedAt = turn.createdAt;
    const [first, duplicate] = await Promise.all([store.save(uid, id, turn), store.save(uid, id, { ...turn, question: 'Duplicada' })]);
    assert.equal(first.question, duplicate.question);
    assert.equal((await store.history(uid)).length, 1);
    assert.equal((await store.find(uid, id)).id, id);
    await assert.rejects(store.read('foreign', new Set(['debts'])));
    await assert.rejects(createAiRestStore(target, tokenFor('foreign'), uid).find(uid, id));
    await assert.rejects(createAiRestStore(target, tokenFor(uid, 'intruso@example.invalid'), uid).read(uid, new Set(['debts'])));
    await assert.rejects(createAiRestStore(target, tokenFor(uid, 'gabrielmaxgestor@gmail.com', false), uid).find(uid, id));
    await assert.rejects(store.save(uid, randomUUID(), { ...turn, createdBy: 'Sistema', updatedBy: 'Sistema' }));
    const partner = createAiRestStore(target, tokenFor('partner', 'pilotissolucoesconstrutivas@gmail.com'), 'cXRaj2P6PGZZ3LrySShiidsZCtw1');
    assert.ok((await partner.read('cXRaj2P6PGZZ3LrySShiidsZCtw1', new Set(['debts']))).debts.some((debt) => debt.creditor === uid));
    const historyUrl = 'http://' + process.env.FIRESTORE_EMULATOR_HOST + '/v1/projects/demo-pilotis/databases/' + database
      + '/documents/conversasIA/' + uid + '/mensagens/' + id;
    assert.equal((await fetch(historyUrl, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tokenFor(uid) } })).status, 403);
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
});
