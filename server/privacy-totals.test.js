import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './test-helper.js';
import {revenueDate, berlinDate, shiftDate} from '../shared/daily-stats.js';

async function openEvents(base, cookie) {
  const controller = new AbortController();
  const response = await fetch(base + '/api/events', {headers: {cookie}, signal: controller.signal});
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = decoder.decode((await reader.read()).value);
  return {
    controller,
    async locations() {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const match = buffer.match(/event: locations\ndata: (.*)\n\n/);
        if (match) return JSON.parse(match[1]);
        const chunk = await Promise.race([
          reader.read(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('missing locations event')), 5000).unref()),
        ]);
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, {stream: true});
      }
      throw new Error('missing locations event');
    },
  };
}

test('location events and state stay scoped to the signed-in role', async t => {
  const {request, login, base, app} = await fixture(t);
  const chef = await login('alex', '1234');
  const kitchen = await login('samira', '2345');
  const leo = await login('leo', '3456');
  const mia = await login('mia', '4567');
  assert.equal((await request('/api/action', {type: 'saveLocation', latitude: 48.13, longitude: 11.57}, mia)).status, 200);
  const streams = await Promise.all([openEvents(base, chef), openEvents(base, kitchen), openEvents(base, leo)]);
  t.after(() => streams.forEach(stream => stream.controller.abort()));
  assert.equal((await request('/api/action', {type: 'saveLocation', latitude: 48.14, longitude: 11.58}, leo)).status, 200);
  const [chefEvent, kitchenEvent, driverEvent] = await Promise.all(streams.map(stream => stream.locations()));
  assert.deepEqual(chefEvent.locations.map(item => item.id).sort(), ['leo', 'mia']);
  assert.deepEqual(kitchenEvent.locations.map(item => item.id).sort(), ['leo', 'mia']);
  assert.deepEqual(driverEvent.locations.map(item => item.id), ['leo']);
  assert.equal(JSON.stringify(driverEvent).includes('48.13'), false);
  const driverState = (await request('/api/state', undefined, leo)).body;
  assert.deepEqual(driverState.employees.map(employee => employee.id), ['leo']);
  assert.equal(driverState.employees[0].location.latitude, 48.14);
  const kitchenState = (await request('/api/state', undefined, kitchen)).body;
  assert.equal(kitchenState.employees.find(employee => employee.id === 'leo').location.latitude, 48.14);
  assert.equal(kitchenState.employees.find(employee => employee.id === 'mia').location.latitude, 48.13);
  const chefState = (await request('/api/state', undefined, chef)).body;
  assert.equal(chefState.employees.find(employee => employee.id === 'mia').location.longitude, 11.57);
  assert.equal(app.locals.store.read().employees.find(employee => employee.id === 'mia').location.latitude, 48.13);
});

