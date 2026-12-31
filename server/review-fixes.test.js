import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './test-helper.js';
import {action, filterState} from './domain.js';
import {seed} from './store.js';
import {migrateState} from './migrate.js';
import {createStore} from './store.js';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';

test('team list is public and hides archived employees', async t => {
  const {request, app} = await fixture(t);
  const people = await request('/api/people');
  assert.equal(people.status, 200);
  assert.ok(people.body.people.some(person => person.id === 'alex'));
  assert.deepEqual(Object.keys(people.body.people[0]).sort(), ['id', 'name', 'role']);
  await app.locals.store.transact(state => {
    const leo = state.employees.find(employee => employee.id === 'leo');
    leo.archived = true;
  });
  const after = await request('/api/people');
  assert.equal(after.body.people.some(person => person.id === 'leo'), false);
  assert.equal(app.locals.store.read().settings.teamAccessCode, undefined);
});

test('state stays operational, history is paginated, and details load on demand', async t => {
  const {request, login, app} = await fixture(t);
  const chef = await login('alex', '1234');
  await app.locals.store.transact(state => {
    state.shifts.push({id:'old-shift-leo', employeeId:'leo', start:'2026-01-01T11:00:00.000Z', end:'2026-01-01T18:00:00.000Z', hourlyRate:12, demo:false});
    for (let i = 0; i < 60; i++) {
      state.orders.push({
        id: 'old-' + i, employeeId: 'leo', shiftId: 'old-shift-leo', orderNumber: 'OLD-' + i,
        address: 'Altstraße 1', postalCode: '80802', city: 'München', amount: 10, payment: 'cash',
        status: 'delivered', createdAt: '2026-01-01T12:00:00.000Z', deliveredAt: '2026-01-01T12:30:00.000Z',
        deliveryFee: 2, winorderDetails: {OrderID: 'OLD-' + i, secret: 'raw'}, source: 'winorder', demo: false,
      });
    }
  });
  const state = (await request('/api/state', undefined, chef)).body;
  assert.equal(state.orders.some(order => order.id === 'old-0'), false);
  assert.equal(state.orders.some(order => order.winorderDetails), false);
  assert.ok(state.orderHistory.total >= 63);
  assert.ok((state.audit || []).length <= 50);
  const page = (await request('/api/orders?status=delivered&day=2026-01-01&limit=50', undefined, chef)).body;
  assert.equal(page.orders.length, 50);
  assert.equal(page.total, 60);
  assert.equal(page.orders[0].winorderDetails, undefined);
  const details = (await request('/api/orders/old-0', undefined, chef)).body;
  assert.equal(details.winorderDetails.secret, 'raw');
  const gzip = await fetch((await fixture(t)).base + '/api/session', {headers: {'accept-encoding': 'gzip'}});
  assert.equal(gzip.status, 200);
});

test('deleting an employee keeps orders and revenue and labels the driver as deleted', async t => {
  const {request, login, app} = await fixture(t);
  const chef = await login('alex', '1234');
  const driver = await login('leo', '3456');
  assert.equal((await request('/api/action', {type: 'clockOut'}, driver)).status, 200);
  const before = app.locals.store.read();
  const orderCount = before.orders.length;
  const revenue = before.orders.reduce((sum, order) => sum + (order.amount || 0), 0);
  const removed = await request('/api/action', {type: 'deleteEmployee', id: 'leo'}, chef);
  assert.equal(removed.status, 200);
  const after = app.locals.store.read();
  assert.equal(after.employees.some(employee => employee.id === 'leo'), false);
  assert.equal(after.orders.length, orderCount);
  assert.equal(after.orders.reduce((sum, order) => sum + (order.amount || 0), 0), revenue);
  assert.ok(after.orders.filter(order => order.driverRemoved).length > 0);
  assert.equal(after.shifts.some(shift => shift.employeeId === 'leo'), false);
  assert.equal(after.schedule.some(row => row.employeeId === 'leo'), false);
  assert.equal((after.salaryPayments || []).some(row => row.employeeId === 'leo'), false);
  assert.equal((after.driverFuel || []).some(row => row.employeeId === 'leo'), false);
  assert.equal((after.shiftRequests || []).some(row => row.employeeId === 'leo'), false);
  assert.equal(after.audit.some(row => row.employeeId === 'leo' || row.targetId === 'leo' || row.performedBy === 'leo'), false);
  assert.equal(JSON.stringify(after.audit).includes('Leo'), false);
  assert.equal(after.audit.at(-1).employeeRemoved, true);
  assert.equal(after.audit.at(-1).targetId, null);
  const history = (await request('/api/orders?employeeId=deleted&status=delivered', undefined, chef)).body;
  assert.ok(history.orders.every(order => order.driverName === 'Gelöschter Mitarbeiter'));
  const blocked = await request('/api/action', {type: 'deleteEmployee', id: 'mia'}, chef);
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /laufende Schicht/);
});

test('migration marks missing drivers without deleting orders and is safe to repeat', () => {
  const state = seed();
  state.orders.push({id: 'orphan', employeeId: 'gone', amount: 12, status: 'delivered', createdAt: '2026-01-01T12:00:00.000Z'});
  const count = state.orders.length;
  state.settings.teamAccessCode = '246810';
  assert.equal(migrateState(state), true);
  assert.equal(state.orders.length, count);
  assert.equal(state.orders.find(order => order.id === 'orphan').driverRemoved, true);
  assert.equal(state.orders.find(order => order.id === 'orphan').employeeId, null);
  assert.equal(state.settings.teamAccessCode, undefined);
  assert.equal(migrateState(state), false);
  assert.equal(state.orders.length, count);
});

test('a slim client view cannot delete stored orders', async t => {
  const dir = await mkdtemp(tmpdir() + '/jeffreyys-orders-');
  t.after(() => rm(dir, {recursive: true, force: true}));
  const store = await createStore(dir + '/state.json', {demo: true});
  try {
    const before = store.read().orders.length;
    await assert.rejects(store.transact(state => { state.orders = state.orders.slice(0, 1); }), /Refusing to delete order rows/);
    assert.equal(store.read().orders.length, before);
    const chef = store.read().employees.find(employee => employee.role === 'chef');
    const slim = filterState(store.read(), chef);
    assert.ok(slim.orders.length <= store.read().orders.length);
    await store.transact(state => action(state, chef, {type: 'saveSettings', foodCostPercent: 30}));
    assert.equal(store.read().orders.length, before);
  } finally {
    await store.close();
  }
});

test('gzip is sent for larger json responses', async t => {
  const {login, base} = await fixture(t);
  const cookie = await login('alex', '1234');
  const response = await fetch(base + '/api/state', {headers: {cookie, 'accept-encoding': 'gzip'}});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-encoding'), 'gzip');
});
