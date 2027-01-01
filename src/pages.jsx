import React, { useState, useEffect } from "react";
import {
  Plus,
  ArrowUpRight,
  Download,
  Camera,
  MapPin,
  Check,
  Clock,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import { api, Title, Panel, Form, Empty, Badge, roleName } from "./main";
import {payroll as calculatePayroll} from "../shared/payroll";
import { euro, day, sum, hours, formatHours } from "./finance";
import {StoreSettings, ReturnTripControls} from "./return-trip";
import {ShiftApprovals} from "./shift-corrections";
import {dailyEarnings,dayStart,shiftDate,revenueDate} from "../shared/daily-stats";
import { scanReceipt } from "./receipt-ocr";
import { summarizeItems } from "./order-items";
import {WinOrderSettings} from './order-queue';
import {OrderDetails, NavigationLinks} from './order-details';
import {winorderPlaceId} from '../shared/winorder-fields.js';
import {orderReference} from './customer-info';
import {ScheduleEditor, ShiftTemplateEditor} from './schedule-editor';
import {absenceNames, scheduleHours} from '../shared/schedule';
import {MonthlyPayroll, Expenses, Customers, TimeMonthChart, RevenueTrend, PlatformRevenues, KalkulationForm, PlatformBreakdown, inferPlatform} from './operations';
import {PLATFORMS} from '../shared/platforms';
import {ClockOut} from './workspace-access';
import {OrderTipEditor} from './driver-money';
import {driverLabel} from '../shared/order-view.js';
import {monthlyPayroll} from '../shared/accounting.js';
import {HomeShortcuts} from './everyday-tools';
const today = () => day(Date.now());
const person = (data, id) =>
  data.employees.find((e) => e.id === id)?.name || (id ? "Gelöschter Mitarbeiter" : "Nicht zugeordnet");
const auditNames = {
  clockIn:'Eingestempelt', clockOut:'Ausgestempelt', claimOrder:'Bestellung übernommen', delivered:'Zugestellt',
  addOrder:'Bestellung erfasst', cancelOrder:'Bestellung storniert', assignOrder:'Fahrer geändert',
  archiveEmployee:'Mitarbeiter archiviert', deleteEmployee:'Mitarbeiter entfernt', restoreEmployee:'Mitarbeiter wiederhergestellt',
  saveEmployee:'Mitarbeiter gespeichert', saveSchedule:'Dienstplan gespeichert', deleteSchedule:'Dienstplan gelöscht',
  copyWeek:'Vorwoche übernommen', saveSettings:'Einstellungen gespeichert', saveLocation:'Standort aktualisiert',
  masterLogin:'Chef-Zugang geöffnet', changeOwnPin:'Eigene PIN geändert', reviewImportedOrder:'Bestellangaben ergänzt',
  returnDeliveredOrder:'Zustellung zurückgeholt', recordSalaryPayment:'Gehalt ausgezahlt', undoDelivered:'Zustellung zurückgenommen',
  setKitchenReady:'Küchenstatus geändert', saveOrderTips:'Trinkgeld gespeichert',
};
const auditLabel = type => auditNames[type] || type || 'Aktion';
const auditDetails = (entry, data) => {
  if (entry.employeeRemoved || entry.type === 'deleteEmployee') return 'Ein Mitarbeiter wurde entfernt.';
  if (entry.type === 'masterLogin') return `${person(data, entry.employeeId)} → ${person(data, entry.targetId)}`;
  if (entry.type === 'changeOwnPin') return person(data, entry.employeeId);
  if (entry.performedBy) return `Chef ${person(data, entry.performedBy)} im Konto ${person(data, entry.employeeId)}`;
  const who = entry.employeeId ? person(data, entry.employeeId) : '';
  return who || '—';
};
const time = (d) =>
  d
    ? new Date(d).toLocaleTimeString("de-DE", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Berlin",
      })
    : "Offen";
