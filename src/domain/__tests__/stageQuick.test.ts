import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quickStageDefaults, standardStageChecklist, validateStandardChecklist } from '../stageQuick';
import { linkedPopChecklist } from '../pops';
import { stageDelayReason, validateStageWorkflow } from '../projectOperations';
import type { ProjectStage } from '../../types/pilotis';

test('gera EAP única e herda fase e início da última etapa na ordem da EAP', () => {
  assert.deepEqual(quickStageDefaults([]), { wbsCode: '1', phase: 'Execução', startWeek: 0 });
  assert.deepEqual(quickStageDefaults([
    { wbsCode: '2.10', phase: 'Pintura', startWeek: 7, durationWeeks: 2 },
    { wbsCode: '2.9', phase: 'Instalações', startWeek: 3, durationWeeks: 4 },
  ]), { wbsCode: '2.11', phase: 'Pintura', startWeek: 9 });
});
test('sem POP confere checklist do tipo e exige todos os critérios para concluir', () => {
  const stage = { name: 'Pintura', phase: 'Acabamento', popId: '', status: 'Concluída', dependsOn: [], checklistCompleted: [] } as ProjectStage;
  const checklist = linkedPopChecklist(stage);
  assert.match(checklist.acceptanceCriteria[0], /Superfície/);
  assert.throws(() => validateStageWorkflow(stage, undefined, [], {}), /checklist/);
  assert.doesNotThrow(() => validateStageWorkflow({ ...stage, checklistCompleted: checklist.acceptanceCriteria }, undefined, [], {}));
  const custom = ['Teste específico da etapa'];
  assert.deepEqual(standardStageChecklist({ ...stage, standardChecklist: custom }), custom);
  assert.throws(() => validateStandardChecklist([]), /critérios/);
  assert.throws(() => validateStandardChecklist(['A', 'A']), /distintos/);
});
test('as categorias prontas geram justificativa sem substituir um complemento escrito', () => {
  assert.equal(stageDelayReason('Chuva'), 'Atraso por chuva.');
  assert.equal(stageDelayReason('Chuva', 'Frente externa interrompida'), 'Frente externa interrompida');
  assert.equal(stageDelayReason('Outros'), '');
});
