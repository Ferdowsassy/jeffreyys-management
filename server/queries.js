import {compactOrder, driverLabel, orderSearchText} from '../shared/order-view.js';
import {customerRows} from '../src/customer-info.js';
import {periodRange, periodStats, monthlyPayroll} from '../shared/accounting.js';
import {dailyEarnings, dailyStats, revenueDate, shiftDate, berlinDate} from '../shared/daily-stats.js';
import {summarizeItems} from '../src/order-items.js';

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), {status});
};

function visibleOrders(state, user) {
  if (user.role === 'chef') return state.orders;
  if (user.role === 'driver') return state.orders.filter(order => order.employeeId === user.id);
  return state.orders;
}

const KITCHEN_HIDDEN_KEYS = ['Price', 'Tip', 'Total', 'DiscountValue', 'DiscountPercent', 'PaymentFee', 'DeliverLumpSum', 'PaymentType', 'MinQuantitySurcharge', 'MinOrderValue', 'TransactionID'];

function withoutMoney(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(withoutMoney);
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !KITCHEN_HIDDEN_KEYS.includes(key))
    .map(([key, entry]) => [key, entry && typeof entry === 'object' ? withoutMoney(entry) : entry]));
}

function publicListOrder(order, user, {details = false} = {}) {
  const compact = compactOrder(order);
  if (user.role !== 'kitchen' || user.id === order.employeeId) return details ? order : compact;
  const {amount, payment, paymentLabel, deliveryFee, tipOnline, tipCash, ...rest} = compact;
  const projected = {
    ...rest,
    items: (rest.items || []).map(({unitPrice, ...item}) => item),
  };
  if (details && order.winorderDetails) projected.winorderDetails = withoutMoney(order.winorderDetails);
  return projected;
}

export function listOrders(state, user, query = {}) {
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 50));
  const page = Math.max(1, Number(query.page) || 1);
  const day = typeof query.day === 'string' && query.day ? query.day : '';
  const from = typeof query.from === 'string' && query.from ? query.from : '';
  const to = typeof query.to === 'string' && query.to ? query.to : '';
  const status = typeof query.status === 'string' && query.status ? query.status : '';
  const platform = typeof query.platform === 'string' && query.platform ? query.platform : '';
  const payment = typeof query.payment === 'string' && query.payment ? query.payment : '';
  const employeeId = typeof query.employeeId === 'string' && query.employeeId ? query.employeeId : '';
  const month = typeof query.month === 'string' && query.month ? query.month : '';
  const search = typeof query.q === 'string' ? query.q.trim().toLocaleLowerCase('de-DE') : '';
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) fail('Ungültiges Datum.');
  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) fail('Ungültiges Startdatum.');
  if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) fail('Ungültiges Enddatum.');
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail('Ungültiger Monat.');
  let orders = visibleOrders(state, user);
  if (status) orders = orders.filter(order => order.status === status);
  if (platform) orders = orders.filter(order => (order.platform || '') === platform);
  if (payment === 'unknown') orders = orders.filter(order => !['cash', 'online'].includes(order.payment));
  else if (payment) orders = orders.filter(order => order.payment === payment);
  if (employeeId === 'deleted') orders = orders.filter(order => order.driverRemoved);
  else if (employeeId) orders = orders.filter(order => order.employeeId === employeeId);
  if (day) orders = orders.filter(order => revenueDate(order.deliveredAt || order.cancelledAt || order.createdAt) === day || revenueDate(order.createdAt) === day);
  if (from) orders = orders.filter(order => revenueDate(order.createdAt) >= from);
  if (to) orders = orders.filter(order => revenueDate(order.createdAt) <= to);
  if (month) orders = orders.filter(order => revenueDate(order.createdAt).startsWith(month) || (order.deliveredAt && revenueDate(order.deliveredAt).startsWith(month)));
  if (search) orders = orders.filter(order => orderSearchText(order).includes(search));
  orders = orders.slice().sort((a, b) => String(b.deliveredAt || b.cancelledAt || b.createdAt).localeCompare(String(a.deliveredAt || a.cancelledAt || a.createdAt)));
  const total = orders.length;
  const start = (page - 1) * limit;
  return {
    page, limit, total,
    orders: orders.slice(start, start + limit).map(order => ({
      ...publicListOrder(order, user),
      driverName: driverLabel(state.employees, order),
    })),
  };
}

