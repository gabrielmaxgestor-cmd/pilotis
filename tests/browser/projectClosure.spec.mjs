import { expect, test } from '@playwright/test';
for (const width of [1440, 390]) test.describe('Encerramento com pendências · ' + width, () => {
  test.use({ viewport: { width, height: 900 } });
  test.setTimeout(120_000);
  let writes;
  test.beforeEach(async ({ page }) => {
    writes = [];
    await page.clock.setFixedTime(new Date('2026-11-28T12:00:00Z'));
    await page.route('**/src/services/pilotisService.ts', async (route) => {
      const response = await route.fetch(); let body = await response.text();
      const pattern = /(export\s+)?async function closeProject\b/;
      const match = body.match(pattern); expect(match).toBeTruthy();
      body = body.replace(pattern, 'async function originalCloseProject');
      body += '\n' + (match[1] ? 'export ' : '') + 'async function closeProject(...args){ await fetch("/test/closure-write",{method:"POST",body:JSON.stringify(args)}); }\n';
      await route.fulfill({ response, body, contentType: 'application/javascript' });
    });
    await page.route('**/test/closure-write', async (route) => { writes.push(route.request().postDataJSON()); await route.fulfill({ json: {} }); });
  });
  test('ART sem arquivo permite encerrar apenas após motivo e confirmação', async ({ page }) => {
    await page.goto('/tests/browser/index.html?route=planning&closure=open');
    await page.getByRole('button', { name: 'Encerrar com pendências', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Encerrar obra', exact: true });
    await expect(modal.getByText(/ART\/RRT/)).toBeVisible();
    await modal.getByRole('button', { name: 'Confirmar encerramento com pendências', exact: true }).click();
    expect(writes).toHaveLength(0);
    await modal.getByLabel('Motivo do encerramento com pendências').fill('Aguardando emissão pelo responsável técnico');
    expect(writes).toHaveLength(0);
    await modal.getByRole('button', { name: 'Confirmar encerramento com pendências', exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0][5]).toBe('Aguardando emissão pelo responsável técnico');
  });
  test('etapa em andamento continua bloqueando o encerramento', async ({ page }) => {
    await page.goto('/tests/browser/index.html?route=planning&closure=blocked');
    await expect(page.getByRole('button', { name: 'Encerrar com pendências', exact: true })).toBeDisabled();
    await expect(page.getByText('Impede encerramento', { exact: true })).toBeVisible();
    expect(writes).toHaveLength(0);
  });
  test('ART fica no Dashboard, em Conformidade e no histórico até ser resolvida', async ({ page }) => {
    await page.goto('/tests/browser/index.html?route=planning&closure=closed');
    await expect(page.getByRole('region', { name: 'Pendências do encerramento' })).toContainText('ART/RRT');
    await expect(page.getByText(/Garantia ·/)).toBeVisible();
    await page.goto('/tests/browser/index.html?route=dashboard&closure=closed');
    await page.getByRole('button', { name: /Encerramento com pendência.*ART\/RRT/ }).click();
    await expect(page.getByRole('region', { name: 'Pendências de obras encerradas' })).toContainText('ART/RRT');
    await expect(page.getByRole('tab', { name: 'Documentos por obra', exact: true })).toHaveAttribute('aria-selected', 'true');
    for (const route of ['planning', 'compliance', 'dashboard']) {
      await page.goto('/tests/browser/index.html?route=' + route + '&closure=resolved');
      await expect(page.getByRole('region', { name: /Pendências (do encerramento|de obras encerradas)/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Encerramento com pendência.*ART\/RRT/ })).toHaveCount(0);
    }
    expect(writes).toHaveLength(0);
  });
});
