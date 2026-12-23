import test from 'node:test';
import assert from 'node:assert/strict';
import {periodStats} from '../shared/accounting.js';
import {
  PLATFORMS,
  COMMISSION_PLATFORMS,
  inferPlatform,
  platformId,
  commissionSettings,
  platformBreakdown,
  platformCommission,
} from '../shared/platforms.js';

test('platform catalog keeps Lieferando, Webseite, Uber Eats, Wolt and backwards-compatible channels', () => {
  assert.deepEqual(PLATFORMS.map(p => p.id), ['lieferando', 'website', 'uber', 'wolt', 'instore', 'other']);
  assert.deepEqual(COMMISSION_PLATFORMS.map(p => p.id), ['lieferando', 'website', 'uber', 'wolt']);
});

test('inferPlatform reads explicit tags, receipts and WinOrder payment labels', () => {
  assert.equal(inferPlatform({platform: 'wolt'}), 'wolt');
  assert.equal(inferPlatform({paymentLabel: 'Lieferando Online'}), 'lieferando');
  assert.equal(inferPlatform({paymentLabel: 'UberEats Onlinezahlung'}), 'uber');
  assert.equal(inferPlatform({paymentLabel: 'Wolt'}), 'wolt');
  assert.equal(inferPlatform({source: 'winorder', paymentLabel: 'Online bezahlt'}), 'website');
  assert.equal(inferPlatform({payment: 'cash', noAddress: true}), 'instore');
  assert.equal(inferPlatform({}), 'other');
  assert.equal(inferPlatform({platform: 'deliveroo', paymentLabel: 'Lieferservice Spezial'}), 'other');
  assert.equal(inferPlatform({platform: 12, source: 'manual'}), 'other');
  assert.equal(platformId('UBER'), 'uber');
  assert.equal(platformId('unknown'), 'other');
});

test('commission settings default missing historical values to zero', () => {
  const settings = commissionSettings({});
  for (const platform of COMMISSION_PLATFORMS) {
    assert.deepEqual(settings[platform.id], {percent: 0, perOrder: 0});
  }
  assert.deepEqual(commissionSettings({platformCommissions: {lieferando: {percent: 13, perOrder: 0.5}}}).lieferando, {percent: 13, perOrder: 0.5});
});

test('platform commission is percent of revenue plus fee per order', () => {
  assert.equal(platformCommission(200, 4, {percent: 10, perOrder: 0.5}), 22);
  assert.equal(platformCommission(0, 0, {percent: 30, perOrder: 1}), 0);
});

test('daily platform entries override order totals for that day and keep historical orders without tags', () => {
  const data = {
    orders: [
      {createdAt: '2026-10-01T12:00:00Z', status: 'delivered', amount: 40, payment: 'online', platform: 'lieferando'},
      {createdAt: '2026-10-01T13:00:00Z', status: 'delivered', amount: 20, payment: 'cash'},
      {createdAt: '2026-10-02T12:00:00Z', status: 'open', amount: 30, payment: 'online', paymentLabel: 'Wolt'},
    ],
    platformDays: [
      {id: 'd1', date: '2026-10-01', platform: 'lieferando', revenue: 55, orderCount: 3},
    ],
    settings: {platformCommissions: {lieferando: {percent: 10, perOrder: 1}, wolt: {percent: 20, perOrder: 0}}},
  };
  const rows = platformBreakdown(data, {first: '2026-10-01', end: '2026-10-03'}, data.orders);
  const lieferando = rows.find(r => r.id === 'lieferando');
  const other = rows.find(r => r.id === 'other');
  const wolt = rows.find(r => r.id === 'wolt');
  assert.equal(lieferando.revenue, 55);
  assert.equal(lieferando.orderCount, 3);
  assert.equal(lieferando.commission, 8.5);
  assert.equal(other.revenue, 20);
  assert.equal(other.orderCount, 1);
  assert.equal(wolt.revenue, 30);
  assert.equal(wolt.commission, 6);
});

test('period profit subtracts estimated platform commissions unless commission expenses are recorded', () => {
  const data = {
    employees: [{id: 'a'}],
    shifts: [],
    handoffs: [],
    expenses: [],
    orders: [
      {employeeId: 'a', createdAt: '2026-10-01T12:00:00Z', status: 'delivered', amount: 100, payment: 'online', platform: 'uber', deliveryFee: 0},
      {employeeId: 'a', createdAt: '2026-10-01T13:00:00Z', status: 'delivered', amount: 50, payment: 'cash', platform: 'instore', deliveryFee: 0},
    ],
    settings: {fixedCosts: 0, foodCostPercent: 0, platformCommissions: {uber: {percent: 30, perOrder: 2}}},
  };
  const stats = periodStats(data, {role: 'chef'}, 'day', '2026-10-01', Date.parse('2026-10-02T12:00:00Z'));
  assert.equal(stats.revenue, 150);
  assert.equal(stats.estimatedCommission, 32);
  assert.equal(stats.profit, 118);
  assert.equal(stats.byPlatform.find(r => r.id === 'uber').orderCount, 1);
  data.expenses = [{date: '2026-10-01', category: 'commission', amount: 10}];
  const recorded = periodStats(data, {role: 'chef'}, 'day', '2026-10-01', Date.parse('2026-10-02T12:00:00Z'));
  assert.equal(recorded.estimatedCommission, 0);
  assert.equal(recorded.actual, 10);
  assert.equal(recorded.profit, 140);
});
