import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

test('somente a conta Pilotis cadastra usuários e mantém sua sessão', async ({ browser, page, request }) => {
  expect(process.env.FIREBASE_AUTH_EMULATOR_HOST).toBe('127.0.0.1:9099');
  expect(process.env.FIRESTORE_EMULATOR_HOST).toBe('127.0.0.1:8080');
  const app = initializeApp({ projectId: 'demo-pilotis' }, randomUUID());
  const auth = getAuth(app);
  const config = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url)));
  const db = getFirestore(app, config.firestore[0].database);
  const partner = 'pilotissolucoesconstrutivas@gmail.com';
  const admin = 'gabrielmaxgestor@gmail.com';
  const owner = 'cXRaj2P6PGZZ3LrySShiidsZCtw1';
  const email = randomUUID() + '@example.test';
  const password = randomUUID();
  const initial = randomUUID();
  const created = [];
  const settings = db.doc('companySettings/' + owner);
  const previous = await settings.get();
  const login = async (tab, address, secret) => {
    await tab.goto('/configuracoes?settings.aba=Usu%C3%A1rios');
    await tab.locator('#login-company-email').fill(address);
    await tab.locator('#login-password').fill(secret);
    await tab.getByRole('button', { name: 'Entrar', exact: true }).click();
  };
  const second = await browser.newPage({ baseURL: 'http://127.0.0.1:4183' });
  try {
    for (const [uid, address] of [['JW3UmeC6BPTeURYDsSxClvzXsXC3', partner], [owner, admin]]) {
      await auth.createUser({ uid, email: address, password, emailVerified: true });
      created.push(uid);
    }
    await settings.set({ ownerUid: owner, companyName: 'Empresa teste',
      gettingStarted: { current: 'team', completed: [], skipped: [], finished: true } });
    const endpoint = '/api/company-users';
    const data = { email, password: initial };
    expect((await request.post(endpoint, { data })).status()).toBe(401);
    await login(second, admin, password);
    await expect(second.getByRole('heading', { name: 'Configurações', exact: true })).toBeVisible();
    await expect(second.getByText('Usuários', { exact: true })).toHaveCount(0);
    const signIn = await request.post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',
      { data: { email: admin, password, returnSecureToken: true } });
    const headers = { Authorization: 'Bearer ' + (await signIn.json()).idToken };
    expect((await request.post(endpoint, { data, headers })).status()).toBe(403);
    await second.close();
    await login(page, partner, password);
    const users = page.getByText('Usuários', { exact: true }).filter({ visible: true });
    await users.click();
    const save = page.getByRole('button', { name: 'Cadastrar usuário' });
    const form = async (confirm) => {
      await page.getByLabel('E-mail do novo usuário').fill(email);
      await page.getByLabel('Senha inicial').fill(initial);
      await page.getByLabel('Confirmar senha').fill(confirm);
      await save.click();
    };
    await form('senha-diferente');
    await expect(page.getByText(/As senhas não coincidem/)).toBeVisible();
    await form(initial);
    await expect(page.getByText('Usuário cadastrado', { exact: true })).toBeVisible();
    const account = await auth.getUserByEmail(email);
    created.push(account.uid);
    expect(account.emailVerified).toBe(false);
    expect(account.customClaims).toEqual({ pilotisAdminEmail: email });
    await expect(page.getByLabel('Senha inicial')).toHaveValue('');
    await expect(save).toBeEnabled();
    await form(initial);
    await expect(page.getByText(/Este e-mail já possui uma conta/)).toBeVisible();
    const employee = await browser.newPage({ baseURL: 'http://127.0.0.1:4183' });
    try {
      await login(employee, email, initial);
      await employee.getByRole('button', { name: 'Enviar e-mail de verificação' }).click();
      await expect(employee.getByText('E-mail de verificação enviado')).toBeVisible();
      await auth.updateUser(account.uid, { emailVerified: true });
      await employee.getByRole('button', { name: 'Já verifiquei, entrar' }).click();
      await expect(employee.getByRole('heading', { name: 'Conta confirmada' })).toBeVisible();
      await expect(employee.getByText('Usuários', { exact: true })).toHaveCount(0);
    } finally { await employee.close(); }
  } finally {
    if (!second.isClosed()) await second.close();
    for (const uid of created) await auth.deleteUser(uid);
    if (previous.exists) await settings.set(previous.data());
    else await settings.delete();
    await deleteApp(app);
  }
});
