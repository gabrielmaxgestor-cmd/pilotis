import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeQuoteChanges, missingQuoteConditions, suggestedQuoteStart } from '../quoteWorkflow';
import { serializeVersionEntry, parseVersionHistory } from '../../modules/clients/quoteHelpers';

const complete = { clientId: 'client', clientName: 'Cliente', title: 'Reforma', laborCost: 900,
  totalValue: 1000, pricingMarginPct: 10, downPaymentPct: 0, installmentsCount: 2 };

test('lista as condições ausentes e mantém entrada zero válida', () => {
  assert.deepEqual(missingQuoteConditions(complete), []);
  assert.ok(missingQuoteConditions({ title: 'Rascunho' }).includes('Cliente'));
  assert.ok(missingQuoteConditions({ ...complete, downPaymentPct: null }).includes('Entrada (%)'));
  assert.ok(missingQuoteConditions({ ...complete, pricingMarginPct: null }).includes('Margem de precificação'));
  const { pricingMarginPct, ...legacy } = complete;
  assert.deepEqual(missingQuoteConditions(legacy), []);
});

test('sugere início prometido ou hoje mais trinta dias', () => {
  assert.equal(suggestedQuoteStart({}, '2026-12-01'), '2026-12-31');
  assert.equal(suggestedQuoteStart({}, '2028-02-01'), '2028-03-02');
  assert.equal(suggestedQuoteStart({ promisedStartDate: '2027-01-15' }, '2026-12-01'), '2027-01-15');
});

test('histórico registra campos e valores reais sem nota digitada e preserva histórico antigo', () => {
  const changed = { ...complete, laborCost: 1000, totalValue: 1250, installmentsCount: 3 };
  const note = describeQuoteChanges(complete, changed);
  assert.match(note, /Mão de obra de “.*900,00” para “.*1\.000,00”/);
  assert.match(note, /Parcelas de “2” para “3”/);
  const serialized = serializeVersionEntry({ version: 'v1.1', dateISO: '2026-12-01', totalValue: 1250,
    totalCost: 1000, marginPct: 20, registeredBy: 'Sócio', note });
  assert.ok(serialized.length > 140);
  assert.equal(parseVersionHistory([serialized])[0].note, note);
  assert.equal(parseVersionHistory(['v1.0|2026-11-01|1000.00|900.00|10.0|Sócio|Texto antigo'])[0].note, 'Texto antigo');
});