export function orderDetails(state, user, id) {
  const order = state.orders.find(item => item.id === id);
  if (!order) fail('Bestellung nicht gefunden.', 404);
  const sharedQueue = ['available', 'review'].includes(order.status) && !order.employeeId;
  if (user.role === 'driver' && order.employeeId !== user.id && !sharedQueue) fail('Not your record', 403);
  if (user.role === 'kitchen' && order.employeeId && order.employeeId !== user.id && !['available', 'review', 'open', 'delivered'].includes(order.status))
    fail('Not authorized for this action', 403);
  if (user.role !== 'chef' && user.role !== 'driver' && user.role !== 'kitchen') fail('Not authorized for this action', 403);
  return {
    ...publicListOrder(order, user, {details: true}),
    driverName: driverLabel(state.employees, order),
  };
}

export function listCustomers(state, user, query = {}) {
  if (user.role !== 'chef') fail('Chef access required', 403);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 50));
  const page = Math.max(1, Number(query.page) || 1);
  const search = typeof query.q === 'string' ? query.q.trim().toLocaleLowerCase('de-DE') : '';
  const status = typeof query.status === 'string' ? query.status : 'all';
  const sort = typeof query.sort === 'string' ? query.sort : 'revenue';
  const rows = customerRows(state.orders).filter(row =>
    (!search || [row.address, ...Object.values(row.info)].join(' ').toLocaleLowerCase('de-DE').includes(search))
    && (status === 'all' || !status || row.status === status),
  ).sort((a, b) => sort === 'address' ? a.address.localeCompare(b.address, 'de') : sort === 'recent' ? a.days - b.days : sort === 'inactive' ? b.days - a.days : sort === 'count' ? b.count - a.count : b.revenue - a.revenue);
  const start = (page - 1) * limit;
  return {
    page, limit, total: rows.length,
    customers: rows.slice(start, start + limit).map(row => ({
      ...row,
      last: compactOrder(row.last),
      orders: row.orders.map(compactOrder),
    })),
  };
}

export function payrollMonth(state, user, month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail('Bitte einen gültigen Monat wählen.');
  const employees = state.employees.filter(employee => user.role === 'chef' ? true : employee.id === user.id);
  const rows = employees.map(employee => ({employeeId: employee.id, name: employee.name, role: employee.role, ...monthlyPayroll(employee, state, month)}));
  const orders = state.orders.filter(order => {
    if (user.role !== 'chef' && order.employeeId !== user.id) return false;
    return revenueDate(order.createdAt).startsWith(month) || (order.deliveredAt && revenueDate(order.deliveredAt).startsWith(month));
  }).map(order => publicListOrder(order, user));
  return {month, rows, orders, shifts: state.shifts.filter(shift => user.role === 'chef' || shift.employeeId === user.id)};
}

export function earningsWeek(state, user, date, employeeId) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('Ungültiges Datum.');
  const monday = shiftDate(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const scope = user.role === 'chef' ? (employeeId === 'team' || !employeeId ? null : employeeId) : user.id;
  if (scope && user.role !== 'chef' && scope !== user.id) fail('Nur der eigene Verdienst ist verfügbar.', 403);
  const days = Array.from({length: 7}, (_, index) => {
    const key = shiftDate(monday, index);
    const earnings = dailyEarnings(state, scope, key);
    return {
      date: key,
      ...earnings,
      paidOrders: earnings.paidOrders.map(order => publicListOrder(order, user)),
    };
  });
  return {monday, days};
}

function shiftFeesFor(state, date) {
  const fees = {};
  for (const shift of state.shifts || []) {
    if (berlinDate(shift.start) !== date) continue;
    const cents = (state.orders || [])
      .filter(order => order.shiftId === shift.id && order.status === 'delivered')
      .reduce((sum, order) => sum + Math.round((order.deliveryFee || 0) * 100), 0);
    fees[shift.id] = cents / 100;
  }
  return fees;
}

export function dailyReport(state, user, date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('Ungültiges Datum.');
  const stats = dailyStats(state, user, date);
  const chefDay = user.role === 'chef' ? periodStats(state, user, 'day', date) : null;
  const visibleStats = user.role === 'kitchen'
    ? {...stats, paidOrders: undefined, revenue: undefined, cashRevenue: undefined, collectedCash: undefined}
    : {...stats, paidOrders: undefined};
  return {
    date,
    stats: visibleStats,
    shiftFees: user.role === 'chef' ? shiftFeesFor(state, date) : undefined,
    chefDay: chefDay ? {
      ...chefDay,
      orders: undefined,
      sales: chefDay.orders.map(order => ({createdAt: order.createdAt, amount: order.amount || 0, status: order.status})),
      open: chefDay.orders.filter(order => order.status === 'open').length,
    } : null,
  };
}

