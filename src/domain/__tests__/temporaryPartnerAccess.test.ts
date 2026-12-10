import assert from 'node:assert/strict';
import test from 'node:test';
import { hasTemporaryPartnerAccess, PARTNER_EMAIL } from '../../config/companyIdentity.ts';

test('a dispensa de verificação vale apenas para o cadastro atual até o vencimento', () => {
  const account = { uid: 'JW3UmeC6BPTeURYDsSxClvzXsXC3', email: PARTNER_EMAIL };
  const expiry = Date.parse('2026-12-18T03:00:00Z');
  assert.equal(hasTemporaryPartnerAccess(account, expiry - 1), true);
  assert.equal(hasTemporaryPartnerAccess(account, expiry), false);
  assert.equal(hasTemporaryPartnerAccess({ ...account, uid: 'recadastro' }, expiry - 1), false);
  assert.equal(hasTemporaryPartnerAccess({ ...account, email: 'outra@example.com' }, expiry - 1), false);
});
