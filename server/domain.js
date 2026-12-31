import {driverColor, driverColors} from "../shared/return-trip.js";
import { payroll } from "../shared/payroll.js";
import { randomUUID } from "node:crypto";
import { safeEmployee, hashPin, seed } from "./store.js";
import {absenceNames} from '../shared/schedule.js';
import {monthlyPayroll} from '../shared/accounting.js';
import {berlinDate} from '../shared/daily-stats.js';
import {compactOrder, driverLabel, isOperationalOrder} from '../shared/order-view.js';
import {COMMISSION_PLATFORMS, PLATFORM_IDS, commissionSettings, inferPlatform} from '../shared/platforms.js';
export const cents = (value) => Math.round(value * 100);
const euros = (value) => Math.round(value) / 100;
export function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
const requireRole = (user, ...roles) => {
  if (!roles.includes(user.role)) fail("Not authorized for this action", 403);
};
const text = (value, label, max = 200) => {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    fail(`Invalid ${label}`);
  return value.trim();
};
const optionalText = (value, label, max) =>
  typeof value === 'string' && !value.trim() ? '' : text(value, label, max);
const number = (value, label, min = 0, max = 100000) => {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    fail(`Invalid ${label}`);
  return value;
};
const money = (value, label) => euros(cents(number(value, label)));
const orderItems = (items = []) => {
  if (!Array.isArray(items) || items.length > 100) fail("Invalid order items");
  return items.map(item => {
    if (!item || typeof item !== "object") fail("Invalid order item");
    const quantity = number(item.quantity, "item quantity", 1, 1000);
    if (!Number.isInteger(quantity)) fail("Item quantity must be an integer");
    return {name: text(item.name, "item name", 120), quantity, unitPrice: money(item.unitPrice, "item price")};
  });
};
const day = (value) => {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    fail("Invalid date");
  return value;
};
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const timestamp = (value) => {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    fail("Invalid ISO timestamp");
  return new Date(value).toISOString();
};
const time = (value) => {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    fail("Invalid time");
  return value;
};
const lookup = (list, id) => {
  const item = list.find((x) => x.id === id);
  if (!item) fail("Record not found", 404);
  return item;
};
const requirePlatform = (value) => {
  if (!PLATFORM_IDS.has(value)) fail("Ungültige Plattform.");
  return value;
};
const storedPlatform = (value, fallback) =>
  value === undefined || value === "" || !PLATFORM_IDS.has(value)
    ? inferPlatform(fallback)
    : value;
const parseCommissions = (value, previous) => {
  const next = commissionSettings({platformCommissions: previous});
  if (value === undefined) return next;
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("Ungültige Provisionen.");
  for (const platform of COMMISSION_PLATFORMS) {
    if (value[platform.id] === undefined) continue;
    const row = value[platform.id] || {};
    next[platform.id] = {
      percent: number(row.percent === undefined ? next[platform.id].percent : row.percent, "Provision", 0, 100),
      perOrder: money(row.perOrder === undefined ? next[platform.id].perOrder : row.perOrder, "Provision pro Bestellung"),
    };
  }
  return next;
};
const rate = (history, date, key, fallback) =>
  [...history]
    .filter((x) => x.effectiveDate <= date)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0]?.[key] ??
  fallback;
