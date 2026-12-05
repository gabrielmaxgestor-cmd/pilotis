import { expect, test } from '@playwright/test';
for (const width of [1440, 390]) test.describe('Recebimento único · ' + width, () => {
  test.use({ viewport: { width, height: 900 } });
  test.setTimeout(120_000);
  let writes;
  const button = (page, name) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
  const compliance = async (page) => {
    if (width < 768) await button(page, 'Abrir navegação').click();
    await page.getByRole('button', { name: /^Conformidade(?:\s|$)/ }).filter({ visible: true }).first().click();
    await page.getByRole('tab', { name: 'Notas fiscais', exact: true }).click();
  };
  const financial = async (page) => {
    if (width === 390) await page.getByRole('button', { name: 'Abrir navegação', exact: true }).click();
    await button(page, 'Financeiro').click();
    await page.getByRole('tab', { name: 'A receber', exact: true }).click();
  };
  test.beforeEach(async ({ page }) => {
    writes = [];
    await page.clock.setFixedTime(new Date('2026-11-28T12:00:00Z'));
    await page.route((url) => url.pathname === '/src/lib/firebase.ts', (route) => route.fulfill({ contentType: 'application/javascript',
      body: "export const auth={currentUser:{getIdToken:async()=> 'browser-test'}}; export const db={}; export const OperationType={}; export function handleFirestoreError(error){throw error;}" }));
    await page.route('**/src/services/pilotisService.ts', async (route) => {
      const response = await route.fetch(); let body = await response.text();
      const pattern = /(export\s+)?async function correctReceipt\b/;
      const match = body.match(pattern); expect(match).toBeTruthy();
      body = body.replace(pattern, 'async function originalCorrectReceipt');
      body += '\n' + (match[1] ? 'export ' : '') + 'async function correctReceipt(...args){ await fetch("/test/receipt-write",{method:"POST",body:JSON.stringify(args)}); }\n';
      await route.fulfill({ response, body, contentType: 'application/javascript' });
    });
    await page.route('**/test/receipt-write', async (route) => {
      const args = route.request().postDataJSON(); writes.push(args);
      await page.evaluate((patch) => window.dispatchEvent(new CustomEvent('test-receipt-mutation', { detail: patch })), args[3]);
      await route.fulfill({ json: {} });
    });
    await page.route('**/api/compliance-attachments/invoice/**', async (route) => {
      const fields = route.request().postDataJSON(); writes.push(fields);
      await page.evaluate((invoiceDetails) => window.dispatchEvent(new CustomEvent('test-receipt-mutation', { detail: { invoiceStatus: 'Emitida', invoiceDetails } })),
        { number: fields.number, issuedDate: fields.issuedDate, url: fields.url });
      await route.fulfill({ json: fields });
    });
    await page.goto('/tests/browser/index.html?route=compliance&compliance.aba=Notas+fiscais&receiptSync=1');
  });
  test('nota emitida em Conformidade aparece na parcela e sua edição volta aos módulos', async ({ page }) => {
    await button(page, 'Registrar nota fiscal').click();
    let modal = page.getByRole('dialog', { name: 'Nota fiscal do recebimento' });
    await modal.getByLabel('Número da nota').fill('00023');
    await modal.getByLabel('Data de emissão').fill('2026-11-28');
    expect(writes).toHaveLength(0);
    await modal.getByRole('button', { name: 'Salvar nota fiscal', exact: true }).click();
    await expect(modal).toHaveCount(0);
    await financial(page);
    await button(page, 'Ver nota fiscal').click();
    modal = page.getByRole('dialog', { name: 'Nota fiscal do recebimento' });
    await expect(modal.getByLabel('Número da nota')).toHaveValue('00023');
    await modal.getByLabel('Número da nota').fill('00024');
    await modal.getByLabel('Data de emissão').fill('2026-11-27');
    await modal.getByRole('button', { name: 'Salvar nota fiscal', exact: true }).click();
    await expect(modal).toHaveCount(0);
    await compliance(page);
    await button(page, 'Ver nota fiscal').click();
    await expect(modal.getByLabel('Número da nota')).toHaveValue('00024');
    await expect(modal.getByLabel('Data de emissão')).toHaveValue('2026-11-27');
    expect(writes).toHaveLength(2);
  });
  test('corrigir valor e data por Conformidade ou parcela mantém as telas iguais', async ({ page }) => {
    await button(page, 'Corrigir recebimento').click();
    let modal = page.getByRole('dialog', { name: 'Corrigir recebimento' });
    await modal.getByLabel('Valor recebido (R$)').fill('175.50');
    await modal.getByLabel('Data do recebimento').fill('2026-11-27');
    expect(writes).toHaveLength(0);
    await modal.getByRole('button', { name: 'Confirmar correção', exact: true }).click();
    await expect(modal).toHaveCount(0);
    await financial(page);
    await button(page, 'Editar recebimento').click();
    modal = page.getByRole('dialog', { name: /Confirmar recebimento/ });
    await expect(modal.getByLabel('Valor recebido (R$)')).toHaveValue('175.5');
    await expect(modal.getByLabel('Data do recebimento')).toHaveValue('2026-11-27');
    await modal.getByLabel('Valor recebido (R$)').fill('190');
    await modal.getByLabel('Data do recebimento').fill('2026-11-26');
    await modal.getByRole('button', { name: 'Confirmar recebimento', exact: true }).click();
    await expect(modal).toHaveCount(0);
    await compliance(page);
    await button(page, 'Corrigir recebimento').click();
    modal = page.getByRole('dialog', { name: 'Corrigir recebimento' });
    await expect(modal.getByLabel('Valor recebido (R$)')).toHaveValue('190');
    await expect(modal.getByLabel('Data do recebimento')).toHaveValue('2026-11-26');
    expect(writes).toHaveLength(2);
  });
});