test('kitchen order history and details hide payment amounts and tips', async t => {
  const {request, login, app} = await fixture(t);
  const chef = await login('alex', '1234');
  const kitchen = await login('samira', '2345');
  const driver = await login('leo', '3456');
  await app.locals.store.transact(state => {
    state.orders.push({
      id: 'private-history', employeeId: 'mia', shiftId: 'demo-shift-mia', orderNumber: 'PRIV-1',
      address: 'Geheimweg 1', postalCode: '80802', city: 'München', amount: 41.5, payment: 'cash',
      deliveryFee: 3, tipOnline: 2, tipCash: 1.5, customerPhone: '089123', status: 'delivered',
      createdAt: '2026-01-10T12:00:00.000Z', deliveredAt: '2026-01-10T12:30:00.000Z', source: 'winorder',
      items: [{name: 'Burger', quantity: 1, unitPrice: 12}],
      winorderDetails: {ArticleList: {Article: [{ArticleName: 'Burger', Price: '12.00'}]}, AddInfo: {Tip: '2.00', Total: '41.50', PaymentType: 'Bar'}, Customer: {PhoneNo: '089123'}},
      demo: false,
    });
  });
  const history = (await request('/api/orders?status=delivered&day=2026-01-10', undefined, kitchen)).body;
  const listed = history.orders.find(order => order.id === 'private-history');
  assert.ok(listed);
  assert.equal(listed.amount, undefined);
  assert.equal(listed.payment, undefined);
  assert.equal(listed.deliveryFee, undefined);
  assert.equal(listed.tipOnline, undefined);
  assert.equal(listed.tipCash, undefined);
  assert.equal(listed.items[0].unitPrice, undefined);
  const details = (await request('/api/orders/private-history', undefined, kitchen)).body;
  assert.equal(details.amount, undefined);
  assert.equal(details.tipOnline, undefined);
  assert.equal(details.winorderDetails.AddInfo.Tip, undefined);
  assert.equal(details.winorderDetails.ArticleList.Article[0].Price, undefined);
  assert.equal(details.winorderDetails.ArticleList.Article[0].ArticleName, 'Burger');
  assert.equal(details.customerPhone, '089123');
  assert.equal(details.winorderDetails.Customer.PhoneNo, '089123');
  assert.equal((await request('/api/orders/private-history', undefined, driver)).status, 403);
  assert.equal((await request('/api/orders?status=delivered&day=2026-01-10', undefined, driver)).body.orders.some(order => order.id === 'private-history'), false);
  const chefDetails = (await request('/api/orders/private-history', undefined, chef)).body;
  assert.equal(chefDetails.amount, 41.5);
  assert.equal(chefDetails.winorderDetails.AddInfo.Tip, '2.00');
  assert.equal((await request('/api/customers', undefined, kitchen)).status, 403);
  assert.equal((await request('/api/customers', undefined, driver)).status, 403);
  const kitchenDaily = (await request('/api/daily?date=2026-01-10', undefined, kitchen)).body;
  assert.equal(kitchenDaily.stats.revenue, undefined);
  assert.equal(kitchenDaily.stats.cashRevenue, undefined);
  assert.equal(kitchenDaily.chefDay, null);
  const kitchenPeriod = (await request('/api/period?mode=month&value=2026-01', undefined, kitchen)).body;
  assert.equal(kitchenPeriod.revenue, undefined);
  assert.equal(kitchenPeriod.cash, undefined);
  const kitchenPayroll = (await request('/api/payroll-month?month=2026-01', undefined, kitchen)).body;
  assert.equal(kitchenPayroll.orders.some(order => order.amount != null || order.tipOnline != null), false);
  const driverPayroll = (await request('/api/payroll-month?month=2026-01', undefined, driver)).body;
  assert.equal(driverPayroll.orders.some(order => order.id === 'private-history'), false);
  assert.equal(driverPayroll.rows.every(row => row.employeeId === 'leo'), true);
});

test('monthly employee costs include delivery fees and sales older than today', async t => {
  const {request, login, app} = await fixture(t);
  const chef = await login('alex', '1234');
  const day = shiftDate(revenueDate(Date.now()), -1);
  const month = day.slice(0, 7);
  await app.locals.store.transact(state => {
    state.shifts.push({
      id: 'old-month-shift', employeeId: 'leo', start: day + 'T10:00:00.000Z', end: day + 'T14:00:00.000Z',
      hourlyRate: 10, demo: false,
    });
    state.orders.push({
      id: 'old-month-order', employeeId: 'leo', shiftId: 'old-month-shift', orderNumber: 'OLD-MONTH',
      address: 'Altstraße 8', postalCode: '80802', city: 'München', amount: 40, payment: 'cash',
      deliveryFee: 3, status: 'delivered', createdAt: day + 'T11:00:00.000Z', deliveredAt: day + 'T11:30:00.000Z',
      demo: false,
    });
  });
  const state = (await request('/api/state', undefined, chef)).body;
  assert.equal(state.orders.some(order => order.id === 'old-month-order'), false);
  const localFees = state.orders.filter(order => order.shiftId === 'old-month-shift').reduce((sum, order) => sum + (order.deliveryFee || 0), 0);
  assert.equal(localFees, 0);
  const period = (await request('/api/period?mode=month&value=' + month, undefined, chef)).body;
  const leo = period.staff.find(row => row.employeeId === 'leo');
  assert.ok(leo.deliveryPay >= 3);
  assert.ok(period.revenue >= 40);
  assert.ok(period.cash >= 40);
  const daily = (await request('/api/daily?date=' + berlinDate(day + 'T10:00:00.000Z'), undefined, chef)).body;
  assert.equal(daily.shiftFees['old-month-shift'], 3);
  const payroll = (await request('/api/payroll-month?month=' + month, undefined, chef)).body;
  assert.ok(payroll.orders.some(order => order.id === 'old-month-order' && order.amount === 40));
  assert.ok(payroll.rows.find(row => row.employeeId === 'leo').fees >= 3);
});