const moneyField = (name, label, value = 0) => ({
  name,
  label,
  type: "number",
  min: 0,
  step: 0.01,
  value,
});
function download(name, text, type = "text/plain") {
  const u = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
function Table({ headers, rows }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <Empty />}
    </div>
  );
}
function ItemsEditor({ items, onChange }) {
  const update = (index, key, value) => onChange(items.map((item,i) => i === index ? {...item,[key]:value} : item));
  return <fieldset className="order-items"><legend>Artikel · optional</legend>
    <p className="muted">Stückpreis nach Rabatt. Artikelbeträge können wegen Lieferkosten vom Gesamtbetrag abweichen.</p>
    {items.map((item,index) => <div className="item-row" key={index}>
      <label>Artikel <input aria-label={`Artikel ${index + 1}`} value={item.name} required maxLength={120} onChange={e => update(index,"name",e.target.value)} /></label>
      <label>Menge <input aria-label={`Menge ${index + 1}`} type="number" min="1" max="1000" step="1" required value={item.quantity} onChange={e => update(index,"quantity",e.target.value)} /></label>
      <label>Stückpreis (€) <input aria-label={`Stückpreis ${index + 1}`} type="number" min="0" max="100000" step="0.01" required value={item.unitPrice} onChange={e => update(index,"unitPrice",e.target.value)} /></label>
      <button type="button" className="text-button" aria-label={`Artikel ${index + 1} entfernen`} onClick={() => onChange(items.filter((_,i) => i !== index))}>Entfernen</button>
    </div>)}
    <button type="button" className="secondary" disabled={items.length >= 100} onClick={() => onChange([...items,{name:"",quantity:1,unitPrice:""}])}>+ Artikel</button>
  </fieldset>;
}
const numericItems = items => items.map(item => ({...item,quantity:Number(item.quantity),unitPrice:Number(item.unitPrice)}));
export function Schedule({ user, data, act }) {
  const [offset, setOffset] = useState(0),
    [show, setShow] = useState(false),
    [editing, setEditing] = useState(null),
    [role, setRole] = useState("all"), [templatesOpen,setTemplatesOpen]=useState(false);
  let monday = new Date(today() + "T12:00:00Z");
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7) + offset * 7);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setUTCDate(d.getUTCDate() + i);
    return day(d);
  });
  const scheduled = data.schedule.filter(s => days.includes(s.date) && data.employees.find(e => e.id === s.employeeId && e.active !== false && !e.archived) && (role === "all" || data.employees.find(e => e.id === s.employeeId)?.role === role)).sort((a,b) => (a.start || '').localeCompare(b.start || ''));
  const cost = sum(scheduled, s=>scheduleHours(s)*(data.employees.find(e=>e.id===s.employeeId)?.hourlyRate || 0));
  return (
    <>
      <Title
        title="Stundenplan"
        subtitle="Küche und Fahrer getrennt planen. Schichten und freie Tage auf einen Blick."
      >
        {user.role === "chef" && (
          <button className="primary" onClick={() => {setEditing(null);setShow(!show);}}>
            <Plus size={18} />
            Schicht eintragen
          </button>
        )}
      </Title>
      <div className="toolbar">
        <div className="row">
          <button
            className="secondary"
            aria-label="Vorherige Woche"
            onClick={() => setOffset(offset - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <strong>
            {new Date(days[0]+'T12:00').toLocaleDateString('de-DE',{day:'numeric',month:'short'})} — {new Date(days[6]+'T12:00').toLocaleDateString('de-DE',{day:'numeric',month:'short',year:'numeric'})}
          </strong>
          <button
            className="secondary"
            aria-label="Nächste Woche"
            onClick={() => setOffset(offset + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <button className="secondary" onClick={() => setOffset(0)}>Diese Woche</button>
        {user.role !== "driver" && <label>Rolle <select aria-label="Planrolle" value={role} onChange={e => setRole(e.target.value)}><option value="all">Alle Rollen</option>{Object.entries(roleName).map(([value,label]) => <option value={value} key={value}>{label}</option>)}</select></label>}
        {user.role === "chef" && (
          <button
            className="secondary"
            onClick={() => {
              if (!confirm("Vorwoche in diese Woche übernehmen? Bestehende Einträge bleiben erhalten.")) return;
              act("copyWeek", { weekStart: days[0] }).catch(() => {});
            }}
          >
            Vorwoche übernehmen
          </button>
        )}
      </div>
      {user.role==='chef' && <div className="toolbar"><a className="secondary" href={'/api/schedule.pdf?weekStart='+days[0]+'&role='+role} download><Download size={17} />Woche als PDF</a><button className="secondary" onClick={()=>setTemplatesOpen(!templatesOpen)}>Schichtvorlagen bearbeiten</button></div>}
      {templatesOpen && <ShiftTemplateEditor data={data} act={act} onClose={()=>setTemplatesOpen(false)} />}
      {show && <ScheduleEditor key={editing?.id || `${editing?.date || days[0]}:${editing?.employeeId || 'new'}`} data={data} act={act} editing={editing || {date:days[0]}} onClose={()=>{setShow(false);setEditing(null);}} />}
      <p className="schedule-summary">{scheduled.length} Einträge · {formatHours(sum(scheduled,scheduleHours))} geplant{user.role==='chef' && ` · ${euro(cost)} geschätzte Lohnkosten`}</p>
      {(role==='all' ? (user.role==='driver'?['driver']:['kitchen','driver',...(scheduled.some(s=>data.employees.find(e=>e.id===s.employeeId)?.role==='chef')?['chef']:[])]) : [role]).map(group=>{
        const entries=scheduled.filter(s=>data.employees.find(e=>e.id===s.employeeId)?.role===group);
        return <Panel key={group} className={'schedule-department department-'+group} title={roleName[group]} subtitle={`${entries.length} Einträge · ${formatHours(sum(entries,scheduleHours))} geplant`}>
          <div className="week-grid">
            {days.map(d=><section className={'week-day '+(d===today()?'is-today':'')} key={d} aria-label={`${roleName[group]} ${d}`}>
              <header><span>{new Date(d+'T12:00').toLocaleDateString('de-DE',{weekday:'long'})}</span><strong>{new Date(d+'T12:00').toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit'})}{d===today()?' · Heute':''}</strong></header>
              {entries.filter(s=>s.date===d).map(s=><div className="schedule-shift" key={s.id}>
                <strong>{person(data,s.employeeId)}</strong>
                <span className="schedule-time">{absenceNames[s.kind] || `${s.start}–${s.end}${s.end<s.start?' (+1 Tag)':''}`}</span>
                {s.templateName && <small>{s.templateName}</small>}
                {user.role==='chef' && <button className="text-button" onClick={()=>{setEditing(s);setShow(true);}}>Bearbeiten</button>}
              </div>)}
              {!entries.some(s=>s.date===d) && <p className="muted">Keine Schicht</p>}
              {user.role==='chef' && <button className="text-button" aria-label={`${roleName[group]}: Schicht am ${d} hinzufügen`} onClick={()=>{setEditing({date:d,start:'17:00',end:'22:00',employeeId:data.employees.find(e=>e.active && e.role===group)?.id});setShow(true);}}>+ Schicht</button>}
            </section>)}
          </div>
        </Panel>;
      })}
    </>
  );
}
function Payroll(props) {return <MonthlyPayroll {...props} />;}
function OrderTable({ orders, data }) {
  return (
    <Table
      headers={[
        "Bestellung",
        "Adresse",
        "Fahrer",
        "Betrag",
        "Zahlung",
        "Plattform",
        "Status",
      ]}
      rows={orders.map((o) => [
        <span title={o.orderNumber}>{orderReference(o)}</span>,
        o.noAddress ? "Ohne Adresse · "+(o.postalCode ? "PLZ "+o.postalCode : "Pauschale") : <>{o.address}{o.source==='winorder' && <details><summary>Bestelldetails</summary><OrderDetails order={o} role="driver" /><div className="row navigation-actions"><NavigationLinks order={o} /></div></details>}</>,
        driverLabel(data.employees, o),
        euro(o.amount),
        o.payment === "cash" ? "Bar" : "Online",
        PLATFORMS.find(p => p.id === inferPlatform(o))?.label || "Sonstige",
        <Badge tone={o.status === "delivered" ? "green" : "orange"}>
          {o.status === "cancelled" ? "Storniert" : o.status === "delivered" ? o.completionSource === "clockOut" ? "Zugestellt · beim Ausstempeln" : "Zugestellt" : "Offen"}
        </Badge>,
      ])}
    />
  );
}
export function Management({ user, data, page, act, notify, onAccess }) {
  const [editing, setEditing] = useState(null),
    [show, setShow] = useState(false),
    [teamRole, setTeamRole] = useState("all"),
    [teamSearch,setTeamSearch]=useState(''),
    [timeView, setTimeView] = useState("day"),
    [date, setDate] = useState(today()),
    [accessTarget,setAccessTarget]=useState(null),[accessBusy,setAccessBusy]=useState(false),
    [shiftFees, setShiftFees] = useState({});
  useEffect(() => {
    setEditing(null);
    setShow(false);
    setAccessTarget(null);
  }, [page]);
  useEffect(() => {
    if (page !== "Zeiten") return;
    let alive = true;
    api("daily?date=" + date).then(result => { if (alive) setShiftFees(result.shiftFees || {}); }).catch(() => { if (alive) setShiftFees({}); });
    return () => { alive = false; };
  }, [page, date, data]);
  const titles = {
    Geld: ["Lohnabrechnung"], Team: ["Team verwalten"], Gebiete: ["Liefergebiete"],
    Kasse: ["Bargeld"], Zeiten: ["Arbeitszeiten"], Einstellungen: ["Einstellungen"],
    Finanzen: ["Kosten & Ausgaben"], Daten: ["Daten & Export"],
  };
  let body;
  const openNew = () => {
    setEditing(null);
    setShow(!show);
  };
  if (page === "Geld") body = <Payroll data={data} user={user} act={act} />;
  if (page === "Team")
    body = (
      <>
        <div className="toolbar">
          <label>Mitarbeiter suchen<input type="search" value={teamSearch} onChange={e=>setTeamSearch(e.target.value)} placeholder="Name oder Telefon" /></label>
          <label>Rolle <select aria-label="Teamrolle" value={teamRole} onChange={e => setTeamRole(e.target.value)}>
            <option value="all">Aktives Team</option><option value="archived">Archivierte Mitarbeiter</option>
            {Object.entries(roleName).map(([role, label]) => <option key={role} value={role}>{label} ({data.employees.filter(e => !e.archived && e.active !== false && e.role === role).length})</option>)}
          </select></label>
          <button className="primary" onClick={openNew}>
            <Plus size={17} />
            Mitarbeiter anlegen
          </button>
        </div>
        {show && (
          <Panel
            title={editing ? "Mitarbeiter bearbeiten" : "Neuer Mitarbeiter"}
          >
            <Form
              key={editing?.id || "new"}
              initial={editing || {}}
              fields={[
                { name: "name", label: "Name" },
                { name: "phone", label: "Telefon", type: "tel", required: false, maxLength: 40 },
                {
                  name: "role",
                  label: "Rolle",
                  options: [
                    { value: "chef", label: "Chef" },
                    { value: "kitchen", label: "Küche" },
                    { value: "driver", label: "Fahrer" },
                  ],
                },
                {
                  name: "pin",
                  label: editing
                    ? `Neue PIN (optional, ${"4–12"} Ziffern)`
                    : `${"4–12"}-stellige PIN`,
                  type: "password",
                  inputMode: "numeric",
                  pattern: "[0-9]{4,12}",
                  minLength: 4,
                  maxLength: 12,
                  required: !editing,
                },
                moneyField("hourlyRate", "Stundenlohn (€)", 14),
                {
                  name: "effectiveDate",
                  label: "Gültig ab",
                  type: "date",
                  value: today(),
                },
              ]}
              onSubmit={async (v) => {
                await act("saveEmployee", {
                  ...v,
                  id: editing?.id,
                  hourlyRate: Number(v.hourlyRate),
                });
                setShow(false);
              }}
            />
          </Panel>
        )}
        {accessTarget && <Panel title={`Chef-Zugang: ${accessTarget.name}`} subtitle="Mit deiner Chef-PIN bestätigen. Der Zugriff wird protokolliert.">
          <form className="account-form" onSubmit={async event=>{event.preventDefault();const pin=new FormData(event.currentTarget).get('pin');setAccessBusy(true);try{await api('login',{id:accessTarget.id,chefId:user.id,pin});await onAccess();}catch(error){notify(error.message);}finally{setAccessBusy(false);}}}>
            <label>Chef-PIN<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="current-password" required autoFocus /></label>
            <div className="row"><button className="primary" disabled={accessBusy}>Konto öffnen</button><button type="button" className="secondary" disabled={accessBusy} onClick={()=>setAccessTarget(null)}>Abbrechen</button></div>
          </form>
        </Panel>}
        <Panel title="Teamübersicht" subtitle="Archivieren pausiert das Konto. Entfernen löscht die Person und ihre Lohnabrechnung dauerhaft. Bestellungen und Umsatz bleiben erhalten.">
          <Table
            headers={["Name", "Rolle", "Telefon", "Stundenlohn", "Status", "Aktion"]}
            rows={data.employees.filter(e => (teamRole === "archived" ? e.archived : !e.archived && e.active !== false && (teamRole === "all" || e.role === teamRole)) && (e.name+' '+(e.phone || '')).toLocaleLowerCase('de-DE').includes(teamSearch.toLocaleLowerCase('de-DE'))).map((e) => [
              <strong>{e.name}</strong>,
              roleName[e.role],
              e.phone || "—",
              euro(e.hourlyRate),
              <Badge tone={e.active !== false ? "green" : ""}>
                {e.archived ? 'Archiviert' : e.active !== false ? "Aktiv" : "Pausiert"}
              </Badge>,
              <div className="row">
                {e.active && e.id!==user.id && <button className="text-button" onClick={()=>{setAccessTarget(e);setShow(false);window.scrollTo({top:0,behavior:'smooth'});}}>Konto öffnen</button>}
                <button
                  className="text-button"
                  onClick={() => {
                    setEditing(e);
                    setShow(true);
                  }}
                >
                  Bearbeiten
                </button>
                <button className="text-button" disabled={e.id===user.id} onClick={()=>{
                  if(e.archived)act('restoreEmployee',{id:e.id}).catch(()=>{});
                  else if(confirm(e.name+' archivieren? Das ist eine vorübergehende Pause. Die Person verschwindet aus Anmeldung, Dienstplan, Disposition, Filtern und der täglichen Teamliste. Lohnabrechnung bleibt gespeichert und kommt nach Wiederherstellen zurück.'))act('archiveEmployee',{id:e.id}).catch(()=>{});
                }}>{e.archived ? 'Wiederherstellen' : 'Archivieren'}</button>
                <button className="text-button" disabled={e.id===user.id} onClick={async ()=>{
                  if (!confirm(e.name+' endgültig entfernen? Das kann nicht rückgängig gemacht werden. Konto, PIN, Anmeldung, Telefon, Schichten, Dienstplan, Zeitkorrekturen, Tankbuch, Übergaben und die gesamte Lohnabrechnung dieser Person werden gelöscht. Bestellungen und Umsatz bleiben erhalten und erscheinen als „Gelöschter Mitarbeiter“.')) return;
                  try {
                    await act('deleteEmployee',{id:e.id});
                    if (editing?.id===e.id) { setEditing(null); setShow(false); }
                    if (accessTarget?.id===e.id) setAccessTarget(null);
                  } catch (error) { notify(error.message || 'Entfernen nicht möglich. Bitte zuerst die laufende Schicht und offene Lieferungen abschließen.'); }
                }}>{e.archived ? 'Endgültig löschen' : 'Entfernen'}</button>
              </div>,
            ])}
          />
        </Panel>
      </>
    );
  if (page === "Gebiete")
    body = (
      <>
        <div className="toolbar">
          <span>Datierte Lieferpauschalen</span>
          <button className="primary" onClick={openNew}>
            <Plus size={17} />
            Gebiet hinzufügen
          </button>
        </div>
        {show && (
          <Panel title="Liefergebiet">
            <Form
              key={editing?.id || "new"}
              initial={editing || {}}
              fields={[
                {
                  name: "postalCode",
                  label: "Postleitzahl",
                  pattern: "[0-9]{5}",
                },
                { name: "name", label: "Ortsteil" },
                moneyField("fee", "Liefergeld (€)", 1.5),
                {
                  name: "effectiveDate",
                  label: "Gültig ab",
                  type: "date",
                  value: today(),
                },
              ]}
              onSubmit={async (v) => {
                await act("saveZone", {
                  ...v,
                  id: editing?.id,
                  fee: Number(v.fee),
                });
                setShow(false);
              }}
            />
          </Panel>
        )}
        <Panel title="Liefergebiete">
          <Table
            headers={["PLZ", "Ortsteil", "Liefergeld", ""]}
            rows={data.zones.map((z) => [
              <strong>{z.postalCode}</strong>,
              z.name,
              euro(z.fee),
              <div className="row"><button className="text-button" onClick={()=>{setEditing(z);setShow(true);}}>Bearbeiten</button>
              <button className="text-button" onClick={()=>{if(confirm('Liefergebiet '+z.postalCode+' löschen? Bereits erfasste Liefergelder bleiben erhalten.'))act('deleteZone',{id:z.id}).catch(()=>{});}}>Löschen</button></div>,
            ])}
          />
        </Panel>
        <Panel
          title="Ohne Kundenadresse"
          subtitle="Die Pauschale gilt für Belege ohne Adresse und ohne PLZ."
        >
          <Form
            fields={[
              moneyField(
                "flatFee",
                "Pauschale (€)",
                data.settings.flatFee || 0,
              ),
            ]}
            onSubmit={(v) =>
              act("saveSettings", { flatFee: Number(v.flatFee) })
            }
          />
        </Panel>
      </>
    );
  if (page === "Einstellungen") body = <><WinOrderSettings data={data} /><StoreSettings data={data} act={act} notify={notify} /></>;
  if (page === "Finanzen")
    body = (<><Expenses data={data} act={act} />
      <PlatformRevenues data={data} act={act} />
      <Panel
        title="Kalkulationsgrundlagen"
        subtitle="Fixkosten als monatliche Gesamtsumme; Tagesanteil nach Kalendertagen. Provisionen gelten je Plattform und Bestellung."
      >
        <KalkulationForm settings={data.settings} act={act} />
      </Panel></>
    );
  if (page === "Kunden") body=<Customers data={data} act={act} />;
  if (page === "Zeiten") {
    const shifts = data.shifts.filter((s) => day(s.start) === date);
    body = (
      <>
        <div className="toolbar">
          <div className="segmented">
            <button className={timeView === "day" ? "selected" : ""} onClick={() => setTimeView("day")}>Schichten</button>
            <button className={timeView === "month" ? "selected" : ""} onClick={() => setTimeView("month")}>Mitarbeiter · Monat</button>
          </div>
          {timeView === "day" &&
          <input
            aria-label="Schichtdatum"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />}
        </div>
        <ShiftApprovals data={data} act={act} />
        {timeView === "month" ? <><TimeMonthChart data={data} /><Payroll data={data} user={user} act={act} /></> : <>
        <Panel title="Erfasste Arbeitszeit">
          <Table
            headers={[
              "Mitarbeiter",
              "Beginn",
              "Ende",
              "Arbeitszeit",
              "Verdienst",
              "Hinweis",
              "",
            ]}
            rows={shifts.map((s) => [
              person(data, s.employeeId),
              time(s.start),
              time(s.end),
              formatHours(hours(s)),
              euro(Math.round(hours(s) * Math.round(s.hourlyRate * 100)) / 100 + (shiftFees[s.id] || 0)),
              <Badge
                tone={
                  !s.end &&
                  hours(s) > Number(data.settings.longShiftHours || 10)
                    ? "orange"
                    : ""
                }
              >
                {!s.end && hours(s) > Number(data.settings.longShiftHours || 10)
                  ? "Lange offene Schicht"
                  : data.schedule.some(
                        (p) => p.employeeId === s.employeeId && p.date === date,
                      )
                    ? "Eingeteilt"
                    : "Nicht eingeteilt"}
              </Badge>,
              <button className="text-button" onClick={() => setEditing(s)}>
                Korrigieren
              </button>,
            ])}
          />
        </Panel>
        <div className="notice">Verdienst = Stundenlohn + Liefergeld zugestellter Bestellungen, vor Bargeldabzug. Offene Schichten sind vorläufig.</div>
        {editing && (
          <Panel title="Zeitkorrektur · wird protokolliert">
            <Form
              key={editing.id}
              fields={[
                {
                  name: "start",
                  label: "Beginn (Ortszeit dieses Geräts)",
                  type: "datetime-local",
                  value: localTime(editing.start),
                },
                {
                  name: "end",
                  label: "Ende (optional)",
                  type: "datetime-local",
                  value: editing.end ? localTime(editing.end) : "",
                  required: false,
                },
              ]}
              onSubmit={async (v) => {
                await act("updateShift", {
                  id: editing.id,
                  start: new Date(v.start).toISOString(),
                  end: v.end ? new Date(v.end).toISOString() : null,
                });
                setEditing(null);
              }}
            />
          </Panel>
        )}
        <Panel title="Änderungsprotokoll">
          <Table
            headers={["Zeit", "Aktion", "Details"]}
            rows={(data.audit || [])
              .slice(-15)
              .reverse()
              .map((a) => [
                new Date(a.at || a.createdAt).toLocaleString("de-DE"),
                auditLabel(a.type || a.action),
                auditDetails(a, data),
              ])}
          />
        </Panel>
        </>}
      </>
    );
  }
  if (page === "Daten")
    body = (
      <div className="settings-stack">
        <Panel
          title="Datenauszug herunterladen"
          subtitle="Sanitierter JSON-Auszug ohne PIN-Hashes. Enthält personenbezogene Daten, ist aber keine wiederherstellbare Systemsicherung."
        >
          <button
            className="secondary"
            onClick={async () => {
              try {
                download(
                  "jeffreys-app-export-" + today() + ".json",
                  JSON.stringify(await api("export"), null, 2),
                  "application/json",
                );
              } catch (e) {
                notify(e.message);
              }
            }}
          >
            <Download size={18} />
            JSON herunterladen
          </button>
        </Panel>
        <Panel
          title="Demo-Daten entfernen"
          subtitle="Markierte Beispieldaten entfernen. Für eine echte Wiederherstellung vorher die Server-Datendatei sichern."
        >
          <button
            className="secondary"
            onClick={() => {
              if (confirm("Markierte Demo-Daten wirklich entfernen?"))
                act("clearDemo").catch(() => {});
            }}
          >
            Demo-Daten entfernen
          </button>
        </Panel>
        <Panel
          title="Alles zurücksetzen"
          subtitle="Unwiderruflich. Für eine Wiederherstellung muss vorher die Server-Datendatei gesichert werden."
        >
          <button
            className="danger"
            onClick={() => {
              if (prompt("Zum Bestätigen RESET eingeben:") === "RESET")
                act("reset", { confirmation: "RESET" })
                  .then(() => location.reload())
                  .catch(() => {});
            }}
          >
            Alles zurücksetzen
          </button>
        </Panel>
        <div className="notice">
          Der JSON-Download ist ein lesbarer, sanitierter Auszug und kein Restore-Backup.
          Produktive Backups und Wiederherstellung werden auf dem Server gemäß
          DEPLOYMENT.md durchgeführt.
        </div>
      </div>
    );
  return (
    <>
      {page!=="Kunden" && <Title title={titles[page]?.[0] || page} subtitle={titles[page]?.[1]} />}
      {body}
    </>
  );
}
function localTime(d) {
  const date = new Date(d);
  return new Date(date - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function Driver({ user, data, page, act, notify, go }) {
  const [form, setForm] = useState(false),
    [receipt, setReceipt] = useState({}),
    [scan, setScan] = useState(null),
    [scanBusy, setScanBusy] = useState(false),
    [scanStatus, setScanStatus] = useState(''),
    [scanPhoto, setScanPhoto] = useState(''),
    [tick, setTick] = useState(0);
  useEffect(()=>()=>{if(scanPhoto)URL.revokeObjectURL(scanPhoto);},[scanPhoto]);
  const monthNow = day(Date.now()).slice(0,7);
  const self = data.employees.find(e => e.id === user.id);
  const personalPay = data.monthPayroll?.find(row => row.employeeId === user.id) || (self ? monthlyPayroll(self, data, monthNow) : {balance:0, retained:0});
  const active = data.shifts.find((s) => s.employeeId === user.id && !s.end);
  useEffect(() => {
    const t = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(t);
  }, []);
  const [receiptDay, setReceiptDay] = useState(() => revenueDate(Date.now()));
  const [pastReceipts, setPastReceipts] = useState(null);
  const orders = data.orders.filter((o) => o.employeeId === user.id && o.status !== "cancelled"),
    open = orders.filter((o) => o.status === "open"),
    todays = (receiptDay === revenueDate(Date.now()) ? orders : (pastReceipts || [])).filter((o) => revenueDate(o.createdAt) === receiptDay || revenueDate(o.deliveredAt || o.createdAt) === receiptDay);
  useEffect(() => {
    if (receiptDay === revenueDate(Date.now())) { setPastReceipts(null); return; }
    api('orders?day=' + receiptDay + '&limit=50').then(result => setPastReceipts(result.orders || [])).catch(() => setPastReceipts([]));
  }, [receiptDay]);
  const fields = [
    { name: "orderNumber", label: "Bestellnummer", required: false },
    { name: "address", label: "Straße & Hausnummer", required: false },
    {
      name: "postalCode",
      label: "PLZ (5 Ziffern)",
      required: false,
      pattern: "[0-9]{5}",
    },
    { name: "city", label: "Ort", value: "München", required: false },
    moneyField("amount", "Bestellbetrag ohne Trinkgeld (€)"),
    {
      name: "payment",
      label: "Zahlungsart",
      options: [
        { value: "", label: "Bitte wählen" },
        { value: "online", label: "Online bezahlt" },
        { value: "cash", label: "Bar" },
      ],
    },
    {
      name: "platform",
      label: "Plattform",
      required: false,
      options: [
        { value: "", label: "Automatisch / Sonstige" },
        ...PLATFORMS.map(p => ({ value: p.id, label: p.label })),
      ],
    },
    {
      name: "noAddress",
      label: "Adressart",
      options: [
        { value: "false", label: "Mit Kundenadresse" },
        { value: "true", label: "Ohne Adresse (PLZ, falls bekannt)" },
      ],
    },
  ];
  async function photo(file) {
    if (!file || scanBusy) return;
    if (file.size > 8 * 1024 * 1024) {
      notify("Bitte ein Foto kleiner als 8 MB wählen.");
      return;
    }
    setScanBusy(true);
    setScanStatus('Foto vorbereiten …');
    try {
      const r = await scanReceipt(file, setScanStatus, {resolveMaps:async url=>(await api('receipts/maps',{url})).address});
      setReceipt(r.draft || {});
      setScan(r);
      setScanPhoto(URL.createObjectURL(file));
      setForm(true);
      notify("Beleg auf deinem Gerät gelesen. Bitte jedes Feld mit dem Foto vergleichen.");
    } catch (e) {
      notify(e.message || 'Texterkennung fehlgeschlagen. Bitte Beleg manuell erfassen.');
    } finally {setScanBusy(false);setScanStatus('');}
  }
  return (
    <>
      {(user.role === "driver" || user.role === "chef") && (
        <Title
          title={
            page === "Schicht"
              ? (user.role === "chef" ? "Selbst ausliefern" : "Meine Schicht")
              : page === "Tour"
                ? "Meine Tour"
                : page === "Belege"
                  ? "Meine Belege"
                  : "Mein Verdienst"
          }
          subtitle={
            page === "Tour"
              ? `${open.length} offene Lieferungen`
              : undefined
          }
        />
      )}{" "}
      {user.role === "kitchen" && page === "Verdienst" && <Title title="Mein Verdienst" subtitle="Deine Arbeitszeit und dein Verdienst nach Monat." />}
      {page === "Schicht" && (
        <>
          <Panel
            title={
              active ? "Im Dienst" : "Schicht starten"
            }
            subtitle={
              active
                ? "Eingestempelt um " + time(active.start)
                : undefined
            }
          >
            <div className="shift-overview">
              <div className="shift-clock">
                {formatHours(active ? hours(active) : 0)}
                <span>Arbeitszeit</span>
              </div>
              {(user.role === "driver" || user.role === "kitchen" || user.role === "chef") && (
                <div className="shift-clock">
                  {euro(dailyEarnings(data, user.id, active ? day(active.start) : today()).totalEarnings)}
                  <span>{active ? 'Schichttag '+day(active.start) : 'Heute verdient'} · vor Bargeldabzug</span>
                  <small>Offen diesen Monat: {euro(personalPay.balance)} · Bargeld bei dir: {euro(personalPay.retained)}</small>
                </div>
              )}
              <ClockOut active={active} act={act} summary={active ? `Feierabend-Abrechnung\nZugestellt: ${orders.filter(o => o.status==='delivered' && o.shiftId===active.id).length}\nBar kassiert: ${euro(sum(orders.filter(o => o.shiftId===active.id && o.payment==='cash' && o.status==='delivered'), o => o.amount))}\nTrinkgeld: ${euro(sum(orders.filter(o => o.shiftId===active.id), o => (o.tipOnline||0)+(o.tipCash||0)))}\nOffene Lieferungen werden beim Ausstempeln als zugestellt markiert.` : ''} />
            </div>
          {user.role === "driver" && <details className="shift-help"><summary>Was passiert beim Ausstempeln?</summary><p>Offene Lieferungen werden als zugestellt markiert. Bargeld bleibt immer bei dir und wird automatisch von deiner Auszahlung abgezogen. Du musst nichts abgeben. Bei „Früher ausgestempelt?“ muss der Chef die frühere Uhrzeit freigeben.</p></details>}
          </Panel>
          {(user.role === "driver" || user.role === "chef") && (
            <div className="quick-actions">
              <button className="primary" onClick={() => setForm(!form)}>
                <Plus size={18} />
                Beleg manuell erfassen
              </button>
              <label className="secondary file-button">
                <Camera size={18} />
                {scanBusy ? 'Beleg wird gelesen …' : 'Beleg fotografieren'}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={scanBusy}
                  onChange={(e) => {photo(e.target.files[0]);e.target.value='';}}
                />
              </label>
            </div>
          )}
        </>
      )}
      {page==='Schicht' && go && <HomeShortcuts user={user} data={data} go={go} />}
      {page === "Belege" && (
        <div className="toolbar">
          <span>
            {`${euro(sum(todays, (o) => o.amount))} Gesamt · ${euro(
              sum(
                todays.filter((o) => o.payment === "cash"),
                (o) => o.amount,
              ),
            )} Bar`}
          </span>
          <div className="row">
            <label className="secondary file-button"><Camera size={17} />{scanBusy ? 'Beleg wird gelesen …' : 'Beleg fotografieren'}<input type="file" accept="image/*" capture="environment" disabled={scanBusy} onChange={e=>{photo(e.target.files[0]);e.target.value='';}} /></label>
            <button className="primary" onClick={() => setForm(!form)}><Plus size={17} />Beleg erfassen</button>
          </div>
        </div>
      )}
      {scanBusy && <div className="notice" role="status" aria-live="polite">{scanStatus} · Das Foto bleibt auf deinem Gerät.</div>}
      {page === "Belege" && (
        <Panel title="Deine Belege" subtitle="Der Umsatztag endet um 02:00 Uhr.">
          <div className="toolbar">
            <button className="secondary" onClick={() => setReceiptDay(revenueDate(Date.now()))}>Heute</button>
            <button className="secondary" onClick={() => setReceiptDay(shiftDate(revenueDate(Date.now()), -1))}>Gestern</button>
            <label>Datum<input type="date" value={receiptDay} max={revenueDate(Date.now())} onChange={event => event.target.value && setReceiptDay(event.target.value)} /></label>
          </div>
          <div className="receipt-cards">{todays.map(order => <article className="history-row" key={order.id}>
            <strong>Bestellung {orderReference(order)}</strong>
            <span>{order.noAddress ? 'Ohne Adresse' : order.address}</span>
            <span>{euro(order.amount)}</span>
            <span>{order.payment === 'cash' ? 'Bar' : 'Online'}</span>
            {order.source === 'winorder' && <details><summary>Bestelldetails</summary><OrderDetails order={order} role="driver" /></details>}
          </article>)}</div>
          {!todays.length && <Empty>Keine Belege an diesem Tag.</Empty>}
        </Panel>
      )}
      {page === "Tour" && (
        <>
          <div className="delivery-grid">
            {open.map((o, i) => {
              const addressMissing = !!(o.reviewIssues?.includes('Lieferadresse ergänzen') || winorderPlaceId(o.address) || !o.address?.trim() || !o.city?.trim());
              return (
              <Panel
                key={o.id}
                className="delivery-card"
                title={i + 1 + ". " + (addressMissing ? "Adresse unvollständig" : (o.address || "Ohne Adresse"))}
                subtitle={addressMissing ? "Adresse fehlt · bitte eintragen" : (o.postalCode + " " + (o.city || ""))}
                action={
                  <Badge tone={addressMissing || o.payment !== "online" ? "orange" : "green"}>
                    {addressMissing ? "Adresse fehlt" : o.payment === "cash" ? "Bar kassieren" : o.payment==='online' ? "Online bezahlt" : 'Zahlungsart ergänzen'}
                  </Badge>
                }
              >
                <div className="delivery-amount">
                  {o.amount===null ? 'Betrag fehlt' : euro(o.amount)}
                  <small>
                    <span title={o.orderNumber}>Bestellung {orderReference(o)}</span> · Liefergeld{" "}
                    {euro(o.deliveryFee)}
                  </small>
                </div>
                {addressMissing && <p className="notice">Die Lieferadresse fehlt. Bitte Straße, PLZ und Ort eintragen, bevor du zustellst.</p>}
                {o.kitchenReady && <p className="notice">Abholbereit</p>}
                <OrderTipEditor order={o} act={act} canEdit={user.role==='chef' || user.role==='driver'} chef={user.role==='chef'} />
                {o.source === 'winorder' && <OrderDetails order={o} role="driver" act={act} canCorrect />}
                <div className="row navigation-actions">
                  <NavigationLinks order={o} />
                </div>
                <div className="row delivery-complete">
                  <button
                    className="primary"
                    onClick={() => {
                      act("delivered", { id: o.id }).then(() => notify?.("Zugestellt. Innerhalb kurzer Zeit unter Tour rückgängig möglich.")).catch(() => {});
                    }}
                  >
                    <Check size={17} />
                    Zugestellt
                  </button>
                </div>
                {o.source === 'winorder' && <>
                  <details className="delivery-options"><summary>Weitere Optionen</summary><button className="text-button" onClick={() => act('releaseOrder',{id:o.id}).catch(() => {})}>Bestellung freigeben</button></details>
                </>}
              </Panel>
              );
            })}
          </div>
          {!open.length && <Empty>Alles zugestellt. Gute Fahrt zurück!</Empty>}
          {orders.filter(o => o.status==='delivered' && o.completionSource!=='clockOut' && o.deliveredAt && Date.now()-Date.parse(o.deliveredAt)<120000).map(o => <button key={o.id} className="secondary" onClick={() => act('undoDelivered',{id:o.id}).catch(()=>{})}>Zustellung {orderReference(o)} rückgängig</button>)}
          {(user.role === "driver" || user.role === "chef") && open.length === 0 && <ReturnTripControls user={user} data={data} act={act} notify={notify} />}
          <div className="toolbar">
            <span />
            <div className="row">
              <label className="secondary file-button"><Camera size={17} />{scanBusy ? 'Beleg wird gelesen …' : 'Beleg fotografieren'}<input type="file" accept="image/*" capture="environment" disabled={scanBusy} onChange={e=>{photo(e.target.files[0]);e.target.value='';}} /></label>
              <button className="primary" onClick={() => setForm(!form)}><Plus size={17} />Beleg erfassen</button>
            </div>
          </div>
        </>
      )}
      {form && (
        <Panel
          action={<button className="text-button" disabled={scanBusy} onClick={() => {setForm(false);setReceipt({});setScan(null);setScanPhoto('');}}>Abbrechen</button>}
          title="Beleg prüfen & übernehmen"
          subtitle="Keine automatische Buchung: Adresse, Betrag und Zahlungsart kontrollieren."
        >
          {scan && <div className="receipt-review">
            <p>{scan.format || "Beleg"} · {scan.addressSource === "qr" ? "Adresse aus Google-Maps-QR" : scan.draft.address ? "Adresse aus Belegtext" : "Adresse bitte ergänzen"}. Bitte Angaben prüfen.</p>
            {scan.mapsLink && <a className="secondary" href={scan.mapsLink} target="_blank" rel="noreferrer">QR-Adresse in Google Maps öffnen</a>}
            {scanPhoto && <details><summary>Originalbeleg anzeigen</summary><img className="receipt-preview" src={scanPhoto} alt="Originalbeleg zum Vergleichen" /></details>}
            {!!scan.warnings.length && <ul>{scan.warnings.map(message=><li key={message}>{message}</li>)}</ul>}
            <details><summary>Gelesenen Text anzeigen</summary><pre>{scan.text}</pre></details>
          </div>}
          <Form
            key={JSON.stringify(receipt)}
            initial={receipt}
            fields={fields}
            submit="Beleg übernehmen"
            onSubmit={async (v) => {
              await act("addOrder", {
                ...v,
                amount: Number(v.amount),
                noAddress: v.noAddress === "true",
              });
              setForm(false);
              setReceipt({});
              setScan(null);
              setScanPhoto('');
            }}
          />
        </Panel>
      )}
      {page === "Verdienst" && (
        <Payroll
          personal
          act={act}
          user={user}
          data={{
            ...data,
            employees: data.employees.filter((e) => e.id === user.id),
            shifts: data.shifts.filter(s => s.employeeId === user.id),
            orders: data.orders.filter(o => o.employeeId === user.id),
            handoffs: data.handoffs.filter(h => h.employeeId === user.id),
          }}
        />
      )}
    </>
  );
}
export function Analytics({ data, notify, act, user }) {
  const [period, setPeriod] = useState("week"),
    [offset, setOffset] = useState(0),
    [coach, setCoach] = useState(null),
    [busy, setBusy] = useState(false);
  const [itemOrder, setItemOrder] = useState(""), [items, setItems] = useState([]), [orderQuery, setOrderQuery] = useState(''), [orderHits, setOrderHits] = useState([]);
  const [report, setReport] = useState(null), [previous, setPrevious] = useState(null);
  const length = {day: 1, week: 7, month: 30, quarter: 90, year: 365}[period];
  const last=shiftDate(revenueDate(Date.now()),offset*length),first=shiftDate(last,1-length);
  const start=new Date(dayStart(first)),end=new Date(dayStart(shiftDate(last,1))-1);
  const prevFirst=shiftDate(first,-length), prevLast=shiftDate(first,-1);
  useEffect(() => {
    let alive = true;
    Promise.all([
      api('reports?from=' + first + '&to=' + shiftDate(last, 1)),
      api('reports?from=' + prevFirst + '&to=' + shiftDate(prevLast, 1)),
    ]).then(([current, prior]) => { if (alive) { setReport(current); setPrevious(prior); } }).catch(error => notify?.(error.message));
    return () => { alive = false; };
  }, [first, last, prevFirst, prevLast, data]);
  useEffect(() => {
    if (!orderQuery.trim()) { setOrderHits([]); return; }
    const timer = setTimeout(() => api('orders?q=' + encodeURIComponent(orderQuery.trim()) + '&limit=20').then(result => setOrderHits(result.orders || [])).catch(() => setOrderHits([])), 200);
    return () => clearTimeout(timer);
  }, [orderQuery]);
  const a = report ? {revenue: report.revenue, count: report.count, average: report.average, wages: report.wages, ratio: report.revenue ? report.wages / report.revenue * 100 : 0, profit: report.profit} : {revenue:0,count:0,average:0,wages:0,ratio:0,profit:0};
  const b = previous ? {revenue: previous.revenue, count: previous.count, average: previous.average, wages: previous.wages, ratio: previous.revenue ? previous.wages / previous.revenue * 100 : 0, profit: previous.profit} : a;
  const areas = report?.areas || {};
  const articles = report?.articles || [];
  return (
    <>
      <Title
        title="Analyse & Berichte"
        subtitle="Ein Zeitraum für Umsatz, Kosten und Vergleiche."
      />
      <div className="toolbar">
        <div className="segmented">
          {[
            ["day", "Heute"],
            ["week", "7 Tage"],
            ["month", "30 Tage"],
            ["quarter", "90 Tage"],
            ["year", "365 Tage"],
          ].map(([v, l]) => (
            <button
              key={v}
              className={period === v ? "selected" : ""}
              onClick={() => {
                setPeriod(v);
                setOffset(0);
              }}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="row">
          <button
            className="secondary"
            aria-label="Vorheriger Zeitraum"
            onClick={() => setOffset(offset - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          <span>
            {day(start)} — {day(end)}
          </span>
          <button
            className="secondary"
            aria-label="Nächster Zeitraum"
            disabled={offset === 0}
            onClick={() => setOffset(offset + 1)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <Panel title="Umsatz im gewählten Zeitraum" subtitle="Derselbe Zeitraum wie die Vergleiche darunter. Umsatztag 02:00 bis 02:00.">
        <div className="daily-stat-grid">{[['Umsatz', euro(a.revenue)], ['Bestellungen', a.count], ['Personal', euro(a.wages)], ['Gewinn (geschätzt)', euro(a.profit)]].map(([label, value]) => <div className="daily-stat" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
      </Panel>
      <Panel title="Umsatz nach Plattform" subtitle="Lieferando, Webseite, Uber Eats, Wolt sowie Vor Ort und Sonstige.">
        <PlatformBreakdown rows={report?.byPlatform || []} />
      </Panel>
      <Panel title="Im Vergleich zum vorherigen Zeitraum">
        <Table
          headers={["Kennzahl", "Aktuell", "Vorperiode", "Differenz"]}
          rows={[
            ["Umsatz", "revenue", euro],
            ["Bestellungen", "count", (n) => n],
            ["Ø Bestellwert", "average", euro],
            ["Personalquote", "ratio", (n) => n.toFixed(1) + " %"],
            ["Gewinn (geschätzt)", "profit", euro],
          ].map(([label, key, fmt]) => [
            label,
            <strong>{fmt(a[key])}</strong>,
            fmt(b[key]),
            fmt(a[key] - b[key]),
          ])}
        />
      </Panel>
      <Panel title="Verkaufte Artikel" subtitle={`${report?.deliveredWithItems || 0} von ${report?.deliveredCount || 0} zugestellten Bestellungen mit Artikeln · Nur erfasste Artikel im gewählten Zeitraum`}>
        <Table headers={["Artikel", "Anzahl", "Stückpreis", "Artikelumsatz"]} rows={articles.map(item => [item.name,item.quantity,item.minPrice === item.maxPrice ? euro(item.minPrice) : `${euro(item.minPrice)}–${euro(item.maxPrice)}`,euro(item.revenue)])} />
        <details className="article-capture"><summary>Artikel einer Bestellung erfassen oder korrigieren</summary>
          <form onSubmit={async e => {e.preventDefault();try {await act("saveOrderItems", {id:itemOrder,items:numericItems(items)});setItemOrder("");setItems([]);} catch {}}}>
            <label>Bestellung suchen<input aria-label="Bestellung suchen" value={orderQuery} onChange={e => setOrderQuery(e.target.value)} placeholder="Bestellnummer oder Adresse" /></label>
            {orderHits.map(order => <button type="button" className="text-button" key={order.id} onClick={() => {setItemOrder(order.id); setItems(order.items || []);}}>{order.orderNumber} · {order.address || 'Ohne Adresse'} · {driverLabel(data.employees, order)}</button>)}
            {itemOrder && <><ItemsEditor items={items} onChange={setItems} /><button className="primary">Artikel speichern</button></>}
          </form>
        </details>
      </Panel>
      <div className="two-column">
        <Panel title="Stärkste Liefergebiete">
          <Table
            headers={["PLZ", "Umsatz"]}
            rows={Object.entries(areas)
              .sort((a, b) => b[1] - a[1])
              .map(([p, v]) => [p, euro(v)])}
          />
        </Panel>
        <Panel title="Fahrer im Vergleich">
          <Table
            headers={["Fahrer", "Lieferungen", "Umsatz", "Ø Min."]}
            rows={(report?.drivers || []).map(driver => [
                  driver.name,
                  driver.deliveries,
                  euro(driver.revenue),
                  driver.averageMinutes == null ? "—" : driver.averageMinutes.toFixed(0),
                ])}
          />
        </Panel>
      </div>
      <Panel
        title="Umsatz nach Wochentag"
        subtitle="Alle erfassten Bestellungen im gewählten Zeitraum"
      >
        <Table
          headers={["Tag", "Umsatz"]}
          rows={(report?.weekdays || []).map(row => [row.name, euro(row.revenue)])}
        />
      </Panel>
      <Panel
        title="Dein KI-Umsatz-Coach"
        subtitle="Empfehlungen nur auf Basis vorhandener Daten. Dünne Daten bleiben dünne Daten."
        action={<Sparkles size={21} />}
      >
        <p className="muted">
          Serverseitiger KI-Zugang erforderlich. Beispielzahlen werden als Demo
          behandelt.
        </p>
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setCoach(
                await api("ai/coach", {
                  start: start.toISOString(),
                  end: end.toISOString(),
                }),
              );
            } catch (e) {
              notify(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Sparkles size={17} />
          {busy ? "Analysiert …" : "Empfehlungen erstellen"}
        </button>
        {coach && (
          <pre className="coach-result">
            {typeof coach === "string" ? coach : JSON.stringify(coach, null, 2)}
          </pre>
        )}
      </Panel>
    </>
  );
}
