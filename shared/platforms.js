import {revenueDate, shiftDate} from './daily-stats.js';

export const PLATFORMS = [
  {id: 'lieferando', label: 'Lieferando', commission: true},
  {id: 'website', label: 'Webseite', commission: true},
  {id: 'uber', label: 'Uber Eats', commission: true},
  {id: 'wolt', label: 'Wolt', commission: true},
  {id: 'instore', label: 'Vor Ort', commission: false},
  {id: 'other', label: 'Sonstige', commission: false},
];
export const COMMISSION_PLATFORMS = PLATFORMS.filter(platform => platform.commission);
export const PLATFORM_IDS = new Set(PLATFORMS.map(platform => platform.id));

const aliases = {
  lieferando: 'lieferando',
  website: 'website',
  webseite: 'website',
  uber: 'uber',
  ubereats: 'uber',
  'uber eats': 'uber',
  wolt: 'wolt',
  instore: 'instore',
  vorort: 'instore',
  'vor ort': 'instore',
  other: 'other',
  sonstige: 'other',
};

export function platformId(value) {
  if (typeof value !== 'string') return 'other';
  const key = value.trim().toLowerCase().replace(/[_-]+/g, ' ');
  return aliases[key] || aliases[key.replace(/\s+/g, '')] || 'other';
}

export function inferPlatform(order = {}) {
  try {
    if (typeof order?.platform === 'string' && PLATFORM_IDS.has(order.platform)) return order.platform;
    const text = [order?.platform, order?.paymentLabel, order?.format, order?.articleDescription, order?.source === 'winorder' ? 'winorder' : '']
      .filter(Boolean)
      .join(' ');
    if (/lieferando/i.test(text)) return 'lieferando';
    if (/uber\s*eats|ubereats/i.test(text)) return 'uber';
    if (/\bwolt\b/i.test(text)) return 'wolt';
    if (/webseite|website|online shop|eigener shop/i.test(text)) return 'website';
    if (order?.source === 'winorder') return 'website';
    if (order?.noAddress === true) return 'instore';
    return 'other';
  } catch {
    return 'other';
  }
}

const money = value => Math.round((Number(value) || 0) * 100) / 100;
const count = value => Math.max(0, Math.round(Number(value) || 0));

export function commissionSettings(settings = {}) {
  const stored = settings.platformCommissions && typeof settings.platformCommissions === 'object' ? settings.platformCommissions : {};
  return Object.fromEntries(COMMISSION_PLATFORMS.map(platform => {
    const row = stored[platform.id] || {};
    const percent = Number(row.percent);
    const perOrder = Number(row.perOrder);
    return [platform.id, {
      percent: Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0,
      perOrder: Number.isFinite(perOrder) ? Math.max(0, money(perOrder)) : 0,
    }];
  }));
}

export function platformCommission(revenue, orderCount, rates = {}) {
  const percent = Number(rates.percent) || 0;
  const perOrder = Number(rates.perOrder) || 0;
  return money(money(revenue) * percent / 100 + count(orderCount) * perOrder);
}

function emptyTotals() {
  return Object.fromEntries(PLATFORMS.map(platform => [platform.id, {revenueCents: 0, orderCount: 0}]));
}

export function platformBreakdown(data, range, orders = data.orders || []) {
  const rates = commissionSettings(data.settings);
  const days = new Map();
  for (let date = range.first; date < range.end; date = shiftDate(date, 1)) days.set(date, {manual: new Map(), orders: emptyTotals()});
  for (const entry of data.platformDays || []) {
    const bucket = days.get(entry.date);
    if (!bucket || !PLATFORM_IDS.has(entry.platform)) continue;
    bucket.manual.set(entry.platform, {
      revenueCents: Math.round((Number(entry.revenue) || 0) * 100),
      orderCount: count(entry.orderCount),
    });
  }
  for (const order of orders) {
    if (!['open', 'delivered', 'available'].includes(order.status)) continue;
    const date = revenueDate(order.createdAt);
    const bucket = days.get(date);
    if (!bucket) continue;
    const id = inferPlatform(order);
    bucket.orders[id].revenueCents += Math.round((Number(order.amount) || 0) * 100);
    bucket.orders[id].orderCount += 1;
  }
  const totals = emptyTotals();
  for (const bucket of days.values()) {
    for (const platform of PLATFORMS) {
      const source = bucket.manual.get(platform.id) || bucket.orders[platform.id];
      totals[platform.id].revenueCents += source.revenueCents;
      totals[platform.id].orderCount += source.orderCount;
    }
  }
  return PLATFORMS.map(platform => {
    const revenue = totals[platform.id].revenueCents / 100;
    const orderCount = totals[platform.id].orderCount;
    const commission = platform.commission ? platformCommission(revenue, orderCount, rates[platform.id]) : 0;
    return {id: platform.id, label: platform.label, revenue, orderCount, commission, rates: rates[platform.id] || {percent: 0, perOrder: 0}};
  });
}

export function estimatedPlatformCommission(data, range, orders, expenses = []) {
  if ((expenses || []).some(expense => expense.category === 'commission')) return 0;
  return money(platformBreakdown(data, range, orders).reduce((sum, row) => sum + row.commission, 0));
}
