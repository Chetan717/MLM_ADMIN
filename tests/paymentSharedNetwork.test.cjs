const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createPaymentService} = require('../functions/paymentService');
const {hash} = require('../functions/paymentDomain');

const HOUR = 3600000;
const DAY = 24 * HOUR;
const passed = new Error('rate guard passed');

function fixture() {
  const rows = new Map();
  let time = Date.UTC(2026, 1, 10, 1, 30);
  const db = {
    collection: name => ({doc: id => name + '/' + id}),
    runTransaction: async fn => {
      const writes = new Map();
      await fn({
        get: async ref => ({exists: rows.has(ref), data: () => rows.get(ref)}),
        set: (ref, value) => writes.set(ref, {...rows.get(ref), ...value}),
      });
      for (const [ref, value] of writes) rows.set(ref, value);
    },
  };
  const service = createPaymentService({
    db,
    Timestamp: {fromMillis: n => n},
    getConfig: () => ({mode: 'test', enabled: true}),
    now: () => time,
    // The create entry point authenticates and enforces limits before obtaining a gateway.
    gatewayFactory: () => { throw passed; },
  });
  return {
    rows,
    advance: ms => { time += ms; },
    now: () => time,
    call: (mobile, ip = '192.0.2.1') => service.create({
      auth: {uid: 'mobile_' + mobile, token: {mobileNo: mobile}},
      rawRequest: {ip},
      data: {planId: 'base', requestId: 'request1', quoteId: 'a'.repeat(64)},
    }),
  };
}
const permitted = call => assert.rejects(call, e => e === passed);

test('500 distinct accounts can start checkout on the same event Wi-Fi; one account still has an hourly limit', async () => {
  const f = fixture();
  for (let i = 0; i < 500; i++) await permitted(f.call(String(8000000000 + i)));
  for (let i = 0; i < 7; i++) await permitted(f.call('8000000000'));
  const before = [...f.rows];
  await assert.rejects(f.call('8000000000'), e => e.code === 'resource-exhausted' && e.details.retryAfterSeconds === 1800);
  assert.deepEqual([...f.rows], before);
  f.advance(HOUR / 2);
  await permitted(f.call('8000000000'));
});

test('existing account hold and daily budget use the later eligible retry time', async () => {
  const f = fixture();
  const mobile = '8000000000';
  const unblock = f.now() + DAY;
  const key = '_paymentLimits/' + hash('test:mobile_' + mobile + ':create');
  f.rows.set(key, {dayKey: Math.floor(f.now()/DAY), day: 20, blockedUntilMs: unblock});
  await assert.rejects(f.call(mobile), e => e.code === 'resource-exhausted' && e.details.retryAtMs === unblock);
  f.advance(DAY);
  await permitted(f.call(mobile));
});

test('shared network backstop applies only to that network and shard', async () => {
  const f = fixture();
  const mobile = '8000000000';
  const shard = parseInt(hash('mobile_' + mobile).slice(0, 2), 16) % 32;
  const key = '_paymentLimits/' + hash('test:network:192.0.2.1:create:' + shard);
  f.rows.set(key, {hour: 64, hourKey: Math.floor(f.now()/HOUR)});
  await assert.rejects(f.call(mobile), {code:'resource-exhausted'});
  await permitted(f.call(mobile, '192.0.2.2'));
});
