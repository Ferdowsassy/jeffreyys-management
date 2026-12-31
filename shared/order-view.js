import {berlinDate, revenueDate} from './daily-stats.js';
import {winorderFields} from './winorder-fields.js';

export const DELETED_DRIVER = 'Gelöschter Mitarbeiter';
export const UNASSIGNED_DRIVER = 'Nicht zugeordnet';

export function driverLabel(employees, orderOrId) {
  const order = orderOrId && typeof orderOrId === 'object' ? orderOrId : null;
  const id = order ? order.employeeId : orderOrId;
  if (order?.driverRemoved) return DELETED_DRIVER;
  if (id) return employees?.find(employee => employee.id === id)?.name || DELETED_DRIVER;
  return UNASSIGNED_DRIVER;
}

export function compactOrder(order) {
  if (!order || typeof order !== 'object') return order;
  const fields = order.winorderDetails ? winorderFields(order.winorderDetails) : null;
  const {winorderDetails, ...rest} = order;
  return {
    ...rest,
    hasDetails: !!(winorderDetails || order.hasDetails),
    providerReference: order.providerReference || fields?.providerReference || '',
    customerPhone: order.customerPhone || fields?.customerPhone || '',
    deliveryNotes: order.deliveryNotes || fields?.deliveryNotes || rest.deliveryNotes || '',
  };
}

export function isOperationalOrder(order, state, now = Date.now()) {
  if (!order) return false;
  if (['available', 'review', 'open'].includes(order.status)) return true;
  const day = revenueDate(now);
  if (order.createdAt && revenueDate(order.createdAt) === day) return true;
  const stamp = order.deliveredAt || order.cancelledAt;
  if (stamp && revenueDate(stamp) === day) return true;
  const shift = order.shiftId ? (state.shifts || []).find(item => item.id === order.shiftId) : null;
  if (shift && !shift.end) return true;
  if (shift && berlinDate(shift.start) === berlinDate(now)) return true;
  return false;
}

export function orderSearchText(order) {
  return [order.orderNumber, order.providerReference, order.address, order.postalCode, order.city, order.customerName, order.customerPhone]
    .filter(Boolean).join(' ').toLocaleLowerCase('de-DE');
}
