import {randomBytes} from 'node:crypto';
import {winorderFields} from '../shared/winorder-fields.js';

export const DEMO_TEAM_CODE = '246810';

export function migrateState(state, {demo = false} = {}) {
  let changed = false;
  state.settings ??= {};
  if (!state.settings.teamAccessCode) {
    state.settings.teamAccessCode = demo ? DEMO_TEAM_CODE : randomBytes(4).toString('hex');
    changed = true;
  }
  const ids = new Set((state.employees || []).map(employee => employee.id));
  for (const order of state.orders || []) {
    if (order.employeeId && !ids.has(order.employeeId)) {
      order.employeeId = null;
      order.shiftId = null;
      order.driverRemoved = true;
      changed = true;
    }
    if (order.winorderDetails) {
      const fields = winorderFields(order.winorderDetails);
      if (!order.providerReference && fields.providerReference) {
        order.providerReference = fields.providerReference;
        changed = true;
      }
      if (!order.customerPhone && fields.customerPhone) {
        order.customerPhone = fields.customerPhone;
        changed = true;
      }
      if (!order.deliveryNotes && fields.deliveryNotes) {
        order.deliveryNotes = fields.deliveryNotes;
        changed = true;
      }
    }
  }
  for (const employee of state.employees || []) {
    if ((employee.archived || employee.active === false) && (employee.location || employee.returnTrip)) {
      delete employee.location;
      delete employee.returnTrip;
      changed = true;
    }
  }
  return changed;
}
