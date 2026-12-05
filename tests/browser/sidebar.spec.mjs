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

test('celular usa os grupos do desktop e fecha o menu após navegar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tests/browser/index.html');
  await page.getByRole('button', { name: 'Abrir navegação', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'Navegação principal' });
  await expect(menu).toBeVisible();
  const group = menu.getByRole('button', { name: 'Gestão', exact: true });
  await group.click();
  await expect(menu.getByRole('button', { name: 'Financeiro', exact: true })).toBeHidden();
  await group.click();
  await menu.getByRole('button', { name: 'Financeiro', exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(page).toHaveURL(/route=financial/);
  await page.getByRole('button', { name: 'Abrir navegação', exact: true }).click();
  await menu.getByRole('button', { name: 'Fechar navegação' }).click();
  await expect(menu).toBeHidden();
  await page.getByRole('button', { name: 'Abrir navegação', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.getByRole('button', { name: 'Abrir navegação', exact: true })).toBeFocused();
  await expect(page.getByRole('navigation', { name: 'Navegação inferior' })).toHaveCount(0);
});

for (const [route, role, name] of [
  ['financial', 'tablist', 'Abas do módulo'],
  ['clients', 'group', 'Abas de Clientes e Orçamentos'],
  ['settings', 'group', 'Seções de configurações'],
]) {
  test(`abas fixas com rolagem horizontal no celular · ${route}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/tests/browser/index.html?route=${route}`);
    const tabs = page.getByRole(role, { name, exact: true });
    await expect(tabs).toBeVisible();
    await page.locator('main').evaluate((element) => { element.style.minHeight = '2500px'; });
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect.poll(async () => Math.round((await tabs.boundingBox()).y)).toBeGreaterThanOrEqual(54);
    expect(Math.round((await tabs.boundingBox()).y)).toBeLessThan(90);
    await tabs.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
    expect(await tabs.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
