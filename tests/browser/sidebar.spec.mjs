import { expect, test } from '@playwright/test';

test('navegação permite recolher grupos e alternar o menu pela seta', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 650 });
  await page.route((url) => url.pathname === '/src/lib/firebase.ts', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: 'export const auth = {}; export const db = {}; export const OperationType = {}; export function handleFirestoreError(error) { throw error; }',
  }));
  await page.goto('/tests/browser/index.html');
  const sidebar = page.getByRole('complementary', { name: 'Navegação principal' });
  const modules = sidebar.getByRole('navigation');
  await expect(modules).toBeVisible();
  expect(await modules.evaluate((element) => ({
    fits: element.scrollWidth <= element.clientWidth,
    scrollbar: getComputedStyle(element).scrollbarWidth,
  }))).toEqual({ fits: true, scrollbar: 'none' });
  for (const [group, item] of [['Visão geral', 'Hoje'], ['Gestão', 'Financeiro'], ['Operacional', 'POPs']]) {
    const toggle = sidebar.getByRole('button', { name: group, exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(modules.getByRole('button', { name: item, exact: true })).toBeHidden();
    await toggle.click();
    await expect(modules.getByRole('button', { name: item, exact: true })).toBeVisible();
  }
  await sidebar.getByRole('button', { name: 'Fechar navegação' }).click();
  await expect(sidebar).toHaveCSS('width', '68px');
  await expect(sidebar.getByRole('button', { name: 'Financeiro', exact: true })).toBeVisible();
  await page.reload();
  await expect(sidebar).toHaveCSS('width', '68px');
  await sidebar.getByRole('button', { name: 'Abrir navegação' }).click();
  await expect(sidebar).toHaveCSS('width', '248px');
  await expect(sidebar.getByRole('button', { name: 'Recolher menu' })).toHaveCount(0);
  await expect(sidebar.getByRole('button', { name: 'Configurações', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Sair', exact: true })).toBeVisible();
});
