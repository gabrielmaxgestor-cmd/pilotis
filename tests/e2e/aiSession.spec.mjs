import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

test('IA usa a sessão real e mantém a conversa após recarregar', async ({ page }) => {
  expect(process.env.FIREBASE_AUTH_EMULATOR_HOST).toBe('127.0.0.1:9099');
  expect(process.env.FIRESTORE_EMULATOR_HOST).toBe('127.0.0.1:8080');
  const app = initializeApp({ projectId: 'demo-pilotis' }, randomUUID());
  const auth = getAuth(app);
  const uid = 'ai-session-' + randomUUID();
  const password = randomUUID();
  const email = 'gabrielmaxgestor@gmail.com';
  const database = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url))).firestore[0].database;
  const db = getFirestore(app, database);
  let created = false;
  try {
    await auth.createUser({ uid, email, password, emailVerified: true });
    created = true;
    await page.goto('/');
    await page.getByLabel('Usuário da empresa').fill(email);
    await page.locator('#login-password').fill(password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Primeiros passos', exact: true })).toBeVisible({ timeout: 90_000 });
    await page.getByRole('button', { name: 'Continuar depois no Dashboard', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto('/ia-operacional');
    const input = page.getByRole('textbox', { name: 'Pergunta para a IA Operacional' });
    await input.fill('Qual o saldo da dívida?');
    const response = page.waitForResponse((row) => row.url().endsWith('/api/ai/chat') && row.request().method() === 'POST');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    expect((await response).status()).toBe(200);
    await expect(page.getByText(/Não há dados/).first()).toBeVisible();
    await db.collection('employees').doc(uid).set({ ownerUid: uid, name: 'Ana', role: 'Engenheira', employmentType: 'CLT',
      baseSalary: 3000, startDate: '2026-01-01', paymentMethod: 'Pix', currentProjectId: '', currentProjectName: '',
      asoExpiry: '', nr18Expiry: '', nr35Expiry: '', epiStatus: 'Em dia', onboardingStatus: 'Concluída',
      vacationPeriod: '', vacationScheduled: '', occurrencesNote: '', createdBy: 'Responsável administrativo', updatedBy: 'Responsável administrativo' });
    await input.fill('Quantas pessoas há na equipe? Mostre em tabela.');
    const teamResponse = page.waitForResponse((row) => row.url().endsWith('/api/ai/chat') && row.request().method() === 'POST');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    expect((await teamResponse).status()).toBe(200);
    await expect(page.getByText('Há 1 pessoa cadastrada na equipe.', { exact: true })).toBeVisible();
    const table = page.getByRole('table', { name: 'Dados da consulta' });
    await expect(table.getByRole('rowheader', { name: 'Pessoas cadastradas na equipe' })).toBeVisible();
    await expect(table.getByRole('cell', { name: '1', exact: true })).toBeVisible();
    const messages = await db.collection('conversasIA').doc(uid).collection('mensagens').get();
    expect(messages.size).toBe(2);
    const first = messages.docs.find((row) => row.data().question === 'Qual o saldo da dívida?');
    expect(first.data()).toMatchObject({ ownerUid: uid, createdBy: 'Responsável administrativo' });
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Conversas recentes' })).toContainText('Quantas pessoas há na equipe?');
    await page.getByRole('combobox', { name: 'Conversas recentes' }).selectOption(first.data().conversationId);
    await expect(page.getByText(/Não há dados/).first()).toBeVisible();
    await expect(page.getByText('Há 1 pessoa cadastrada na equipe.', { exact: true })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Dados da consulta' })).toBeVisible();
  } finally {
    if (created) await auth.deleteUser(uid);
    await db.terminate();
    await deleteApp(app);
  }
});
