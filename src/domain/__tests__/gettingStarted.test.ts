import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceGettingStarted, emptyGettingStarted, validGettingStarted } from '../gettingStarted';
test('pular preserva a pendência e retomar troca o estado sem duplicar o progresso', () => {
  let progress = advanceGettingStarted(emptyGettingStarted(), 'company', 'completed');
  progress = advanceGettingStarted(progress, 'charges', 'skipped');
  assert.deepEqual(progress.completed, ['company']);
  assert.deepEqual(progress.skipped, ['charges']);
  assert.equal(progress.current, 'goals');
  progress = advanceGettingStarted(progress, 'charges', 'completed');
  assert.deepEqual(progress.skipped, []);
  assert.deepEqual(progress.completed, ['company', 'charges']);
  assert.equal(validGettingStarted(progress), true);
  assert.equal(validGettingStarted({ ...progress, skipped: ['charges'] }), false);
  assert.equal(validGettingStarted({ ...progress, completed: ['company', 'company'] }), false);
});