const deliveryFeeFor = (state, order, date) => {
  if (!order.postalCode) return order.noAddress ? (state.settings.flatFee ?? 0) : 0;
  const zone = state.zones.find(z => z.postalCode === order.postalCode);
  return zone ? rate(zone.feeHistory || [], date, 'fee', zone.fee) : 0;
};
const owned = (record, user) => {
  if (user.role !== "chef" && record.employeeId !== user.id)
    fail("Not your record", 403);
  return record;
};
const requireTipPermission = (user, payload) => {
  if (Object.hasOwn(payload, "tipOnline") || Object.hasOwn(payload, "tipCash")) requireRole(user, "chef");
};
const requireOrderAccounting = order => {
  if (order.source==='winorder' && (typeof order.amount!=='number' || !Number.isFinite(order.amount) || !['cash','online'].includes(order.payment)))
    fail('Bitte bei der Bestellung Betrag und Zahlungsart ergänzen. Die Angaben kannst du unter Tour selbst speichern.',409);
};
export { payroll } from "../shared/payroll.js";
export function locationsFor(state, user) {
  if (!user) return [];
  const located = (employee) => employee?.location
    ? {id: employee.id, location: employee.location, returnTrip: employee.returnTrip || null}
    : null;
  if (user.role === "chef") return (state.employees || []).map(located).filter(Boolean);
  if (user.role === "driver") {
    const own = located((state.employees || []).find(employee => employee.id === user.id));
    return own ? [own] : [];
  }
  if (user.role === "kitchen") {
    const onDuty = new Set((state.shifts || []).filter(shift => !shift.end).map(shift => shift.employeeId));
    return (state.employees || [])
      .filter(employee => employee.role === "driver" && employee.active && onDuty.has(employee.id))
      .map(located)
      .filter(Boolean);
  }
  return [];
}
const privateTask = (t) => t.visibility === "chef" || t.text?.startsWith("Kundenreaktivierung prüfen:");
export function filterState(state, user) {
  const s = structuredClone(state);
  // Previously held imports are immediately claimable too; no release step.
  for (const order of s.orders) if (order.source==='winorder' && order.status==='review') order.status='available';
  s.employees = s.employees.map(safeEmployee);
  // Personal fuel records never enter chef exports, business expenses or payroll.
  s.driverFuel = user.role === "driver" ? (s.driverFuel || []).filter(entry => entry.employeeId === user.id) : [];
  s.payroll = payroll(state);
  const monthNow = today().slice(0, 7);
  s.monthPayroll = state.employees
    .filter(employee => user.role === 'chef' || employee.id === user.id)
    .map(employee => ({employeeId: employee.id, ...monthlyPayroll(employee, state, monthNow)}));
  s.orderHistory = {total: s.orders.length, delivered: s.orders.filter(o => o.status === 'delivered').length};
  s.availableOrders = s.orders.filter(o => ['available', 'review'].includes(o.status)).map(compactOrder);
  if (user.role === 'kitchen') {
    s.availableOrders = s.availableOrders.map(order => ({
      ...order,
      items: (order.items || []).map(({unitPrice, ...item}) => item),
    }));
  }
  s.deliveryBoard = user.role==='chef' ? s.orders.filter(o=>o.source==='winorder' && (o.status==='open' || (o.status==='delivered' && o.deliveredAt && berlinDate(o.deliveredAt)===today())))
    .map(order => ({...compactOrder(order), driverName: driverLabel(state.employees, order)})) : [];
  s.orders = s.orders.filter(order => isOperationalOrder(order, state)).map(compactOrder);
  if (user.role === 'chef') s.audit = (s.audit || []).slice(-50);
  s.settings.routingConfigured = !!(s.settings.geoapifyApiKey || process.env.GEOAPIFY_API_KEY);
  delete s.settings.geoapifyApiKey;
  delete s.settings.googleMapsBrowserKey;
  s.settings.receiptMapsConfigured=!!(s.settings.googleMapsServerKey || process.env.GOOGLE_MAPS_SERVER_KEY);
  delete s.settings.googleMapsServerKey;
  delete s.settings.routingApiKey;
  delete s.settings.webPushVapid;
  s.shiftRequests = (s.shiftRequests || []).filter(r => user.role === "chef" || r.employeeId === user.id);
  s.expenses = (s.expenses || []).map(({attachment,...expense})=>({...expense,hasAttachment:!!attachment}));
  s.salaryPayments = s.salaryPayments || [];
  s.platformDays = s.platformDays || [];
  if (user.role === "chef") return s;
  s.audit = [];
  s.expenses = [];
  s.platformDays = [];
  s.salaryPayments = s.salaryPayments.filter(p=>p.employeeId===user.id);
  s.settings = { longShiftHours: s.settings.longShiftHours, store:s.settings.store, routingConfigured:s.settings.routingConfigured, receiptMapsConfigured:s.settings.receiptMapsConfigured };
  if (user.role === "driver") {
    s.employees = s.employees.filter((e) => e.id === user.id);
    for (const key of ["orders", "shifts", "schedule", "handoffs", "payroll"])
      s[key] = s[key].filter((x) => x.employeeId === user.id);
    s.tasks = [];
  } else {
    s.employees = s.employees.map(({ id, name, role, active, demo, hourlyRate, wageHistory, location, phone, returnTrip }) => ({
      id,
      name,
      role,
      active,
      demo,
      ...(id === user.id ? { hourlyRate, wageHistory, phone } : {}),
      ...(role === "driver" && active && s.shifts.some(shift => shift.employeeId === id && !shift.end) ? {location, returnTrip} : {}),
    }));
    s.shifts = s.shifts.map(({ id, employeeId, start, end, demo, hourlyRate }) => ({
      id,
      employeeId,
      start,
      end,
      demo,
      ...(employeeId === user.id ? {hourlyRate} : {}),
    }));
    s.orders = s.orders.map(
      ({ id, employeeId, orderNumber, status, createdAt, deliveredAt, completionSource, demo, shiftId, amount, payment, deliveryFee }) => ({
        id,
        employeeId,
        orderNumber,
        status,
        createdAt,
        deliveredAt,
        completionSource,
        demo,
        ...(employeeId === user.id ? {shiftId, amount, payment, deliveryFee} : {}),
      }),
    );
    s.tasks = s.tasks.filter((t) => !privateTask(t));
    s.handoffs = s.handoffs.filter(h => h.employeeId === user.id);
    s.zones = [];
    s.payroll = s.payroll.filter(p => p.employeeId === user.id);
  }
  return s;
}
function validateShiftRange(s, employeeId, shiftId, start, end) {
  if (Date.parse(start) > Date.now() || (end && (Date.parse(end) <= Date.parse(start) || Date.parse(end) > Date.now())))
    fail("Beginn und Ende müssen in der Vergangenheit liegen; Ende muss nach Beginn liegen.");
  const endMs = end ? Date.parse(end) : Infinity;
  if (s.shifts.some(x => x.id !== shiftId && x.employeeId === employeeId
    && Date.parse(x.start) < endMs && (x.end ? Date.parse(x.end) : Infinity) > Date.parse(start)))
    fail("Die vorgeschlagenen Zeiten überschneiden sich mit einer anderen Schicht.", 409);
}
function applyShiftCorrection(s, shift, start, end, now) {
  if (shift.end && !end) fail("Cannot reopen a closed shift; clock in for a new shift", 409);
  validateShiftRange(s, shift.employeeId, shift.id, start, end);
  if (!shift.end && end) {
    if (s.orders.some(o => o.shiftId === shift.id && o.status === "open"))
      fail("Deliver all open orders before closing shift", 409);
    delete lookup(s.employees, shift.employeeId).location;
    delete lookup(s.employees, shift.employeeId).returnTrip;
  }
  shift.start = start;
  shift.end = end;
}
export function action(s, user, p, { minPinLength = 4, returnTrip } = {}) {
  const validPin = (pin) => typeof pin === "string" && new RegExp(`^\\d{${minPinLength},12}$`).test(pin);
  if (!p || typeof p !== "object" || typeof p.type !== "string")
    fail("Action type required");
  const now = new Date().toISOString(),
    id = randomUUID();
  let result = null, auditDetails = {};
  const employee = () => lookup(s.employees, user.id);
  switch (p.type) {
    case "clockIn": {
      if (s.shifts.some((x) => x.employeeId === user.id && !x.end))
        fail("Already clocked in", 409);
      const e = employee();
      delete e.returnTrip;
      result = {
        id,
        employeeId: user.id,
        start: now,
        end: null,
        hourlyRate: rate(e.wageHistory, today(), "hourlyRate", e.hourlyRate),
        demo: false,
      };
      s.shifts.push(result);
      break;
    }
    case "clockOut": {
      const shift = s.shifts.find((x) => x.employeeId === user.id && !x.end);
      if (!shift) fail("No active shift", 409);
      const requestedEnd = p.end === undefined ? now : timestamp(p.end);
      const needsApproval = p.end !== undefined && user.role !== "chef";
      const end = needsApproval ? now : requestedEnd;
      validateShiftRange(s,user.id,shift.id,shift.start,requestedEnd);
      if (needsApproval && (s.shiftRequests || []).some(r=>r.shiftId===shift.id && r.status==="pending"))
        fail("Für diese Schicht wartet bereits eine Anfrage auf Freigabe.",409);
      validateShiftRange(s,user.id,shift.id,shift.start,end);
      if (s.orders.some(o=>o.shiftId===shift.id && o.status!=='cancelled' && Date.parse(o.deliveredAt || o.createdAt)>Date.parse(requestedEnd)))
        fail('Das Schichtende liegt vor einer erfassten Bestellung oder Zustellung. Bitte einen späteren Zeitpunkt wählen.',409);
      for (const order of s.orders.filter(o=>o.employeeId===user.id && o.status==='open')) requireOrderAccounting(order);
      for (const order of s.orders.filter(o => o.employeeId === user.id && o.status === "open")) {
        order.status = "delivered";
        order.deliveredAt = end;
        order.completionSource = "clockOut";
      }
      shift.end = end;
      shift.clockedOutAt = now;
      delete employee().location;
      delete employee().returnTrip;
      result = shift;
      if (needsApproval) {
        const request = {id,employeeId:user.id,shiftId:shift.id,start:shift.start,end:requestedEnd,
          originalStart:shift.start,originalEnd:end,kind:"earlyClockOut",
          reason:"Früher ausgestempelt",status:"pending",createdAt:now,demo:false};
        s.shiftRequests ??= [];
        s.shiftRequests.push(request);
        result = {...shift,pendingCorrectionId:request.id};
        auditDetails = {requestedEnd,shiftRequestId:request.id};
      }
      break;
    }
    case 'assignOrder': {
      requireRole(user,'chef');
      result=lookup(s.orders,p.id);
      if (!['open','delivered'].includes(result.status)) fail('Nur offene oder zugestellte Bestellungen können neu zugeordnet werden.',409);
      if (result.employeeId===p.employeeId) fail('Bitte einen anderen Fahrer wählen.',409);
      const driver=lookup(s.employees,p.employeeId);
      const shift=result.status==='delivered' ? lookup(s.shifts,p.shiftId) : s.shifts.find(x=>x.employeeId===driver.id && !x.end);
      if (!driver.active || driver.role!=='driver' || !shift || shift.employeeId!==driver.id) fail('Bitte einen aktiven Fahrer und eine zugehörige Schicht wählen.',409);
      if (result.status==='open' && s.handoffs.some(h=>h.shiftId===shift.id)) fail('Die Zielschicht gehört bereits zu einer Bargeldabrechnung.',409);
      if (result.status==='open' && s.handoffs.some(h=>h.shiftId===result.shiftId)) fail('Diese Bestellung gehört bereits zu einer Bargeldabrechnung.',409);
      auditDetails={previousEmployeeId:result.employeeId,previousShiftId:result.shiftId,previousDeliveredAt:result.deliveredAt};
      Object.assign(result,{employeeId:driver.id,shiftId:shift.id,assignedAt:now,assignedBy:user.id});
      break;
    }
    case 'recordSalaryPayment': {
      requireRole(user,'chef');
      const e=lookup(s.employees,p.employeeId), month=text(p.month,'Monat',7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month>today().slice(0,7)) fail('Ungültiger Abrechnungsmonat.');
      const requestId=text(p.requestId,'Zahlungs-ID',80);
      s.salaryPayments ??= [];
      const existing=s.salaryPayments.find(x=>x.requestId===requestId);
      if(existing) {
        if(existing.employeeId!==e.id || existing.month!==month || existing.amount!==p.amount || existing.method!==p.method)fail('Die Zahlungs-ID wurde bereits für eine andere Zahlung verwendet.',409);
        result=existing;break;
      }
      const amount=money(p.amount,'Auszahlungsbetrag');
      if(amount<=0 || amount>monthlyPayroll(e,s,month).balance) fail('Der Betrag muss positiv sein und darf den offenen Auszahlungsbetrag nicht übersteigen.',409);
      if(!['cash','transfer'].includes(p.method)) fail('Bitte die Zahlungsart wählen.');
      result={id,requestId,employeeId:e.id,month,amount,method:p.method,note:p.note ? text(p.note,'Notiz',500):'',createdAt:now,recordedBy:user.id,demo:false};
      s.salaryPayments.push(result);
      break;
    }
    case 'saveExpense': {
      requireRole(user,'chef');
      const existing=p.id ? lookup(s.expenses || [],p.id):null;
      if(!['food','fuel','commission','fixed','other'].includes(p.category)) fail('Ungültige Ausgabenkategorie.');
      let attachment=existing?.attachment;
      if(p.attachment!==undefined) {
        const a=p.attachment;
        if(a===null) attachment=undefined;
        else {
          if(!a || !['application/pdf','image/jpeg','image/png'].includes(a.type) || typeof a.data!=='string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(a.data) || Buffer.byteLength(a.data,'base64')>2*1024*1024) fail('Rechnung als PDF, JPG oder PNG mit maximal 2 MB hochladen.');
          attachment={name:text(a.name,'Dateiname',180),type:a.type,data:a.data};
        }
      }
      const date=day(p.date);
      if(date>today()) fail('Ausgaben dürfen nicht in der Zukunft liegen.');
      result={id:existing?.id || id,date,category:p.category,description:text(p.description,'Beschreibung',200),amount:money(p.amount,'Betrag'),attachment,createdAt:existing?.createdAt || now,updatedAt:now,demo:false};
      s.expenses ??= [];
      if(existing) Object.assign(existing,result);else s.expenses.push(result);
      result={...result,attachment:undefined,hasAttachment:!!attachment};
      break;
    }
    case 'archiveEmployee':
    case 'deleteEmployee': {
      requireRole(user,'chef');
      const e=lookup(s.employees,p.id);
      if(e.id===user.id) fail('Du kannst deinen eigenen Zugang nicht entfernen.');
      if(s.shifts.some(x=>x.employeeId===e.id && !x.end) || s.orders.some(x=>x.employeeId===e.id && x.status==='open')) fail('Bitte zuerst die laufende Schicht und offene Lieferungen abschließen.',409);
      if(e.role==='chef' && e.active && s.employees.filter(x=>x.role==='chef' && x.active).length<=1) fail('Mindestens ein aktiver Chef muss erhalten bleiben.');
      if (p.type === 'archiveEmployee') {
        e.active=false;e.archived=true;delete e.passkeys;delete e.pushSubscriptions;delete e.location;delete e.returnTrip;
        break;
      }
      s.employees = s.employees.filter(employee => employee.id !== e.id);
      for (const key of ['shifts', 'schedule', 'shiftRequests', 'handoffs', 'salaryPayments', 'driverFuel']) {
        s[key] = (s[key] || []).filter(row => row.employeeId !== e.id);
      }
      for (const order of s.orders) {
        if (order.employeeId === e.id) {
          order.employeeId = null;
          order.shiftId = null;
          order.driverRemoved = true;
        }
        for (const field of ['assignedBy', 'reviewedBy', 'cancelledBy']) {
          if (order[field] === e.id) delete order[field];
        }
      }
      for (const [rows, field] of [[s.salaryPayments, 'recordedBy'], [s.handoffs, 'confirmedBy'], [s.shiftRequests, 'reviewedBy']]) {
        for (const row of rows || []) if (row[field] === e.id) delete row[field];
      }
      for (const row of s.audit) {
        for (const field of ['employeeId', 'previousEmployeeId', 'performedBy', 'targetId']) {
          if (row[field] === e.id) row[field] = null;
        }
        if (row.details && typeof row.details === 'object') {
          for (const field of Object.keys(row.details)) if (row.details[field] === e.id || row.details[field] === e.name) delete row.details[field];
        }
      }
      auditDetails = {employeeRemoved: true};
      break;
    }
    case 'restoreEmployee':
      requireRole(user,'chef');
      Object.assign(lookup(s.employees,p.id),{active:true,archived:false});
      break;
    case 'deleteZone':
      requireRole(user,'chef');
      lookup(s.zones,p.id);
      s.zones=s.zones.filter(z=>z.id!==p.id);
      break;
    case "claimOrder": {
      requireRole(user, 'driver', 'chef');
      result = lookup(s.orders, p.id);
      if (!(result.status==='available' || (result.source==='winorder' && result.status==='review')) || result.employeeId) fail('Diese Bestellung wurde bereits übernommen oder abgeschlossen.', 409);
      if (result.reviewIssues?.length) fail('Bitte zuerst die fehlenden Angaben ergänzen.', 409);
      const driverId = user.role === 'chef' ? (p.employeeId ? text(p.employeeId, 'Fahrer') : user.id) : user.id;
      const driver = lookup(s.employees, driverId);
      const selfChef = user.role === 'chef' && driver.id === user.id && driver.role === 'chef';
      if (!driver.active || (driver.role !== 'driver' && !selfChef)) fail('Bitte einen aktiven Fahrer wählen.', 409);
      const shift = s.shifts.find(x => x.employeeId === driverId && !x.end);
      if (!shift) fail('Bitte zuerst einstempeln, um eine Bestellung zu übernehmen.', 409);
      Object.assign(result, {employeeId:driverId, shiftId:shift.id, status:'open', claimedAt:now,
        deliveryFee:deliveryFeeFor(s, result, today())});
      delete result.driverRemoved;
      break;
    }
    case "cancelOrder": {
      requireRole(user,"chef");
      result=lookup(s.orders,p.id);
      if (!['available','review','open','delivered'].includes(result.status)) fail('Diese Bestellung wurde bereits storniert.',409);
      const reason=text(p.reason,"Stornierungsgrund",1000);
      auditDetails={previousStatus:result.status,previousEmployeeId:result.employeeId,previousShiftId:result.shiftId};
      Object.assign(result,{status:"cancelled",cancelledAt:now,cancelledBy:user.id,cancellationReason:reason});
      break;
    }
    case "returnDeliveredOrder": {
      requireRole(user, 'chef');
      result = lookup(s.orders, p.id);
      if (result.status !== 'delivered') fail('Nur zugestellte Bestellungen können zurückgeholt werden.', 409);
      auditDetails = {previousEmployeeId:result.employeeId, previousShiftId:result.shiftId, previousDeliveredAt:result.deliveredAt};
      Object.assign(result, {employeeId:null, shiftId:null, status:'available', deliveredAt:null, deliveryFee:0});
      delete result.claimedAt;
      delete result.completionSource;
      delete result.assignedAt;
      delete result.assignedBy;
      break;
    }
    case "releaseOrder": {
      requireRole(user, 'driver', 'chef');
      result = owned(lookup(s.orders, p.id), user);
      if (result.source !== 'winorder' || result.status !== 'open') fail('Nur offene WinOrder-Lieferungen können zurückgegeben werden.', 409);
      Object.assign(result, {employeeId:null, shiftId:null, status:'available', deliveryFee:0});
      delete result.claimedAt;
      break;
    }
    case "reviewImportedOrder": {
      requireRole(user, 'chef', 'driver');
      requireTipPermission(user, p);
      result = lookup(s.orders, p.id);
      if (result.source !== 'winorder' || !['review','available','open'].includes(result.status)) fail('Diese Bestellung kann nicht mehr bearbeitet werden.', 409);
      if (user.role==='driver' && (result.status!=='open' || result.employeeId!==user.id)) fail('Nur selbst übernommene Bestellungen können ergänzt werden.',403);
      if (!['cash','online'].includes(p.payment)) fail('Bitte die Zahlungsart bestätigen.');
      const postalCode = text(p.postalCode, 'PLZ', 5);
      if (!/^\d{5}$/.test(postalCode)) fail('Bitte eine fünfstellige PLZ angeben.');
      const deliveryFee = result.employeeId && postalCode !== result.postalCode
        ? deliveryFeeFor(s, {postalCode}, berlinDate(result.claimedAt || now))
        : result.deliveryFee;
      Object.assign(result, {address:optionalText(p.address ?? result.address ?? '', 'Adresse'), postalCode,
        city:optionalText(p.city ?? result.city ?? '', 'Ort', 100), deliveryFee,
        amount:money(p.amount, 'Betrag'), payment:p.payment,
        platform: storedPlatform(p.platform, result),
        tipOnline:money(p.tipOnline ?? result.tipOnline ?? 0, 'Online-Trinkgeld'),
        tipCash:money(p.tipCash ?? result.tipCash ?? 0, 'Bar-Trinkgeld'), reviewIssues:[], status:result.employeeId ? 'open' : 'available', reviewedAt:now, reviewedBy:user.id});
      break;
    }
    case "addOrder": {
      requireRole(user, "driver", "chef");
      requireTipPermission(user, p);
      const employeeId =
        user.role === "chef" ? p.employeeId || user.id : user.id;
      const driver = lookup(s.employees, employeeId);
      if (!driver.active) fail("Employee inactive");
      const shift = s.shifts.find((x) => x.employeeId === employeeId && !x.end);
      if (!shift) fail("Clock in before adding orders", 409);
      if (!["cash", "online"].includes(p.payment)) fail("Invalid payment");
      if (p.noAddress !== undefined && typeof p.noAddress !== "boolean")
        fail("Invalid noAddress");
      const noAddress = p.noAddress === true;
      const postalCode = noAddress
        ? optionalText(p.postalCode ?? "", "postal code", 5)
        : text(p.postalCode, "postal code", 5);
      if (postalCode && !/^\d{5}$/.test(postalCode))
        fail("Postal code must be five digits");
      const orderNumber = text(p.orderNumber, "order number", 60);
      if (
        s.orders.some(
          (o) =>
            o.orderNumber === orderNumber &&
            o.createdAt.slice(0, 10) === now.slice(0, 10),
        )
      )
        fail("Order number already exists today", 409);
      result = {
        id,
        employeeId,
        shiftId: shift.id,
        address: noAddress ? "" : text(p.address, "address"),
        postalCode,
        city: noAddress ? "" : text(p.city, "city", 100),
        amount: money(p.amount, "amount"),
        payment: p.payment,
        orderNumber,
        status: "open",
        createdAt: now,
        deliveredAt: null,
        deliveryFee: deliveryFeeFor(s, {postalCode, noAddress}, today()),
        tipOnline: driver.role === "driver" ? money(p.tipOnline ?? 0, "Online-Trinkgeld") : 0,
        tipCash: driver.role === "driver" ? money(p.tipCash ?? 0, "Bar-Trinkgeld") : 0,
        items: orderItems(p.items),
        noAddress,
        platform: storedPlatform(p.platform, {...p, noAddress}),
        demo: false,
      };
      s.orders.push(result);
      break;
    }
    case "saveOrderPlatform": {
      requireRole(user, "chef");
      result = lookup(s.orders, p.id);
      result.platform = requirePlatform(p.platform);
      break;
    }
    case "savePlatformRevenue": {
      requireRole(user, "chef");
      const date = day(p.date);
      if (date > today()) fail("Umsätze dürfen nicht in der Zukunft liegen.");
      const platform = requirePlatform(p.platform);
      const orderCount = number(p.orderCount, "Bestellungen", 0, 100000);
      if (!Number.isInteger(orderCount)) fail("Bestellungen müssen eine ganze Zahl sein.");
      s.platformDays ??= [];
      const existing = s.platformDays.find(row => row.date === date && row.platform === platform);
      result = {id: existing?.id || id, date, platform, revenue: money(p.revenue, "Umsatz"), orderCount, updatedAt: now, demo: false};
      if (existing) Object.assign(existing, result);
      else s.platformDays.push(result);
      break;
    }
    case "deletePlatformRevenue": {
      requireRole(user, "chef");
      s.platformDays ??= [];
      lookup(s.platformDays, p.id);
      s.platformDays = s.platformDays.filter(row => row.id !== p.id);
      break;
    }
    case "saveOrderTips": {
      requireRole(user, "chef", "driver");
      result = owned(lookup(s.orders, p.id), user);
      if (!['open', 'delivered'].includes(result.status) || !s.employees.some(e => e.id === result.employeeId && (e.role === 'driver' || e.role === 'chef')))
        fail("Trinkgeld ist nur für zugeordnete Fahrerbestellungen möglich.", 409);
      const tipCash = money(p.tipCash ?? result.tipCash ?? 0, "Bar-Trinkgeld");
      const tipOnline = user.role === 'chef' ? money(p.tipOnline ?? result.tipOnline ?? 0, "Online-Trinkgeld") : (result.tipOnline || 0);
      Object.assign(result, {tipOnline, tipCash});
      break;
    }
    case "undoDelivered": {
      requireRole(user, "driver", "chef");
      result = owned(lookup(s.orders, p.id), user);
      if (result.status !== 'delivered' || result.completionSource === 'clockOut') fail('Diese Zustellung kann nicht zurückgenommen werden.', 409);
      if (!result.deliveredAt || Date.now() - Date.parse(result.deliveredAt) > 120000) fail('Die Zustellung kann nur kurz danach zurückgenommen werden.', 409);
      if (!s.shifts.some(shift => shift.id === result.shiftId && !shift.end)) fail('Die Schicht ist bereits beendet.', 409);
      result.status = 'open';
      result.deliveredAt = null;
      delete result.completionSource;
      break;
    }
    case "setKitchenReady": {
      requireRole(user, "kitchen", "chef");
      result = lookup(s.orders, p.id);
      if (!['available', 'review', 'open'].includes(result.status)) fail('Diese Bestellung ist nicht mehr in der Küche.', 409);
      result.kitchenReady = p.ready !== false;
      result.kitchenReadyAt = result.kitchenReady ? now : null;
      break;
    }
    case "saveDriverFuel": {
      requireRole(user, "driver");
      const existing = p.id ? lookup(s.driverFuel || [], p.id) : null;
      if (existing && existing.employeeId !== user.id) fail("Not your record", 403);
      const date = day(p.date);
      if (date > today()) fail("Bitte kein zukünftiges Tankdatum wählen.");
      const amount = money(p.amount, "Tankbetrag");
      if (amount <= 0) fail("Bitte einen Tankbetrag größer als 0 eingeben.");
      result = {id:existing?.id || id, employeeId:user.id, date, amount,
        liters:p.liters === undefined || p.liters === null ? null : number(p.liters, "Liter", 0.01, 1000),
        note:p.note ? text(p.note, "Notiz", 200) : "", createdAt:existing?.createdAt || now, updatedAt:now};
      s.driverFuel ??= [];
      if (existing) Object.assign(existing, result); else s.driverFuel.push(result);
      break;
    }
    case "deleteDriverFuel": {
      requireRole(user, "driver");
      result = lookup(s.driverFuel || [], p.id);
      if (result.employeeId !== user.id) fail("Not your record", 403);
      s.driverFuel = s.driverFuel.filter(entry => entry.id !== result.id);
      break;
    }
    case "saveOrderItems": {
      requireRole(user, "driver", "chef");
      result = owned(lookup(s.orders, p.id), user);
      result.items = orderItems(p.items);
      break;
    }
    case "delivered": {
      requireRole(user, "driver", "chef");
      result = owned(lookup(s.orders, p.id), user);
      if (!['open','delivered'].includes(result.status)) fail('Bitte die Bestellung zuerst einem Fahrer zuordnen.', 409);
      if (result.status !== "delivered") {
        requireOrderAccounting(result);
        result.status = "delivered";
        result.deliveredAt = now;
      }
      break;
    }
    case "addTask":
      requireRole(user, "kitchen", "chef");
      if (p.visibility === "chef") requireRole(user, "chef");
      result = {
        id,
        text: text(p.text, "task", 500),
        visibility: p.visibility === "chef" ? "chef" : "team",
        done: false,
        createdAt: now,
        demo: false,
      };
      s.tasks.push(result);
      break;
    case "toggleTask":
      requireRole(user, "kitchen", "chef");
      result = lookup(s.tasks, p.id);
      if (privateTask(result)) requireRole(user, "chef");
      result.done = !result.done;
      break;
    case "saveEmployee": {
      requireRole(user, "chef");
      const name = text(p.name, "name", 80);
      if (!["chef", "kitchen", "driver"].includes(p.role)) fail("Invalid role");
      const hourlyRate = money(p.hourlyRate, "hourly rate"),
        effectiveDate = day(p.effectiveDate || today());
      let existing = p.id ? lookup(s.employees, p.id) : null;
      const phone = p.phone === undefined ? existing?.phone || "" : p.phone === "" ? "" : text(p.phone, "phone", 40);
      if (phone && !/^[+\d\s()./-]+$/.test(phone)) fail("Invalid phone");
      if (
        existing?.role === "chef" &&
        p.role !== "chef" &&
        s.employees.filter((e) => e.role === "chef" && e.active).length === 1
      )
        fail("Keep at least one active chef");
      if (
        p.pin !== undefined &&
        p.pin !== "" &&
        !validPin(p.pin)
      )
        fail(`PIN must be ${minPinLength}–12 digits`);
      if (!existing && !validPin(p.pin))
        fail(`New employee needs a ${minPinLength}–12 digit PIN`);
      const wageHistory = [
        ...(existing?.wageHistory || []).filter(
          (w) => w.effectiveDate !== effectiveDate,
        ),
        { effectiveDate, hourlyRate },
      ].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
      result = {
        ...existing,
        id: existing?.id || id,
        name,
        phone,
        role: p.role,
        hourlyRate: rate(
          wageHistory,
          today(),
          "hourlyRate",
          existing?.hourlyRate || hourlyRate,
        ),
        active: existing?.active ?? true,
        wageHistory,
        demo: false,
        pinHash: p.pin ? hashPin(p.pin) : existing.pinHash,
      };
      if (existing) Object.assign(existing, result);
      else s.employees.push(result);
      result = safeEmployee(result);
      break;
    }
    case "deactivateEmployee": {
      requireRole(user, "chef");
      const e = lookup(s.employees, p.id);
      if (e.id === user.id) fail("Cannot deactivate yourself");
      if (
        s.shifts.some((x) => x.employeeId === e.id && !x.end) ||
        s.orders.some((x) => x.employeeId === e.id && x.status === "open")
      )
        fail("Employee has an active shift or open orders", 409);
      e.active = false;
      break;
    }
    case "saveZone": {
      requireRole(user, "chef");
      const postalCode = text(p.postalCode, "postal code", 5);
      if (!/^\d{5}$/.test(postalCode)) fail("Postal code must be five digits");
      if (s.zones.some((z) => z.postalCode === postalCode && z.id !== p.id))
        fail("Postal code already exists", 409);
      const fee = money(p.fee, "delivery fee"),
        effectiveDate = day(p.effectiveDate || today()),
        existing = p.id ? lookup(s.zones, p.id) : null;
      const feeHistory = [
        ...(existing?.feeHistory || []).filter(
          (f) => f.effectiveDate !== effectiveDate,
        ),
        { effectiveDate, fee },
      ];
      result = {
        id: existing?.id || id,
        postalCode,
        name: text(p.name, "zone name", 100),
        fee: rate(feeHistory, today(), "fee", existing?.fee || 0),
        effectiveDate,
        feeHistory,
        demo: false,
      };
      if (existing) Object.assign(existing, result);
      else s.zones.push(result);
      break;
    }
    case "saveSchedule": {
      requireRole(user, "chef");
      const e = lookup(s.employees, p.employeeId);
      if (!e.active) fail("Inactive employee");
      const date = day(p.date), kind = p.kind ?? 'shift';
      if (kind !== 'shift' && !Object.hasOwn(absenceNames,kind)) fail('Invalid schedule type');
      const start = kind === 'shift' ? time(p.start) : null;
      const end = kind === 'shift' ? time(p.end) : null;
      if (kind === 'shift' && start === end) fail("Shift cannot have zero duration");
      const atDate = s.schedule.find(
        (x) => x.employeeId === e.id && x.date === date,
      );
      const existing = p.id ? lookup(s.schedule, p.id) : atDate;
      if (p.id && atDate && atDate.id !== existing.id) fail("Employee already scheduled on this date", 409);
      result = {
        id: existing?.id || id,
        employeeId: e.id,
        date,
        start,
        end,
        kind,
        templateName:kind === 'shift' && p.templateName ? text(p.templateName,'Vorlagenname',60) : null,
        demo: false,
      };
      if (existing) Object.assign(existing, result);
      else s.schedule.push(result);
      break;
    }
    case "saveShiftTemplates": {
      requireRole(user,'chef');
      if (!Array.isArray(p.templates) || p.templates.length < 1 || p.templates.length > 12) fail('Bitte 1–12 Schichtvorlagen angeben.');
      const ids=new Set();
      s.settings.shiftTemplates=p.templates.map(template => {
        if (!template || typeof template !== 'object') fail('Invalid shift template');
        const templateId=text(template.id,'Vorlagen-ID',80), start=time(template.start), end=time(template.end);
        if (ids.has(templateId) || start === end) fail('Vorlagen benötigen eindeutige IDs und unterschiedliche Start- und Endzeiten.');
        ids.add(templateId);
        return {id:templateId,name:text(template.name,'Vorlagenname',60),start,end};
      });
      break;
    }
    case "deleteSchedule": {
      requireRole(user, "chef");
      result = lookup(s.schedule, p.id);
      s.schedule = s.schedule.filter(entry => entry.id !== result.id);
      break;
    }
    case "copyWeek": {
      requireRole(user, "chef");
      const start = Date.parse(day(p.weekStart)) - 7 * 86400000;
      const source = s.schedule.filter(
        (x) =>
          Date.parse(x.date) >= start &&
          Date.parse(x.date) < start + 7 * 86400000,
      );
      let copied = 0;
      for (const x of source.filter(x => s.employees.some(e => e.id === x.employeeId && e.active))) {
        const date = new Date(Date.parse(x.date) + 7 * 86400000)
          .toISOString()
          .slice(0, 10);
        if (
          !s.schedule.some(
            (y) => y.employeeId === x.employeeId && y.date === date,
          )
        )
          { s.schedule.push({ ...x, id: randomUUID(), date, demo: false }); copied++; }
      }
      result = { copied };
      break;
    }
    case "saveReceiptMapsKey":
      requireRole(user, "chef");
      s.settings.googleMapsServerKey = text(p.key, "Google Places API-Schlüssel", 1000);
      break;
    case "saveRoutingKey":
      requireRole(user, "chef");
      s.settings.geoapifyApiKey = text(p.key, "Geoapify API-Schlüssel", 1000);
      break;
    case "saveStoreLocation": {
      requireRole(user, "chef");
      s.settings.store = {address:text(p.address, "Ladenadresse", 400),
        latitude:number(p.latitude,"latitude",-90,90),longitude:number(p.longitude,"longitude",-180,180)};
      break;
    }
    case "startReturnTrip": {
      requireRole(user, "driver", "chef");
      const shift = s.shifts.find(x => x.employeeId === user.id && !x.end);
      if (!returnTrip || !shift || returnTrip.shiftId !== shift.id || Date.now()-Date.parse(returnTrip.startedAt)>30000) fail("Bitte einstempeln und die Rückfahrt erneut starten.",409);
      const store = s.settings.store;
      if (!store || store.address !== returnTrip.destination.address || store.latitude !== returnTrip.destination.latitude || store.longitude !== returnTrip.destination.longitude)
        fail("Die Ladenadresse wurde geändert. Bitte Rückfahrt erneut starten.",409);
      let color = employee().returnTrip?.color || driverColor(user.id);
      const used = new Set(s.employees.filter(e => e.id !== user.id && e.returnTrip).map(e => e.returnTrip.color));
      if (used.has(color)) color = driverColors.find(candidate => !used.has(candidate)) || color;
      let hue = 0;
      while (used.has(color)) color = `hsl(${(++hue*137.508)%360}, 75%, 38%)`;
      employee().returnTrip = {...returnTrip,color};
      result = employee().returnTrip;
      break;
    }
    case "finishReturnTrip":
    case "cancelReturnTrip":
      requireRole(user, "driver", "chef");
      delete employee().returnTrip;
      break;
    case "saveSettings":
      requireRole(user, "chef");
      s.settings = {
        ...s.settings,
        foodCostPercent: number(p.foodCostPercent === undefined ? s.settings.foodCostPercent : p.foodCostPercent, "food cost percent", 0, 100),
        flatFee: money(p.flatFee === undefined ? (s.settings.flatFee ?? 0) : p.flatFee, "flat fee"),
        fixedCosts: money(p.fixedCosts === undefined ? s.settings.fixedCosts : p.fixedCosts, "fixed costs"),
        longShiftHours: number(p.longShiftHours === undefined ? s.settings.longShiftHours : p.longShiftHours, "long shift threshold", 1, 24),
        platformCommissions: parseCommissions(p.platformCommissions, s.settings.platformCommissions),
        demo: false,
      };
      break;
    case "confirmHandoff": {
      requireRole(user, "chef");
      fail("Bargeld bleibt beim Fahrer und wird automatisch verrechnet. Bargeldübergaben sind deaktiviert.",410);
      break;
    }
    case "requestShiftCorrection": {
      requireRole(user, "driver", "kitchen");
      const shift = p.shiftId ? lookup(s.shifts, p.shiftId) : null;
      if (shift && shift.employeeId !== user.id) fail("Not your shift", 403);
      const start = timestamp(p.start), end = timestamp(p.end);
      validateShiftRange(s, user.id, shift?.id, start, end);
      if (shift && shift.start === start && shift.end === end) fail("Die Zeiten wurden nicht geändert.");
      s.shiftRequests ||= [];
      if (shift && s.shiftRequests.some(r => r.shiftId === shift.id && r.status === "pending"))
        fail("Für diese Schicht wartet bereits eine Anfrage auf Freigabe.", 409);
      if (!shift && s.shiftRequests.some(r => r.employeeId === user.id && !r.shiftId && r.status === "pending"
        && Date.parse(r.start) < Date.parse(end) && Date.parse(r.end) > Date.parse(start)))
        fail("Für diesen Zeitraum wartet bereits eine Anfrage auf Freigabe.", 409);
      result = {id, employeeId:user.id, shiftId:shift?.id || null, start, end,
        originalStart:shift?.start || null, originalEnd:shift?.end || null,
        reason:text(p.reason, "Begründung", 1000), status:"pending", createdAt:now, demo:false};
      s.shiftRequests.push(result);
      break;
    }
    case "reviewShiftCorrection": {
      requireRole(user, "chef");
      result = lookup(s.shiftRequests || [], p.id);
      if (result.status !== "pending") fail("Diese Anfrage wurde bereits entschieden.", 409);
      if (!["approved", "rejected"].includes(p.decision)) fail("Invalid decision");
      if (p.decision === "approved") {
        if (result.shiftId) {
          const shift = lookup(s.shifts, result.shiftId);
          if (shift.start !== result.originalStart || shift.end !== result.originalEnd)
            fail("Die Schicht wurde inzwischen geändert. Bitte ablehnen und eine neue Anfrage stellen lassen.", 409);
          if (result.kind==="earlyClockOut" && s.orders.some(o=>o.shiftId===shift.id && o.status!=="cancelled"
            && Date.parse(o.completionSource==="clockOut" && o.deliveredAt===result.originalEnd ? o.createdAt : o.deliveredAt || o.createdAt)>Date.parse(result.end)))
            fail('Das Schichtende liegt vor einer erfassten Bestellung oder Zustellung.',409);
          applyShiftCorrection(s, shift, result.start, result.end, now);
          if (result.kind==="earlyClockOut") for (const order of s.orders.filter(o=>o.shiftId===shift.id && o.status==="delivered" && o.completionSource==="clockOut" && o.deliveredAt===result.originalEnd))
            order.deliveredAt=result.end;
        } else {
          validateShiftRange(s, result.employeeId, null, result.start, result.end);
          const e = lookup(s.employees, result.employeeId);
          const date = new Intl.DateTimeFormat("en-CA", {timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(result.start));
          const shift = {id:randomUUID(),employeeId:e.id,start:result.start,end:result.end,
            hourlyRate:rate(e.wageHistory, date, "hourlyRate", e.hourlyRate),demo:false};
          s.shifts.push(shift);
          result.appliedShiftId = shift.id;
        }
      }
      result.status = p.decision;
      result.reviewedAt = now;
      result.reviewedBy = user.id;
      break;
    }
    case "updateShift": {
      requireRole(user, "chef");
      result = lookup(s.shifts, p.id);
      applyShiftCorrection(s, result, timestamp(p.start), p.end === null ? null : timestamp(p.end), now);
      break;
    }
    case "clearDemo": {
      requireRole(user, "chef");
      // Keep the whole cash ledger for mixed demo/real shifts; deleting only
      // demo orders would invalidate the real handoff's expected amount.
      const keep = new Set(s.shifts.filter(x => !x.demo).map(x => x.id));
      for (const x of [...s.orders, ...s.handoffs]) if (!x.demo) keep.add(x.shiftId);
      for (const x of s.shifts) if (keep.has(x.id)) x.demo = false;
      for (const x of [...s.orders, ...s.handoffs]) if (keep.has(x.shiftId)) x.demo = false;
      for (const key of [
        "orders",
        "shifts",
        "schedule",
        "tasks",
        "handoffs",
        "audit",
      ])
        s[key] = s[key].filter((x) => !x.demo);
      for (const e of s.employees) e.demo = false;
      for (const z of s.zones) z.demo = false;
      s.settings.demo = false;
      break;
    }
    case "reset":
      requireRole(user, "chef");
      if (p.confirmation !== "RESET") fail("Type RESET to confirm");
      Object.assign(s, seed());
      break;
    case "saveLocation": {
      requireRole(user, "driver", "chef");
      if (p.employeeId && p.employeeId !== user.id) fail("Not your location", 403);
      if (user.role === "driver" && !s.shifts.some(shift => shift.employeeId === user.id && !shift.end)) fail("Clock in before sharing location", 409);
      const capturedAt = p.capturedAt === undefined ? now : timestamp(p.capturedAt);
      if (Date.parse(now) - Date.parse(capturedAt) > 30000 || Date.parse(capturedAt) - Date.parse(now) > 30000) fail("GPS position is too old or in the future");
      employee().location = {
        latitude: number(p.latitude, "latitude", -90, 90),
        longitude: number(p.longitude, "longitude", -180, 180),
        updatedAt: now,
        capturedAt,
        ...(p.accuracy !== undefined ? {accuracy:number(p.accuracy, "GPS accuracy", 0, 1000000)} : {}),
      };
      break;
    }
    case "stopLocation":
      requireRole(user, "driver", "chef");
      if (p.employeeId && p.employeeId !== user.id) fail("Not your location", 403);
      delete employee().location;
      break;
    default:
      fail("Unknown action");
  }
  if (["saveLocation", "stopLocation", "saveDriverFuel", "deleteDriverFuel"].includes(p.type)) return result;
  s.audit.push({
    ...auditDetails,
    id: randomUUID(),
    type: p.type,
    employeeId: user.id,
    targetId: p.type === "deleteEmployee" ? null : result?.id || p.id || null,
    ...(p.type === "deleteEmployee" ? {employeeRemoved: true} : {}),
    createdAt: now,
    demo: false,
  });
  if (s.audit.length > 10000) s.audit = s.audit.slice(-10000);
  return result;
}
