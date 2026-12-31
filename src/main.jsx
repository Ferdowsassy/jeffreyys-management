import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  CalendarDays,
  Wallet,
  Fuel,
  ChartNoAxesCombined,
  Users,
  MapPin,
  ClipboardList,
  Settings,
  LogOut,
  ArrowUpRight,
  Plus,
  Menu,
  Clock,
  Truck,
  Receipt,
  ReceiptEuro,
  Contact,
  Database,
  ChefHat,
  ChevronRight,
  X,
  Check,
  Activity,
  Fingerprint,
} from "lucide-react";
import { euro, day, sum, hours } from "./finance";
import { Management, Driver, Schedule, Analytics } from "./pages";
import "./style.css";
import "./premium.css";
import {DriverFuel} from "./driver-money";
import {ShiftCorrections} from "./shift-corrections";
import { InstallApp } from "./install-app";
import { useDriverLocation } from "./location-sharing";
import {OrderQueue} from './order-queue';
import {optimisticClaim} from './claim-order';
import {AccountSettings,passkeyLogin} from './workspace-access';
import {periodStats} from '../shared/accounting';
import {PlatformBreakdown} from './operations';
import {revenueDate} from '../shared/daily-stats';
import {PageFinder,HomeShortcuts} from './everyday-tools';
const DailyStatistics = lazy(() => import("./daily-statistics"));
const LiveDriverMap = lazy(() => import("./driver-map"));

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', {updateViaCache:'none'})
      .catch(error => console.error('App installation support unavailable:', error));
  }, {once:true});
}
export async function api(path, body, options = {}) {
  const r = await fetch("/api/" + path, {
    credentials: "same-origin",
    signal: options.signal,
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await r.json();
  if (!r.ok)
    throw Object.assign(Error(data.error || data.message || "Verbindung fehlgeschlagen"), {status:r.status});
  return data;
}
export const APP_NAME = "Jeffrey's App";
export const roleName = { chef: "Chef", kitchen: "Küche", driver: "Fahrer" };
export function Brand({ large = false }) {
  return (
    <span className={"brand-lockup" + (large ? " large" : "")}>
      <img src="/logo.svg" alt="" width={large ? 52 : 36} height={large ? 52 : 36} />
      <span className="brand-name">{APP_NAME}</span>
    </span>
  );
}
export function Badge({ children, tone = "" }) {
  return <span className={"badge " + tone}>{children}</span>;
}
export function Empty({ children = "Hier ist noch nichts eingetragen." }) {
  return <div className="empty">{children}</div>;
}
export function Panel({ title, subtitle, action, children, className = "" }) {
  return (
    <section className={"panel " + className}>
      <header className="panel-header">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
export function Form({ fields, onSubmit, submit = "Speichern", initial = {}, children, disabled = false }) {
  const [busy, setBusy] = useState(false), [error,setError]=useState("");
  return (
    <form
      className="form-grid"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = e.currentTarget;
        const values = Object.fromEntries(new FormData(f));
        setBusy(true);setError('');
        try {
          await onSubmit(values);
        } catch(error) {
          setError(error.message || 'Speichern fehlgeschlagen. Bitte erneut versuchen.');
        } finally {
          setBusy(false);
        }
      }}
    >
      {fields.map((f) => (
        <label key={f.name}>
          {f.label}
          {f.options ? (
            <select
              name={f.name}
              aria-label={f.label}
              defaultValue={initial[f.name] ?? f.value ?? ""}
            >
              {f.options.map((o) => (
                <option key={o.value ?? o} value={o.value ?? o}>
                  {o.label ?? o}
                </option>
              ))}
            </select>
          ) : (
            <input
              name={f.name}
              type={f.type || "text"}
              defaultValue={initial[f.name] ?? f.value ?? ""}
              required={f.required !== false}
              min={f.min}
              max={f.max}
              step={f.step}
              inputMode={f.inputMode}
              minLength={f.minLength}
              maxLength={f.maxLength}
              pattern={f.pattern}
              placeholder={f.placeholder}
            />
          )}
        </label>
      ))}
      {children}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary" disabled={busy || disabled}>
        {busy ? "Wird gespeichert …" : submit}
      </button>
    </form>
  );
}
function Login({ onLogin, notify }) {
  const [people, setPeople] = useState([]),
    [peopleQuery,setPeopleQuery]=useState(""),
    [demoMode, setDemoMode] = useState(false),
    [selected, setSelected] = useState(null),
    [pin, setPin] = useState(""),
    [master,setMaster]=useState(false),[chefId,setChefId]=useState(""),
    [busy, setBusy] = useState(false),
    [needsTeamCode, setNeedsTeamCode] = useState(false),
    [peopleReady, setPeopleReady] = useState(false),
    [teamCode, setTeamCode] = useState("");
  const loadPeople = () => api("people")
    .then((d) => {
      setPeople(d.people);
      setDemoMode(d.demo === true);
      setNeedsTeamCode(false);
    })
    .catch((e) => {
      if (e.status === 401) setNeedsTeamCode(true);
      else notify(e.message);
    })
    .finally(() => setPeopleReady(true));
  useEffect(() => { loadPeople(); }, []);
  return (
    <div className="login">
      <div className="login-brand">
        <Brand large />
        <div className="login-copy">
          <span className="eyebrow">BURGER. TEAM. ZUSAMMEN.</span>
          <h1>
            Guter Service<br />
            beginnt hier.
          </h1>
          <p>
            Dein Arbeitsplatz für alles,
            <br />
            was hinter dem Tresen passiert.
          </p>
        </div>
        <div className="login-footer">
          MÜNCHEN <span>EST. FOR GOOD TIMES</span>
        </div>
      </div>
      <main className="login-main">
        <Badge tone="orange">TEAM WORKSPACE</Badge>
        <h2>
          {selected ? "Hi, " + selected.name + "." : "Schön, dass du da bist."}
        </h2>
        <p>
          {selected
            ? demoMode
              ? "Deine Demo-PIN, dann geht’s los."
              : "Deine PIN (4–12 Ziffern), dann geht’s los."
            : "Wähle deinen Namen, um loszulegen."}
        </p>
        {!peopleReady ? (
          <p role="status">Team wird geladen …</p>
        ) : needsTeamCode ? (
          <form className="team-code-form" onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            try {
              const data = await api("team-access", { code: teamCode.trim() });
              setPeople(data.people);
              setDemoMode(data.demo === true);
              setNeedsTeamCode(false);
            } catch (error) { notify(error.message); }
            finally { setBusy(false); }
          }}>
            <p>Dieses Gerät einmal mit dem Teamcode freischalten. Danach erscheinen die Namen nur auf freigeschalteten Geräten.</p>
            <label>Teamcode<input value={teamCode} onChange={event => setTeamCode(event.target.value)} autoComplete="off" required /></label>
            <button className="primary full" disabled={busy}>Gerät freischalten</button>
          </form>
        ) : !selected ? (
          <div className="people">
            <label className="people-search">Name finden<input type="search" value={peopleQuery} onChange={event=>setPeopleQuery(event.target.value)} placeholder="Deinen Namen eingeben …" autoComplete="off" /></label>
            {!people.some(person=>person.name.toLocaleLowerCase('de-DE').includes(peopleQuery.trim().toLocaleLowerCase('de-DE'))) && <p role="status">Kein Name gefunden. Suche zurücksetzen oder die Leitung fragen.</p>}
            {people.filter(person=>person.name.toLocaleLowerCase('de-DE').includes(peopleQuery.trim().toLocaleLowerCase('de-DE'))).map((p) => (
              <button key={p.id} onClick={() => setSelected(p)}>
                <span className="avatar">{p.name.slice(0, 2)}</span>
                <span>
                  <strong>{p.name}</strong>
                  <small>{roleName[p.role]}</small>
                </span>
                <ChevronRight size={18} />
              </button>
            ))}
          </div>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await api("login", { id: selected.id, pin, ...(master?{chefId:chefId || people.find(p=>p.role==='chef')?.id}:{}) });
                await onLogin();
              } catch (e) {
                notify(e.message);
                setPin("");
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="access-choice"><input type="checkbox" checked={master} onChange={e=>{setMaster(e.target.checked);setPin('');}} /> Chef-Zugang mit Master-PIN</label>
            {master && <><p>Chef-PIN eingeben. Der Zugriff auf {selected.name} wird protokolliert.</p><label>Chef-Konto<select value={chefId || people.find(p=>p.role==='chef')?.id || ''} onChange={e=>setChefId(e.target.value)}>{people.filter(p=>p.role==='chef').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></>}
            <label className="pin-label">
              {master?'Chef-PIN':'PIN'}
              <input
                autoFocus
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4,12}"
                maxLength={12}
                minLength={4}
                required
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                autoComplete="off"
              />
            </label>
            <button className="primary full" disabled={busy}>
              Anmelden <ArrowUpRight size={18} />
            </button>
            {!master && window.PublicKeyCredential && <button type="button" className="secondary full" disabled={busy} onClick={async()=>{
              setBusy(true);try{await passkeyLogin(selected.id);await onLogin();}catch(e){notify(e.name==='NotAllowedError'?'Anmeldung abgebrochen.':e.message);}finally{setBusy(false);}
            }}>Mit Face ID / Passkey anmelden</button>}
            <button
              type="button"
              className="text-button full"
              onClick={() => {
                setSelected(null);
                setMaster(false);
                setPin("");
              }}
            >
              Anderen Namen wählen
            </button>
          </form>
        )}
        <div className="login-note">
          {demoMode ? (
            <>
              Lokale Entwicklung · Demokonten
              <br />
              Alex 1234 · Samira 2345 · Leo 3456 · Mia 4567
              <br />
              Niemals mit echten Daten im Demo-Modus arbeiten.
            </>
          ) : (
            <>Geschützter Teamzugang · Zugangsdaten bei der Leitung erfragen.</>
          )}
        </div>
        <InstallApp />
      </main>
    </div>
  );
}
const navLabel={Plan:'Stundenplan',Geld:'Lohnabrechnung',Zeiten:'Arbeitszeiten',Tafel:'Küchenübersicht',Schicht:'Meine Schicht',Finanzen:'Kosten & Ausgaben',Daten:'Daten & Export',Gebiete:'Liefergebiete',Analyse:'Analyse & Berichte',Belege:'Meine Belege',Tour:'Meine Tour'};
const navGroup=label=>['Heute','Tafel','Schicht','Bestellungen','Tour','Belege','Aufgaben'].includes(label)?'TÄGLICHE ARBEIT':['Plan','Zeiten','Meine Arbeitszeiten','Team','Gebiete'].includes(label)?'TEAM & PLANUNG':['Geld','Verdienst','Mein Verdienst','Finanzen','Analyse','Statistik','Kunden','Mein Benzin'].includes(label)?'ZAHLEN & ÜBERSICHT':'EINSTELLUNGEN & KONTO';
const chefNav = [
  ["Heute", LayoutDashboard], ["Bestellungen", Truck], ["Schicht", Clock], ["Tour", MapPin], ["Aufgaben", ClipboardList],
  ["Plan", CalendarDays], ["Zeiten", Clock], ["Team", Users], ["Gebiete", MapPin],
  ["Geld", Wallet], ["Finanzen", ReceiptEuro], ["Analyse", ChartNoAxesCombined], ["Kunden", Contact],
  ["Einstellungen", Settings], ["Daten", Database],
];
function App() {
  const [user, setUser] = useState(null),
    [access,setAccess]=useState(null),
    [data, setData] = useState(null),
    [loading, setLoading] = useState(true),
    [page, setPage] = useState("Heute"),
    [toast, setToast] = useState(""),
    [mobile, setMobile] = useState(false),
    [connected, setConnected] = useState(false);
  const stateEpoch = useRef(0);
  const ignoreInvalidateUntil = useRef(0);
  const pendingInvalidate = useRef(0);
  const knownOrders = useRef(null);
  const notify = useCallback((s) => {
    setToast(s);
    setTimeout(() => setToast(""), 6500);
  }, []);
  const locationSharing = useDriverLocation({user, data, send:api, ready:!loading});
  const refresh = useCallback(async () => {
    const epoch = stateEpoch.current;
    const s = await api("session");
    if (epoch !== stateEpoch.current) return;
    setUser(s.user);
    setAccess(s.access || null);
    if (s.user) {
      const next = await api("state");
      if (epoch !== stateEpoch.current) return;
      setData(next);
    } else setData(null);
    setLoading(false);
  }, []);
  useEffect(() => {
    refresh().catch((e) => {
      notify(e.message);
      setLoading(false);
    });
  }, []);
  useEffect(() => {
    if (!user || !data) return;
    const count = (data.availableOrders || []).length;
    if (knownOrders.current !== null && count > knownOrders.current && (user.role === 'chef' || user.role === 'kitchen')) {
      try {
        const context = new AudioContext();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 880;
        gain.gain.value = 0.04;
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.18);
      } catch {}
    }
    knownOrders.current = count;
  }, [data?.availableOrders?.length, user?.role]);
  useEffect(() => {
    if (!user) return;
    const es = new EventSource("/api/events");
    es.onopen = () => setConnected(true);
    es.addEventListener("invalidate", () => {
      const wait = ignoreInvalidateUntil.current - Date.now();
      if (wait > 0) {
        clearTimeout(pendingInvalidate.current);
        pendingInvalidate.current = setTimeout(() => refresh().catch((e) => notify(e.message)), wait);
        return;
      }
      refresh().catch((e) => notify(e.message));
    });
    es.addEventListener("locations", (event) => {
      try {
        const payload = JSON.parse(event.data || "{}");
        const byId = new Map((payload.locations || []).map(item => [item.id, item]));
        setData(current => current ? {...current, employees: current.employees.map(employee => {
          const next = byId.get(employee.id);
          if (!next) {
            if (!employee.location) return employee;
            const {location, ...rest} = employee;
            return rest;
          }
          return {...employee, location: next.location, returnTrip: next.returnTrip || employee.returnTrip};
        })} : current);
      } catch {}
    });
    es.onerror = () => setConnected(false);
    const timer = setInterval(
      () => {
        const epoch = stateEpoch.current;
        api("state")
          .then((next) => { if (epoch === stateEpoch.current) setData(next); })
          .catch(() => setConnected(false));
      },
      20000,
    );
    return () => {
      es.close();
      clearInterval(timer);
      clearTimeout(pendingInvalidate.current);
    };
  }, [user?.id]);
  const act = async (type, payload = {}) => {
    const previous = data;
    stateEpoch.current += 1;
    ignoreInvalidateUntil.current = Date.now() + 1500;
    if (type === "claimOrder") setData(current => optimisticClaim(current, user, payload));
    try {
      const response = await api("action", { type, ...payload });
      if (type === "reset") {
        setUser(null); setData(null); setPage("Heute");
        return true;
      }
      setData(response.state);
      notify(type === "clockOut" && payload.end ? "Ausgestempelt. Die frühere Uhrzeit wartet auf Freigabe durch den Chef." : type === "claimOrder" ? "Bestellung übernommen." : "Gespeichert.");
      return true;
    } catch (e) {
      if (type === "claimOrder") {
        try { await refresh(); }
        catch { if (previous) setData(previous); }
      }
      notify(e.message);
      throw e;
    }
  };
  const go = (p) => {
    setPage(p);
    setMobile(false);
    window.scrollTo({top:0, behavior:'instant'});
  };
  if (loading)
    return (
      <div className="loading">
        {APP_NAME}<span>Workspace wird geladen …</span>
      </div>
    );
  if (!user)
    return (
      <>
        <Login
          onLogin={async () => {
            await refresh();
            setPage("Heute");
          }}
          notify={notify}
        />
        {toast && (
          <div className="toast" role="alert">
            {toast}
          </div>
        )}
      </>
    );
  if (!data) return <div className="loading">Daten werden geladen …</div>;
  const roleNav =
    user.role === "chef"
      ? chefNav
      : user.role === "kitchen"
        ? [
            ["Tafel", LayoutDashboard],
            ["Bestellungen", ClipboardList],
            ["Statistik", ChartNoAxesCombined],
            ["Plan", CalendarDays],
            ["Mein Verdienst", Wallet],
            ["Meine Arbeitszeiten", Clock],
            ["Aufgaben", ClipboardList],
          ]
        : [
            ["Schicht", Clock],
            ["Bestellungen", ClipboardList],
            ["Tour", Truck],
            ["Belege", Receipt],
            ["Plan", CalendarDays],
            ["Verdienst", Wallet],
            ["Mein Benzin", Fuel],
            ["Meine Arbeitszeiten", Clock],
            ["Statistik", ChartNoAxesCombined],
          ];
  const groups=['TÄGLICHE ARBEIT','TEAM & PLANUNG','ZAHLEN & ÜBERSICHT','EINSTELLUNGEN & KONTO'];
  const nav=[...roleNav,["Mein Zugang",Fingerprint]].sort((a,b)=>groups.indexOf(navGroup(a[0]))-groups.indexOf(navGroup(b[0])));
  const current = nav.some((n) => n[0] === page) ? page : nav[0][0];
  const pendingCorrections = (data.shiftRequests || []).filter(r => r.status === "pending").length;
  const demo =
    data.orders.some((o) => o.demo) || data.employees.some((e) => e.demo);
  return (
    <div className={'app role-'+user.role}>
      {mobile && <button className="sidebar-scrim" aria-label="Menü schließen" onClick={() => setMobile(false)} />}
      <aside id="workspace-navigation" className={mobile ? "sidebar open" : "sidebar"}>
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            go(nav[0][0]);
          }}
        >
          <Brand />
        </a>
        <div className="workspace-label">
          TEAM WORKSPACE <span>MÜNCHEN</span>
        </div>
        <nav>
          {nav.map(([label, Icon], i) => (
            <React.Fragment key={label}>
              {(i===0 || navGroup(nav[i-1][0])!==navGroup(label)) && <div className="nav-caption">{navGroup(label)}</div>}
              <button
                aria-label={navLabel[label] || label}
                aria-current={current === label ? "page" : undefined}
                className={current === label ? "nav-item active" : "nav-item"}
                onClick={() => go(label)}
              >
                <Icon size={19} />
                {navLabel[label] || label}
                {label === "Zeiten" && user.role === "chef" && pendingCorrections > 0 && <span className="nav-count">{pendingCorrections}</span>}
                {label === 'Bestellungen' && (data.availableOrders || []).length > 0 && <span className="nav-count">{data.availableOrders.length}</span>}
                {label === "Aufgaben" && (
                  <span className="nav-count">
                    {data.tasks.filter((t) => !t.done).length}
                  </span>
                )}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <InstallApp />
        <div className="sidebar-bottom">
          <span className="avatar orange">{user.name.slice(0, 2)}</span>
          <button className="account-shortcut" aria-label="Mein Zugang öffnen" onClick={()=>go('Mein Zugang')}>
            <strong>{user.name}</strong>
            <small>{roleName[user.role]} · Mein Zugang</small>
          </button>
          <button
            aria-label="Abmelden"
            className="icon-button"
            onClick={async () => {
              await api("logout", {});
              setUser(null);
              setData(null);
              try {
                const registration=await navigator.serviceWorker?.getRegistration();
                const subscription=await registration?.pushManager?.getSubscription();
                await subscription?.unsubscribe();
              } catch {}
            }}
          >
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="row">
            <button
              className="icon-button mobile-menu"
              aria-label="Menü"
              aria-expanded={mobile}
              aria-controls="workspace-navigation"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={22} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>{navLabel[current] || current}</strong>
          </div>
          <div className="row">
            <PageFinder nav={nav} labels={navLabel} go={go} />
            <span className={"connection " + (connected ? "" : "offline")}>
              <i />
              {connected ? "Live verbunden" : "Verbindung wird aufgebaut"}
            </span>
            <span className="top-date">
              {new Date().toLocaleDateString("de-DE", {
                day: "numeric",
                month: "long",
                timeZone: "Europe/Berlin",
              })}
            </span>
          </div>
        </header>
        <main className="content">
          {access && <div className="notice master-access" role="status"><div><strong>Chef-Zugang: {user.name}</strong><p>Angemeldet durch {access.chefName}. Änderungen gelten für dieses Konto und werden protokolliert.</p></div><button className="secondary" onClick={async()=>{try{await api('account/return',{});await refresh();go('Heute');}catch(error){notify(error.message);}}}>Zurück zum Chef-Konto</button></div>}
          {user.role === "chef" && pendingCorrections > 0 && current !== "Zeiten" && <div className="notice location-sharing compact-banner" role="status">
            <strong>{pendingCorrections} Zeitkorrektur-Anfrage(n)</strong>
            <button className="secondary" onClick={() => go("Zeiten")}>Prüfen</button>
          </div>}
          {user.role === "driver" && data.shifts.some(s => s.employeeId === user.id && !s.end) && <div className="notice location-sharing compact-banner">
            <strong>{locationSharing.tracking ? "Standort aktiv" : "Standort aus"}</strong>
            <span role="status">{locationSharing.status}</span>
            <button className="secondary" onClick={locationSharing.toggle}>{locationSharing.tracking ? "Standortfreigabe stoppen" : "Standortfreigabe aktivieren"}</button>
          </div>}
          {demo && (
            <div className="demo-strip">
              <span>
                <b>DEMO</b> Zum Ausprobieren. Alle Beispieldaten sind markiert.
              </span>
              <span>Kein Live-Betrieb</span>
            </div>
          )}
          {current==='Mein Zugang' ? <><Title title="Mein Zugang" subtitle={`Persönliche Anmeldung und Benachrichtigungen für ${user.name}.`} /><AccountSettings key={user.id} user={user} notify={notify} access={access} onChanged={refresh} /></> : current === 'Bestellungen' ? (
            <OrderQueue user={user} data={data} act={act} />
          ) : current === "Meine Arbeitszeiten" ? (
            <><Title title="Meine Arbeitszeiten" subtitle="Schichten prüfen und fehlende Zeiten melden." /><ShiftCorrections user={user} data={data} act={act} /></>
          ) : current === "Statistik" ? (
            <Suspense fallback={<p>Statistik wird geladen …</p>}><DailyStatistics user={user} data={data} /></Suspense>
          ) : current === "Heute" ? (
            <Dashboard user={user} data={data} go={go} act={act} />
          ) : current === "Tafel" ? (
            <>
              <Title
                title="Küchenübersicht"
              />
              <HomeShortcuts user={user} data={data} go={go} />
              <Driver
                user={user}
                data={data}
                act={act}
                page="Schicht"
                notify={notify}
              />
              <Drivers data={data} />
              <Tasks data={data} act={act} />
            </>
          ) : current === "Plan" ? (
            <Schedule user={user} data={data} act={act} />
          ) : current === "Analyse" ? (
            <Analytics data={data} notify={notify} act={act} user={user} />
          ) : current === "Aufgaben" ? (
            <>
              <Title
                title="Aufgaben"
              />
              <Tasks data={data} act={act} />
            </>
          ) : current === "Mein Benzin" && user.role === "driver" ? (
            <DriverFuel data={data} act={act} />
          ) : current === "Mein Verdienst" ? (
            <Driver user={user} data={data} page="Verdienst" act={act} notify={notify} />
          ) : user.role === "driver" || (user.role === "chef" && ["Schicht", "Tour", "Belege"].includes(current)) ? (
            <Driver
              user={user}
              go={go}
              data={data}
              page={current}
              act={act}
              notify={notify}
            />
          ) : (
            <Management
              onAccess={async()=>{await refresh();go('Heute');}}
              key={current}
              user={user}
              data={data}
              page={current}
              act={act}
              notify={notify}
            />
          )}
          <footer className="page-footer">
            <span>JEFFREY'S APP / TEAM WORKSPACE</span>
            <span>Mit Liebe gemacht. Für deinen Betrieb.</span>
          </footer>
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button aria-label="Schließen" onClick={() => setToast("")}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
export function Title({ title, subtitle, children }) {
  return (
    <div className="title-row">
      <div>
        <p className="eyebrow">JEFFREY’S BURGER · MÜNCHEN</p>
        <h1>{title}</h1>
        <p className="subtitle">{subtitle}</p>
      </div>
      {children}
    </div>
  );
}
export function Tasks({ data, act }) {
  const [text, setText] = useState("");
  const tasks = [...data.tasks].sort((a, b) => Number(a.done) - Number(b.done));
  return (
    <Panel
      title="Gemeinsam erledigen"
      subtitle={`${tasks.filter((t) => !t.done).length} offene Aufgaben`}
    >
      <div className="task-list">
        {tasks.slice(0, 12).map((t) => (
          <button
            className={"task " + (t.done ? "done" : "")}
            key={t.id}
            onClick={() => act("toggleTask", { id: t.id }).catch(() => {})}
          >
            <span className="checkbox">{t.done && <Check size={14} />}</span>
            <span>{t.text}</span>
            {t.done ? <Badge>Erledigt</Badge> : <span className="task-dot" />}
          </button>
        ))}
        {!tasks.length && <Empty>Alles erledigt. Starkes Team!</Empty>}
      </div>
      <form
        className="task-add"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await act("addTask", { text });
            setText("");
          } catch {}
        }}
      >
        <Plus size={18} />
        <input
          aria-label="Neue Aufgabe"
          placeholder="Neue Aufgabe für das Team …"
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          maxLength={250}
        />
        <button type="submit" className="text-button">
          Hinzufügen
        </button>
      </form>
    </Panel>
  );
}
export function Drivers({ data }) {
  const drivers = data.employees.filter(e => e.role === "driver" && e.active !== false && !e.archived);
  return (
    <Panel
      title="Dein Team unterwegs"
      subtitle="Fahrerstatus in Echtzeit"
      action={<Badge tone="green">LIVE</Badge>}
    >
      <div className="driver-list">
        {drivers
          .map((e) => {
            const active = data.shifts.find(
                (s) => s.employeeId === e.id && !s.end,
              ),
              orders = data.orders.filter(
                (o) => o.employeeId === e.id && o.status === "open",
              );
            const delivered = data.orders.filter(o => o.employeeId === e.id && o.status === "delivered" && o.deliveredAt && o.completionSource !== "clockOut" && day(o.createdAt) === day(Date.now()));
            const minutes = delivered.length ? sum(delivered, o => Math.max(0, (Date.parse(o.deliveredAt) - Date.parse(o.createdAt)) / 60000)) / delivered.length : null;
            return (
              <div className="driver-row" key={e.id}>
                <span className="avatar">{e.name.slice(0, 2)}</span>
                <div className="grow">
                  <strong>{e.name}</strong>
                  <small>
                    {active
                      ? orders.length + " offene Lieferungen"
                      : "Nächste Pause? Verdient."}
                  </small>
                  <small>{minutes === null ? "Noch keine Lieferzeit heute" : `Ø ${minutes.toFixed(1)} Min. je Bestellung · ${delivered.length} zugestellt heute`}</small>
                </div>
                <Badge tone={active ? "green" : ""}>
                  {active ? "Im Dienst" : "Nicht im Dienst"}
                </Badge>
              </div>
            );
          })}
      </div>
      <div className="driver-map">
        <Suspense fallback={<p>Karte wird geladen …</p>}><LiveDriverMap drivers={drivers.filter(e => data.shifts.some(s => s.employeeId === e.id && !s.end))} store={data.settings.store} /></Suspense>
      </div>
      <div className="panel-foot">
        Lieferzeit: von Erfassung bis bestätigter Zustellung, inklusive Wartezeit. Automatisch beim Ausstempeln geschlossene Lieferungen sind ausgenommen. Die Karte zeigt freiwillig geteilte GPS-Standorte und geschätzte Rückfahrten. Rückfahrten sind keine Live-Ortung.
      </div>
    </Panel>
  );
}
function Dashboard({ user, data, go, act }) {
  const today = revenueDate(Date.now()), summary=periodStats(data,{role:'chef'},'day',today),
    orders=summary.orders,revenue=summary.revenue,cash=summary.cash,wages=summary.wages,
    food=summary.estimatedFood,fixed=summary.estimatedFixed,profit=summary.profit,
    ratio=revenue?wages/revenue*100:0;
  const buckets = Array.from({ length: 15 }, (_, i) => ({
    h: (i + 11) % 24,
    total: sum(
      orders.filter(
        (o) =>
          Number(
            new Intl.DateTimeFormat("en-GB", {
              hour: "numeric",
              hourCycle: "h23",
              timeZone: "Europe/Berlin",
            }).format(new Date(o.createdAt)),
          ) ===
          (i + 11) % 24,
      ),
      (o) => o.amount,
    ),
  }));
  const max = Math.max(...buckets.map((b) => b.total), 1);
  return (
    <>
      <Title
        title="Heute im Überblick"
        subtitle={new Date(today+"T12:00:00Z").toLocaleDateString("de-DE", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Europe/Berlin",
        })}
      >
        <button className="secondary" onClick={() => go("Analyse")}>
          Zur Analyse <ArrowUpRight size={17} />
        </button>
      </Title>
      <div className="metrics">
        <div className="metric featured">
          <span>
            Umsatz heute <Activity size={17} />
          </span>
          <strong>{euro(revenue)}</strong>
          <small>Aus {orders.length} erfassten Bestellungen{(summary.byPlatform || []).reduce((n,row)=>n+row.revenue,0) !== revenue ? ` · Plattformumsatz ${euro((summary.byPlatform || []).reduce((n,row)=>n+row.revenue,0))}` : ''}</small>
        </div>
        <div className="metric">
          <span>
            Bestellungen <Receipt size={17} />
          </span>
          <strong>
            {orders.length}
            <em>Bestellungen</em>
          </strong>
          <small>
            {orders.filter((o) => o.status === "open").length} noch unterwegs
          </small>
        </div>
        <div className="metric">
          <span>
            Ø Bestellwert <Wallet size={17} />
          </span>
          <strong>{euro(orders.length ? revenue / orders.length : 0)}</strong>
          <small>Pro erfasstem Beleg</small>
        </div>
        <div className="metric">
          <span>
            {fixed ? "Geschätzter Gewinn" : "Deckungsbeitrag"}{" "}
            <ChartNoAxesCombined size={17} />
          </span>
          <strong>{euro(profit)}</strong>
          <small>
            {fixed ? "Nach hinterlegten Kosten" : "Noch ohne Fixkosten"}
          </small>
        </div>
      </div>
      <HomeShortcuts user={user} data={data} go={go} />
      <div className="dashboard-grid">
        <Panel
          title="So läuft dein Tag"
          subtitle="Umsatztag bis 02:00 am Folgetag · Berlin"
          action={<Badge>Heute</Badge>}
        >
          <div className="chart-head">
            <strong>{euro(revenue)}</strong>
            <span>
              <i className="legend-dot" /> Umsatz in €
            </span>
          </div>
          <div className="bar-chart">
            {buckets.map((b) => (
              <div className="bar-slot" key={b.h}>
                <span className="bar-value">
                  {b.total ? euro(b.total) : ""}
                </span>
                <div
                  title={`${b.h} Uhr: ${euro(b.total)}`}
                  className="bar"
                  style={{ height: Math.max(2, (b.total / max) * 145) }}
                />
                <span className="bar-label">{b.h<2?String(b.h).padStart(2,'0')+' (+1)':b.h}</span>
              </div>
            ))}
          </div>
          <div className="payment-split">
            <div>
              <span>
                Bar <b>{euro(cash)}</b>
              </span>
              <span>
                Online <b>{euro(revenue - cash)}</b>
              </span>
            </div>
            <div className="split-track">
              <i
                style={{ width: (revenue ? (cash / revenue) * 100 : 0) + "%" }}
              />
            </div>
          </div>
        </Panel>
        <Panel
          title="Was heute übrig bleibt"
          subtitle="Deine Kosten, transparent aufgeschlüsselt"
        >
          <div className="cost-lines">
            <div>
              <span>Umsatz</span>
              <b>{euro(revenue)}</b>
            </div>
            <div>
              <span>Personal & Liefergeld</span>
              <span>− {euro(wages)}</span>
            </div>
            <div>
              <span>
                Wareneinsatz{" "}
                <small>{data.settings.foodCostPercent || 0} %</small>
              </span>
              <span>− {euro(food)}</span>
            </div>
            <div>
              <span>Fixkosten anteilig</span>
              <span>− {euro(fixed)}</span>
            </div>
            <div>
              <span>Plattformprovisionen</span>
              <span>− {euro(summary.estimatedCommission || 0)}</span>
            </div>
            <div><span>Erfasste Ausgaben</span><span>− {euro(summary.actual)}</span></div>
            <div className="cost-total">
              <b>{fixed ? "Gewinn (geschätzt)" : "Deckungsbeitrag"}</b>
              <strong>{euro(profit)}</strong>
            </div>
          </div>
          <div className={"insight " + (ratio > 35 ? "warning" : "")}>
            <span className="eyebrow">PERSONALQUOTE</span>
            <strong>{ratio.toFixed(1)} %</strong>
            <p>
              {ratio > 35
                ? "Über 35 %. Prüfe die Besetzung für ruhigere Zeiten."
                : "Löhne und Liefergeld im Verhältnis zum Umsatz."}
            </p>
          </div>
        </Panel>
        <Panel title="Umsatz nach Plattform" subtitle="Lieferando, Webseite, Uber Eats und Wolt getrennt vom übrigen Umsatz.">
          <PlatformBreakdown rows={summary.byPlatform} />
        </Panel>
        <Drivers data={data} />
        <Tasks data={data} act={act} />
      </div>
      <div className="notice">
        <span>Gut zu wissen</span> Die Auswertung basiert auf erfassten Belegen,
        nicht auf einer angebundenen Kasse. Keine Steuer- oder
        Lohnabrechnungssoftware.
      </div>
    </>
  );
}
const root=import.meta.hot?.data.root || createRoot(document.getElementById('root'));
if(import.meta.hot)import.meta.hot.data.root=root;
root.render(<App />);
