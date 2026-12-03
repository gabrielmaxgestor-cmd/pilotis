import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = 'demo-pilotis';
const database = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url))).firestore[0].database;
const email = 'gabrielmaxgestor@gmail.com';
const criterion = 'Conferir a proteção do local';
const stageNames = ['Preparação e proteção do local', 'Serviço principal da obra satélite', 'Vistoria e limpeza final', 'Entrega do serviço'];

test('do login ao encerramento da obra e garantia', async ({ page, context }, info) => {
  expect(process.env.FIREBASE_AUTH_EMULATOR_HOST).toBe('127.0.0.1:9099');
  expect(process.env.FIRESTORE_EMULATOR_HOST).toBe('127.0.0.1:8080');
  const admin = initializeApp({ projectId }, randomUUID());
  const auth = getAuth(admin);
  const db = getFirestore(admin, database);
  const uid = 'e2e-' + randomUUID();
  const password = randomUUID();
  const client = 'Cliente ' + info.project.name;
  const title = 'Obra ' + info.project.name;
  const dialog = page.getByRole('dialog');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const rows = async (name) => (await db.collection(name).where('ownerUid', '==', uid).get()).docs
    .map((doc) => ({ ...doc.data(), id: doc.id }));
  let project;
  let stage;
  let createdUser = false;
  try {
    await test.step('Entrar com a conta única no Auth e manter a sessão', async () => {
      await auth.createUser({ uid, email, password, emailVerified: true });
      createdUser = true;
      await db.collection('pops').doc(uid).set({ ownerUid: uid, title: 'Proteção do local', serviceType: 'Preparação',
        linkedStagePhase: 'Mobilização', version: 'v1.0', publicationNumber: 1, steps: ['Proteger a área'],
        acceptanceCriteria: [criterion], attachments: [], createdBy: 'Sócio', updatedBy: 'Sócio' });
      await page.goto('/');
      await page.getByLabel('Usuário da empresa').fill(email);
      await page.locator('#login-password').fill(password);
      await button('Entrar').click();
      await page.getByRole('dialog', { name: 'Quem está usando' }).getByLabel('Perfil de uso').selectOption('Responsável administrativo');
      await page.getByRole('dialog', { name: 'Quem está usando' }).getByRole('button', { name: 'Confirmar perfil' }).click();
      await expect(page.getByLabel('Usuário da empresa')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Primeiros passos', exact: true })).toBeVisible({ timeout: 90_000 });
      await button('Continuar depois no Dashboard').click();
      await expect(page.getByRole('region', { name: 'Assistente de primeiros passos' })).toHaveCount(0);
      await expect(page).toHaveURL(/\/dashboard/);
      await page.goto('/clientes?clients.aba=Clientes');
      await expect(button('Novo cliente').first()).toBeVisible();
    });

    await test.step('Criar cliente, orçar e confirmar a contratação', async () => {
      await button('Novo cliente').first().click();
      await dialog.getByLabel('Nome do cliente').fill(client);
      await dialog.getByLabel('Origem do contato').selectOption('Google');
      await dialog.getByRole('button', { name: 'Salvar cliente' }).click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(async () => (await rows('clients')).map((row) => row.name)).toEqual([client]);
      expect((await rows('clients'))[0]).toMatchObject({
        createdBy: 'Responsável administrativo', updatedBy: 'Responsável administrativo',
      });
      await button('Novo orçamento').first().click();
      await dialog.locator('#quote-client').selectOption({ label: client });
      await dialog.getByLabel('Nome da obra / orçamento').fill(title);
      await dialog.getByLabel('Localidade').fill('Valença');
      await dialog.getByLabel('Tipo de obra').selectOption('Obra satélite');
      await dialog.getByLabel('Área (m²)').fill('40');
      await dialog.getByLabel('Prazo (meses)').fill('1');
      await dialog.getByLabel('Validade (dias)').fill('30');
      await dialog.getByLabel('Status no funil').selectOption('Em negociação');
      await dialog.getByLabel('Probabilidade de fechamento').fill('80');
      await dialog.getByLabel('Mão de obra (R$)').fill('900');
      await dialog.getByLabel('Margem de precificação').fill('10');
      await dialog.getByLabel('Entrada (%)').fill('0');
      await dialog.getByLabel('Número de parcelas').fill('1');
      await dialog.getByRole('button', { name: 'Salvar orçamento' }).click();
      await expect(dialog).toHaveCount(0);
      await page.goto('/clientes?clients.aba=Orçamentos');
      await button('Confirmar orçamento').first().click();
      await dialog.getByLabel('Data de início').fill(new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(new Date()));
      await dialog.getByRole('button', { name: 'Confirmar', exact: true }).click();
      await expect(dialog.getByText('Contrato assinado', { exact: true }).first()).toBeVisible();
      await expect.poll(async () => (await rows('projects')).length).toBe(1);
      [project] = await rows('projects');
      const [quote] = await rows('quotes');
      expect(quote).toMatchObject({ createdBy: 'Responsável administrativo', updatedBy: 'Responsável administrativo' });
      expect(quote.projectId).toBe(project.id);
      expect(project).toMatchObject({ quoteId: quote.id, clientName: client, status: 'Contratada' });
      const installments = await rows('parcelas');
      expect(installments.filter((item) => item.amount > 0)).toMatchObject([{ projectId: project.id, amount: 1000 }]);
      const docs = await rows('complianceItems');
      expect(docs.filter((row) => row.projectId === project.id).map((row) => row.title).sort())
        .toEqual(['ART/RRT', 'Contrato assinado', 'Matrícula CNO'].sort());
    });

    await test.step('Receber a parcela no Financeiro', async () => {
      await page.goto('/financeiro?financial.aba=A+receber');
      await button('Receber').first().click();
      await dialog.getByLabel('Forma do recebimento').fill('Pix');
      await dialog.getByRole('button', { name: 'Confirmar recebimento' }).click();
      await expect(dialog).toHaveCount(0);
      const [installment] = (await rows('parcelas')).filter((row) => row.amount > 0);
      expect(installment.status).toBe('Recebida');
      const receipt = (await rows('transactions')).find((row) => row.id === installment.transactionId);
      expect(receipt).toMatchObject({ amount: 1000, projectId: project.id, status: 'Recebido', isForecast: false });
      await button('Registrar nota fiscal').first().click();
      await dialog.getByLabel('Número da nota').fill('101');
      await dialog.getByRole('button', { name: 'Salvar nota fiscal' }).click();
      await expect(dialog).toHaveCount(0);
      for (const item of (await rows('complianceItems')).filter((row) => row.projectId === project.id)) {
        await page.goto('/conformidade?registro=' + item.id);
        await dialog.getByRole('button', { name: 'Editar registro' }).click();
        await dialog.getByLabel('Referência do arquivo ou protocolo').fill('Protocolo E2E ' + item.title);
        await dialog.getByLabel('Situação').selectOption('Anexado');
        await dialog.getByRole('button', { name: 'Salvar registro' }).click();
        await expect(dialog).toHaveCount(0);
      }
    });

    await test.step('Aplicar o modelo com POP e justificar o atraso da etapa', async () => {
      await page.goto('/obras?planning.obra=' + project.id);
      await page.getByRole('group', { name: 'Modelo de cronograma' }).getByText('Obra satélite', { exact: true }).click();
      await button('Aplicar modelo e iniciar cronograma').click();
      await page.getByRole('tab', { name: 'EAP', exact: true }).click();
      const first = page.getByRole('button', { name: new RegExp(stageNames[0]) });
      await expect(first).toContainText('POP · Proteção do local');
      await first.click();
      await dialog.getByLabel('Duração (semanas)').fill('2');
      await dialog.getByRole('button', { name: 'Chuva', exact: true }).click();
      await dialog.getByLabel('Complemento da justificativa (opcional)').fill('Chuva impediu a mobilização por uma semana.');
      await dialog.getByRole('button', { name: 'Salvar etapa' }).click();
      await expect(dialog).toHaveCount(0);
      stage = (await rows('stages')).find((row) => row.name === stageNames[0]);
      expect(stage).toMatchObject({ projectId: project.id, popId: uid, baselineDurationWeeks: 1, durationWeeks: 2,
        delayJustification: 'Chuva impediu a mobilização por uma semana.' });
    });

    await test.step('Concluir os pacotes do cronograma com o checklist de qualidade', async () => {
      for (const name of stageNames) {
        await page.getByRole('button', { name: new RegExp(name) }).click();
        const checklist = dialog.getByRole('group', { name: /Checklist (de qualidade do POP|padrão da etapa)/ });
        await expect(checklist).toBeVisible();
        for (const item of await checklist.getByRole('checkbox').all()) await item.check();
        await dialog.locator('#stage-status').selectOption('Concluída');
        await dialog.getByRole('button', { name: 'Salvar etapa' }).click();
        await expect(dialog).toHaveCount(0);
      }
      const stages = await rows('stages');
      expect(stages.map((item) => item.status)).toEqual(stageNames.map(() => 'Concluída'));
      expect(stages.find((item) => item.id === stage.id).checklistCompleted).toEqual([criterion]);
    });

    await test.step('Gravar diário sem rede e sincronizar exatamente uma vez', async () => {
      await page.getByRole('tab', { name: 'Diário de obra' }).click();
      await expect(page.getByLabel('Atividades do dia')).toBeVisible();
      await context.setOffline(true);
      await page.getByLabel('Equipe presente', { exact: true }).fill('3');
      await page.getByLabel('Clima').selectOption({ index: 1 });
      await page.getByLabel('Atividades do dia').fill('Vistoria registrada sem conexão');
      await button('Salvar registro do dia').click();
      await expect(page.getByText('Registro salvo no aparelho.', { exact: true })).toBeVisible();
      expect(await rows('dailyLogs')).toHaveLength(0);
      await context.setOffline(false);
      await expect.poll(async () => (await rows('dailyLogs')).map((row) => [row.projectId, row.activities]))
        .toEqual([[project.id, 'Vistoria registrada sem conexão']]);
      await page.reload();
      await expect(page.getByText('Vistoria registrada sem conexão', { exact: true })).toBeVisible();
    });

    await test.step('Encerrar a obra e conferir a garantia', async () => {
      await page.getByRole('tab', { name: 'Encerramento' }).click();
      await button('Encerrar obra').click();
      await dialog.getByRole('button', { name: 'Confirmar encerramento' }).click();
      await expect(dialog).toHaveCount(0);
      const [closed] = await rows('projects');
      expect(closed.status).toBe('Concluída');
      expect(closed.warrantyStartDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(await rows('projectClosures')).toMatchObject([{ projectId: project.id }]);
      await page.getByRole('tab', { name: 'Encerramento' }).click();
      await expect(page.getByRole('heading', { name: 'Obra encerrada' })).toBeVisible();
      await expect(page.getByText(/^Garantia ·/)).toBeVisible();
    });
  } finally {
    if (createdUser) await auth.deleteUser(uid);
    await deleteApp(admin);
  }
});
