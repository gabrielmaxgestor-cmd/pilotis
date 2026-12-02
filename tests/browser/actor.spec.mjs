import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) {
  test.describe('Autoria global · ' + width + ' px', () => {
    test.setTimeout(120_000);
    test.use({ viewport: { width, height: 900 } });

    test('confirma no login, mantém o formulário ao trocar e lembra a escolha nos módulos', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-11-28T12:00:00Z'));
      await page.route((url) => url.pathname === '/src/lib/firebase.ts', (route) => route.fulfill({
        contentType: 'application/javascript',
        body: "export const auth = { currentUser: { getIdToken: async () => 'browser-test' } }; export const db = {}; export const OperationType = {}; export function handleFirestoreError(error) { throw error; }",
      }));
      let submitted;
      await page.route('**/api/compliance-attachments/invoice/parcelas/agenda-parcel', (route) => {
        submitted = route.request().postDataJSON();
        return route.fulfill({ status: 200, json: submitted });
      });
      await page.goto('/tests/browser/index.html?route=clients&actorLogin=first');
      const prompt = page.getByRole('dialog', { name: 'Quem está usando', exact: true });
      await prompt.getByLabel('Perfil de uso').selectOption('Responsável administrativo');
      await prompt.getByRole('button', { name: 'Confirmar perfil' }).click();
      await page.getByRole('button', { name: 'Novo cliente', exact: true }).first().click();
      const client = page.getByRole('dialog', { name: 'Novo cliente', exact: true });
      await expect(client.getByText('Registrando como: Responsável administrativo')).toBeVisible();
      await expect(client.getByLabel('Registrado por')).toHaveCount(0);
      await client.getByLabel('Nome do cliente').fill('Rascunho preservado');
      await client.getByRole('button', { name: 'Trocar', exact: true }).click();
      await prompt.getByLabel('Perfil de uso').selectOption('Sócio');
      await prompt.getByRole('button', { name: 'Confirmar perfil' }).click();
      await expect(client.getByLabel('Nome do cliente')).toHaveValue('Rascunho preservado');
      await expect(client.getByText('Registrando como: Sócio')).toBeVisible();
      await client.getByRole('button', { name: 'Cancelar', exact: true }).click();
      await page.getByRole('button', { name: 'Novo cliente', exact: true }).first().click();
      await expect(client.getByText('Registrando como: Sócio')).toBeVisible();
      await client.getByRole('button', { name: 'Cancelar', exact: true }).click();
      await page.reload();
      await expect(prompt).toHaveCount(0);
      await page.getByLabel('Quem está usando').first().selectOption('Responsável administrativo');
      await page.goto('/tests/browser/index.html?invoices=pending&actorLogin=first');
      await expect(prompt).toHaveCount(0);
      await page.getByRole('button', { name: /Parcela recebida sem nota há/ }).click();
      await page.getByRole('dialog', { name: 'Parcela · 01/04' }).getByRole('button', { name: 'Registrar nota fiscal' }).click();
      const invoice = page.getByRole('dialog', { name: 'Nota fiscal do recebimento' });
      await expect(invoice.getByText('Registrando como: Responsável administrativo')).toBeVisible();
      await invoice.getByLabel('Número da nota').fill('123');
      await invoice.getByRole('button', { name: 'Salvar nota fiscal' }).click();
      await expect(invoice).toHaveCount(0);
      expect(submitted.actor).toBe('Responsável administrativo');
      await page.goto('/tests/browser/index.html?route=clients&actorLogin=second');
      await expect(prompt.getByLabel('Perfil de uso')).toHaveValue('Responsável administrativo');
      await prompt.getByRole('button', { name: 'Confirmar perfil' }).click();
    });
  });
}
