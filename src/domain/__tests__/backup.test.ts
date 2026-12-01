import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GeoPoint, Timestamp } from 'firebase-admin/firestore';
import { encode, decode } from '../../../scripts/firestoreBackup';

test('JSON de backup preserva tipos e campos que parecem marcadores de tipo', () => {
  const data = { value: ['timestamp', 123], timestamp: new Timestamp(1700000000, 123456789),
    geo: new GeoPoint(-22, -43), bytes: Buffer.from([0, 255]), map: { type: 'ref', value: null },
    amount: 123.45, array: [true, null, Number.NaN, Infinity] };
  assert.deepEqual(decode(JSON.parse(JSON.stringify(encode(data)))), data);
  assert.throws(() => decode(['unknown', 'payload']));
});
