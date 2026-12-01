import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) {
  test.describe('Orçamentos · ' + width + ' px', () => {
    test.use({ viewport: { width, height: 900 }, screenshot: 'only-on-failure' });
    test.setTimeout(120_000);
    let writes;
    test.beforeEach(async ({ page }) => {
      writes = [];
      await page.clock.setFixedTime(new Date('2026-11-28T12:00:00Z'));
      await page.route('**/src/services/pilotisService.ts', async (route) => {
        const response = await route.fetch();
        let body = await response.text();
        const mocks = [
          ['createRecord', "const [collection,uid,actor,payload]=args; await fetch('/test/quote-write',{method:'POST',body:JSON.stringify({collection,uid,actor,payload})}); return 'saved-quote';"],
          ['updateRecord', "const [collection,id,uid,actor,payload]=args; await fetch('/test/quote-write',{method:'POST',body:JSON.stringify({collection,id,uid,actor,payload})});"],
          ['confirmQuoteAndGenerateProject', "await fetch('/test/quote-write',{method:'POST',body:JSON.stringify({confirm:args[0]})}); return {projectId:'project',parcelasCount:3,checklistCount:3};"],
        ];
        for (const [name, code] of mocks) {
          const pattern = new RegExp('(export\\s+)?async function ' + name + '\\b');
          const match = body.match(pattern);
          expect(match, name).toBeTruthy();
          body = body.replace(pattern, 'async function original' + name);
          body += '\n' + (match[1] ? 'export ' : '') + 'async function ' + name + '(...args){' + code + '}\n';
        }
        await route.fulfill({ response, body, contentType: 'application/javascript' });
      });
      await page.route('**/test/quote-write', async (route) => {
        writes.push(route.request().postDataJSON());
        await route.fulfill({ json: { ok: true } });
      });
    });

    test('confirma em dois toques com resumo e início sugerido', async ({ page }) => {
      await page.goto('/tests/browser/index.html?route=clients&clients.aba=Orçamentos&quoteWorkflow=1&quotes=complete');
      await page.getByRole('button', { name: 'Confirmar orçamento', exact: true }).first().click();
      const modal = page.getByRole('dialog', { name: /Confirmar orçamento/ });
      await expect(modal.getByRole('combobox')).toHaveCount(0);
      await expect(modal.getByLabel('Data de início')).toHaveValue('2026-12-28');
      await expect(modal.getByText('Cliente do orçamento', { exact: true })).toBeVisible();
      await modal.getByRole('button', { name: 'Confirmar', exact: true }).click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0].confirm).toMatchObject({ quoteId: 'quote-complete', totalValue: 1000,
        downPaymentPct: 20, installmentsCount: 2, startDate: '2026-12-28' });
    });

    test('usa a promessa e permite ajustar condições', async ({ page }) => {
      await page.goto('/tests/browser/index.html?route=clients&clients.aba=Orçamentos&quoteWorkflow=1&quotes=promised');
      await page.getByRole('button', { name: 'Confirmar orçamento', exact: true }).first().click();
      const modal = page.getByRole('dialog', { name: /Confirmar orçamento/ });
      await expect(modal.getByLabel('Data de início')).toHaveValue('2027-01-15');
      await modal.getByRole('button', { name: 'Ajustar condições' }).click();
      await modal.getByLabel('Valor fechado').fill('1200');
      await modal.getByLabel('Entrada (%)').fill('0');
      await modal.getByRole('button', { name: 'Confirmar', exact: true }).click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0].confirm).toMatchObject({ totalValue: 1200, expectedTotalValue: 1000, downPaymentPct: 0 });
    });

    test('salva rascunhos mínimos e lista pendências ao enviar', async ({ page }) => {
      await page.goto('/tests/browser/index.html?route=clients&quoteWorkflow=1');
      await page.getByRole('button', { name: 'Novo orçamento', exact: true }).first().click();
      const modal = page.getByRole('dialog', { name: 'Novo orçamento', exact: true });
      await modal.locator('#quote-client').selectOption('quote-client');
      await modal.getByLabel('Nome da obra / orçamento').fill('Rascunho');
      await modal.getByRole('button', { name: 'Salvar rascunho' }).click();
      await expect(modal).toHaveCount(0);
      expect(writes[0].payload).toMatchObject({ clientId: 'quote-client', title: 'Rascunho',
        status: 'Rascunho', totalValue: 0, downPaymentPct: null, installmentsCount: null });
      await page.getByRole('button', { name: 'Novo orçamento', exact: true }).first().click();
      await modal.getByLabel('Nome da obra / orçamento').fill('Somente título');
      await modal.getByRole('button', { name: 'Salvar rascunho' }).click();
      await expect(modal).toHaveCount(0);
      expect(writes[1].payload.clientId).toBe('');
      await page.getByRole('button', { name: 'Novo orçamento', exact: true }).first().click();
      await modal.getByLabel('Status no funil').selectOption('Enviado');
      await modal.getByRole('button', { name: 'Salvar orçamento', exact: true }).click();
      await expect(modal.getByRole('listitem').filter({ hasText: 'Custos' })).toBeVisible();
      expect(writes).toHaveLength(2);
    });

    test('gera descrição automática da versão sem nota do usuário', async ({ page }) => {
      await page.goto('/tests/browser/index.html?route=clients&clients.aba=Orçamentos&quoteWorkflow=1&quotes=complete');
      await page.getByRole('button', { name: 'Editar / Versão', exact: true }).first().click();
      const modal = page.getByRole('dialog');
      await modal.getByLabel('Mão de obra (R$)').fill('1080');
      await modal.getByLabel(/Gerar nova versão/).check();
      await modal.getByRole('button', { name: /Salvar versão/ }).click();
      await expect(modal).toHaveCount(0);
      expect(writes[0].payload.versionHistory.at(-1)).toMatch(/Mão de obra de “.*900,00” para “.*1\.080,00”/);
      expect(writes[0].payload.versionHistory.at(-1)).toMatch(/Valor total de/);
    });
  });
}