export function businessReport(state, user, query = {}) {
  if (user.role !== 'chef') fail('Chef access required', 403);
  const mode = query.mode || 'range';
  let range;
  if (mode === 'range') {
    const first = query.from, endExclusive = query.to;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(first || '') || !/^\d{4}-\d{2}-\d{2}$/.test(endExclusive || '')) fail('Ungültiger Zeitraum.');
    range = {first, end: endExclusive, from: periodRange('day', first).from, to: periodRange('day', shiftDate(endExclusive, -1)).to};
  } else {
    range = periodRange(mode, query.value);
  }
  const stats = periodStats(state, user, 'range', range);
  const orders = stats.orders;
  const articles = summarizeItems(orders);
  const areas = {};
  for (const order of orders) {
    const key = order.postalCode || 'Ohne Adresse';
    areas[key] = (areas[key] || 0) + (order.amount || 0);
  }
  const drivers = [];
  const activeDrivers = state.employees.filter(employee => employee.role === 'driver' && employee.active !== false && !employee.archived);
  for (const employee of activeDrivers) {
    const own = orders.filter(order => order.employeeId === employee.id);
    const delivered = own.filter(order => order.deliveredAt && order.completionSource !== 'clockOut');
    drivers.push({
      id: employee.id,
      name: employee.name,
      deliveries: own.length,
      revenue: own.reduce((sum, order) => sum + (order.amount || 0), 0),
      averageMinutes: delivered.length ? delivered.reduce((sum, order) => sum + (Date.parse(order.deliveredAt) - Date.parse(order.createdAt)) / 60000, 0) / delivered.length : null,
    });
  }
  const deleted = orders.filter(order => order.driverRemoved);
  if (deleted.length) {
    const delivered = deleted.filter(order => order.deliveredAt && order.completionSource !== 'clockOut');
    drivers.push({
      id: 'deleted',
      name: 'Gelöschter Mitarbeiter',
      deliveries: deleted.length,
      revenue: deleted.reduce((sum, order) => sum + (order.amount || 0), 0),
      averageMinutes: delivered.length ? delivered.reduce((sum, order) => sum + (Date.parse(order.deliveredAt) - Date.parse(order.createdAt)) / 60000, 0) / delivered.length : null,
    });
  }
  const weekdays = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'].map((name, index) => ({
    name,
    revenue: orders.filter(order => new Date(revenueDate(order.createdAt) + 'T12:00:00Z').getUTCDay() === index).reduce((sum, order) => sum + (order.amount || 0), 0),
  }));
  return {
    range: stats.range,
    revenue: stats.revenue,
    cash: stats.cash,
    online: stats.online,
    wages: stats.wages,
    profit: stats.profit,
    count: orders.length,
    average: orders.length ? stats.revenue / orders.length : 0,
    byPlatform: stats.byPlatform,
    estimatedFood: stats.estimatedFood,
    estimatedFixed: stats.estimatedFixed,
    estimatedCommission: stats.estimatedCommission,
    actual: stats.actual,
    staff: stats.staff,
    articles,
    areas,
    drivers,
    weekdays,
    deliveredWithItems: orders.filter(order => order.status === 'delivered' && order.items?.length).length,
    deliveredCount: orders.filter(order => order.status === 'delivered').length,
  };
}

export function periodReport(state, user, mode, value) {
  if (!['day', 'week', 'month', 'year'].includes(mode)) fail('Ungültiger Zeitraum.');
  if (typeof value !== 'string' || !value) fail('Ungültiger Zeitraum.');
  const stats = periodStats(state, user, mode, value);
  const report = {
    range: stats.range,
    orders: stats.orders.length,
    wages: stats.wages,
    hours: stats.staff?.[0]?.hours || 0,
    totalEarnings: stats.staff?.[0]?.totalEarnings || 0,
    staff: user.role === 'chef' ? stats.staff : undefined,
  };
  if (user.role !== 'kitchen') {
    report.revenue = stats.revenue;
    report.cash = stats.cash;
    report.online = stats.online;
  }
  return report;
}

export function revenueTrend(state, user, mode, value) {
  if (user.role !== 'chef') fail('Chef access required', 403);
  const stats = periodStats(state, user, mode, value);
  return {
    range: stats.range,
    revenue: stats.revenue,
    cash: stats.cash,
    online: stats.online,
    wages: stats.wages,
    actual: stats.actual,
    profit: stats.profit,
    estimatedFood: stats.estimatedFood,
    estimatedFixed: stats.estimatedFixed,
    estimatedCommission: stats.estimatedCommission,
    byPlatform: stats.byPlatform,
    orders: stats.orders.map(order => ({id: order.id, createdAt: order.createdAt, amount: order.amount, payment: order.payment, status: order.status})),
  };
}

export function exportState(state, filterState, user) {
  const exported = filterState({...state, orders: state.orders.map(compactOrder)}, user);
  exported.orders = state.orders.map(order => compactOrder(order));
  exported.audit = (state.audit || []).slice(-50);
  return exported;
}

export {berlinDate};
