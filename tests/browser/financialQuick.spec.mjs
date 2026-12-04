import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) {
  test.describe('Financeiro rápido · ' + width, () => {
    test.use({ viewport: { width, height: 900 } });
    test.setTimeout(120_000);
    let writes;
    const url = (tab = 'Visão geral') => '/tests/browser/index.html?route=financial&finance=quick&financial.aba=' + encodeURIComponent(tab);
    test.beforeEach(async ({ page }) => {
      writes = [];
      await page.clock.setFixedTime(new Date('2026-11-28T12:00:00Z'));
      await page.route('**/src/services/pilotisService.ts', async (route) => {
        const response = await route.fetch();
        let body = await response.text();
        for (const name of ['recordFinancialTransaction', 'markInstallmentReceived', 'settleFinancialBatch', 'correctInstallmentReceipt']) {
          const pattern = new RegExp('(export\\s+)?async function ' + name + '\\b');
          const match = body.match(pattern);
          expect(match, name).toBeTruthy();
          body = body.replace(pattern, 'async function original' + name);
          body += '\n' + (match[1] ? 'export ' : '') + 'async function ' + name + '(...args){ await fetch("/test/financial-write",{method:"POST",body:JSON.stringify({name:' + JSON.stringify(name) + ',args})}); }\n';
        }
        await route.fulfill({ response, body, contentType: 'application/javascript' });
      });
      await page.route('**/test/financial-write', async (route) => { writes.push(route.request().postDataJSON()); await route.fulfill({ json: { ok: true } }); });
    });
    test('despesa usa padrões e histórico, confirma e lembra a última forma', async ({ page }) => {
      await page.goto(url());
      await page.getByRole('button', { name: 'Lançamento rápido', exact: true }).click();
      const modal = page.getByRole('dialog', { name: 'Lançamento rápido' });
      await modal.getByLabel('Valor (R$)').fill('250');
      await modal.getByLabel('Descrição').fill('Aluguel de betoneira');
      await expect(modal.getByLabel('Obra ou centro de custo')).toHaveValue('construction');
      await expect(modal.getByText(/Categoria sugerida: Equipamentos e EPI/)).toBeVisible();
      await expect(modal.getByLabel('Vencimento', { exact: true })).toHaveCount(0);
      expect(writes).toHaveLength(0);
      await modal.getByRole('button', { name: /^Confirmar lançamento/ }).click();
      await expect.poll(() => writes.length).toBe(1);
      await expect(modal).toHaveCount(0);
      expect(writes[0].args[2]).toMatchObject({ amount: 250, date: '2026-11-28', paymentMethod: 'Pix', projectId: 'construction', category: 'Equipamentos e EPI' });
      await page.keyboard.press('Alt+l');
      await modal.getByRole('button', { name: 'Mais detalhes' }).click();
      await modal.getByLabel('Forma de pagamento', { exact: true }).fill('Dinheiro');
      await modal.getByLabel('Valor (R$)').fill('30');
      await modal.getByLabel('Descrição').fill('Outra despesa');
      await modal.getByRole('button', { name: /^Confirmar lançamento/ }).click();
      await expect.poll(() => writes.length).toBe(2);
      await expect(modal).toHaveCount(0);
      await page.reload();
      await page.getByRole('button', { name: 'Lançamento rápido', exact: true }).click();
      await expect(modal.getByText(/Forma: Dinheiro/)).toBeVisible();
      expect(writes).toHaveLength(2);
    });
    test('recebida hoje grava apenas após o toque explícito e permite editar', async ({ page }) => {
      await page.goto(url('A receber'));
      const button = page.getByRole('button', { name: /^Recebida hoje · Parcela 1 ·/ }).filter({ visible: true });
      await expect(button).toBeVisible();
      expect(writes).toHaveLength(0);
      await button.click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0]).toMatchObject({ name: 'markInstallmentReceived' });
      expect(writes[0].args.slice(3)).toEqual(['2026-11-28', 'Pix']);
      await page.getByRole('button', { name: 'Editar recebimento', exact: true }).filter({ visible: true }).click();
      const modal = page.getByRole('dialog', { name: /Confirmar recebimento/ });
      await modal.getByLabel('Data do recebimento').fill('2026-11-26');
      await modal.getByLabel('Forma do recebimento').fill('Dinheiro');
      await modal.getByRole('button', { name: 'Confirmar recebimento', exact: true }).click();
      await expect.poll(() => writes.length).toBe(2);
      expect(writes[1].name).toBe('correctInstallmentReceipt');
    });
    for (const tab of ['A receber', 'A pagar']) test('baixa cinco itens de ' + tab + ' em uma confirmação', async ({ page }) => {
      await page.goto(url(tab));
      const bar = page.getByRole('region', { name: 'Baixa em lote' });
      await bar.getByRole('checkbox').check();
      await expect(bar.getByRole('listitem')).toHaveCount(5);
      expect(writes).toHaveLength(0);
      await bar.getByLabel('Data da baixa em lote').fill('2026-11-27');
      await bar.getByRole('button', { name: 'Confirmar baixa de 5', exact: true }).click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0].name).toBe('settleFinancialBatch');
      expect(writes[0].args[2]).toHaveLength(5);
      expect(writes[0].args.slice(3)).toEqual(['2026-11-27', 'Pix']);
    });
    test('empréstimo sugere credor mas continua exigindo sua confirmação', async ({ page }) => {
      await page.goto(url());
      await expect(page.getByRole('button', { name: 'Lançamento rápido', exact: true })).toBeVisible();
      await page.keyboard.press('Alt+l');
      const modal = page.getByRole('dialog', { name: 'Lançamento rápido' });
      await modal.getByLabel('Tipo', { exact: true }).selectOption('loan');
      await expect(modal.getByLabel('Credor')).toHaveValue('Banco anterior');
      await modal.getByLabel('Valor (R$)').fill('1000');
      await modal.getByLabel('Descrição').fill('Crédito para obra');
      await modal.getByLabel('Credor').fill('');
      await modal.getByRole('button', { name: /^Confirmar lançamento/ }).click();
      expect(writes).toHaveLength(0);
      await modal.getByLabel('Credor').fill('Banco confirmado');
      await modal.getByRole('button', { name: /^Confirmar lançamento/ }).click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0].args[4]).toMatchObject({ creditor: 'Banco confirmado' });
      expect(writes[0].args[2]).toMatchObject({ entryKind: 'loan', status: 'Não é receita' });
    });
  });
}
