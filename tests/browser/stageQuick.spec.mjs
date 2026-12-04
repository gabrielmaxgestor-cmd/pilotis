import { expect, test } from '@playwright/test';
for (const width of [1440, 390]) test.describe('Etapas rápidas · ' + width, () => {
  test.use({ viewport: { width, height: 900 } });
  test.setTimeout(120_000);
  let writes;
  test.beforeEach(async ({ page }) => {
    writes = [];
    await page.clock.setFixedTime(new Date('2026-11-28T12:00:00Z'));
    await page.route('**/src/services/pilotisService.ts', async (route) => {
      const response = await route.fetch(); let body = await response.text();
      const pattern = /(export\s+)?async function saveProjectStage\b/;
      const match = body.match(pattern); expect(match).toBeTruthy();
      body = body.replace(pattern, 'async function originalSaveProjectStage');
      body += '\n' + (match[1] ? 'export ' : '') + `async function saveProjectStage(args){
        await fetch("/test/stage-write",{method:"POST",body:JSON.stringify(args)});
        const revision = (args.project.scheduleRevision ?? 0) + 1;
        args.onCommitted?.(revision);
        if (!new URLSearchParams(location.search).has('stageSync')) window.dispatchEvent(new CustomEvent('test-stage-revision',{detail:revision}));
      }\n`;
      await route.fulfill({ response, body, contentType: 'application/javascript' });
    });
    await page.route('**/test/stage-write', async (route) => { writes.push(route.request().postDataJSON()); await route.fulfill({ json: {} }); });
    await page.goto('/tests/browser/index.html?route=planning&planning.aba=EAP&stageQuick=1');
  });
  const edit = async (page) => {
    await page.getByRole('button', { name: /7\.2.*Pintura inicial/ }).click();
    return page.getByRole('dialog', { name: 'Etapa · Pintura inicial', exact: true });
  };
  test('aguarda a revisão salva antes de fechar e abrir a próxima edição', async ({ page }) => {
    await page.goto('/tests/browser/index.html?route=planning&planning.aba=EAP&stageQuick=1&stageSync=1');
    const modal = await edit(page);
    await modal.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    await expect(modal.getByRole('button', { name: 'Salvando...', exact: true })).toBeDisabled();
    await expect(modal.getByRole('button', { name: 'Cancelar', exact: true })).toBeDisabled();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-stage-revision', { detail: 2 })));
    await expect(modal).toHaveCount(0);
    const next = await edit(page);
    await next.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1].project.scheduleRevision).toBe(2);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-stage-revision', { detail: 3 })));
    await expect(next).toHaveCount(0);
  });
  test('criação mostra três campos, herda fase e não exige entrega', async ({ page }) => {
    await page.getByRole('button', { name: 'Nova etapa', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Nova etapa', exact: true });
    await expect(modal.getByRole('textbox')).toHaveCount(2);
    await expect(modal.getByRole('spinbutton')).toHaveCount(1);
    await expect(modal.getByText(/Código EAP: 7\.3/)).toBeVisible();
    await expect(modal.getByLabel('Fase da EAP')).toHaveValue('7 · Pintura');
    await expect(modal.getByLabel('POP vinculado')).not.toBeVisible();
    await modal.getByLabel('Pacote de trabalho').fill('Pintura final');
    await modal.getByLabel('Duração (semanas)').fill('2');
    expect(writes).toHaveLength(0);
    await modal.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].payload).toMatchObject({ name: 'Pintura final', phase: '7 · Pintura', durationWeeks: 2, deliverable: '', wbsCode: '' });
    expect(writes[0].payload.standardChecklist).toHaveLength(3);
  });
  test('sem POP usa checklist editável e exige conferência para concluir', async ({ page }) => {
    const modal = await edit(page);
    await expect(modal.getByText('Checklist padrão da etapa', { exact: true })).toBeVisible();
    await expect(modal.getByText(/criar e vincular um POP depois/)).toBeVisible();
    await modal.getByLabel('Situação').selectOption('Concluída');
    await modal.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
    await expect(modal.getByText(/Complete todos os critérios/)).toBeVisible();
    expect(writes).toHaveLength(0);
    await modal.getByText('Editar checklist padrão', { exact: true }).click();
    await modal.getByLabel('Critérios do checklist (um por linha)').fill('Acabamento aprovado\nLocal limpo');
    await modal.getByRole('checkbox', { name: 'Acabamento aprovado', exact: true }).check();
    await modal.getByRole('checkbox', { name: 'Local limpo', exact: true }).check();
    await modal.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].payload).toMatchObject({ popId: '', status: 'Concluída', standardChecklist: ['Acabamento aprovado', 'Local limpo'], checklistCompleted: ['Acabamento aprovado', 'Local limpo'] });
  });
  test('POP indisponível permite escolher o checklist padrão', async ({ page }) => {
    await page.goto('/tests/browser/index.html?route=planning&planning.aba=EAP&stageQuick=missing-pop');
    const modal = await edit(page);
    await modal.getByRole('button', { name: 'Usar checklist padrão', exact: true }).click();
    await expect(modal.getByText('Checklist padrão da etapa', { exact: true })).toBeVisible();
    await modal.getByLabel('Situação').selectOption('Concluída');
    for (const box of await modal.getByRole('checkbox').all()) await box.check();
    await modal.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].payload.popId).toBe('');
    expect(writes[0].payload.checklistCompleted).toHaveLength(3);
  });
  test('Chuva registra justificativa pronta em um toque, Outros exige texto', async ({ page }) => {
    const modal = await edit(page);
    await modal.getByLabel('Duração (semanas)').fill('2');
    await modal.getByRole('button', { name: 'Outros', exact: true }).click();
    await modal.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
    expect(writes).toHaveLength(0);
    await modal.getByRole('button', { name: 'Chuva', exact: true }).click();
    await expect(modal.getByText('Justificativa registrada: Atraso por chuva.')).toBeVisible();
    await modal.getByRole('button', { name: 'Sem atraso', exact: true }).click();
    await expect(modal.getByLabel('Complemento da justificativa (opcional)')).toHaveValue('');
    await expect(modal.getByText('Justificativa registrada: Atraso por chuva.')).toHaveCount(0);
    await modal.getByRole('button', { name: 'Chuva', exact: true }).click();
    await modal.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].payload).toMatchObject({ delayCategory: 'Chuva', delayJustification: 'Atraso por chuva.', durationWeeks: 2 });
  });
});
