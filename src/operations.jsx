import React,{useState,useEffect,useRef} from 'react';
import {api,Panel,Empty,Form,roleName,Title} from './main';
import {euro,day,hours,formatHours,sum} from './finance';
import {berlinDate,revenueDate,shiftDate,dailyEarnings,shiftsById,orderWorkDate} from '../shared/daily-stats';
import {periodRange} from '../shared/accounting';
import {PLATFORMS, COMMISSION_PLATFORMS, commissionSettings, inferPlatform} from '../shared/platforms';
import EarningsWeek from './earnings-week';
import {OrderTipEditor} from './driver-money';
import {customerRows,orderReference} from './customer-info';
import {CustomerContact,NavigationLinks,OrderDetails} from './order-details';

const monthNow=()=>day(Date.now()).slice(0,7);
const expenseNames={food:'Einkauf / Waren',fuel:'Benzin',commission:'Provisionen',fixed:'Fixkosten',other:'Sonstiges'};
const csvCell=value=>'"'+String(value).replace(/^[=+@-]/,"'").replaceAll('"','""')+'"';
function save(name,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export function MonthPicker({value,onChange,label='Monat'}) {
  const move=n=>{const d=new Date(value+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);onChange(d.toISOString().slice(0,7));};
  return <div className="row period-picker"><button className="secondary" aria-label="Vorheriger Monat" onClick={()=>move(-1)}>‹</button><label>{label}<input aria-label={label} type="month" value={value} onChange={e=>{if(e.target.value)onChange(e.target.value);}} /></label><button className="secondary" aria-label="Nächster Monat" onClick={()=>move(1)}>›</button><button className="text-button" onClick={()=>onChange(monthNow())}>Dieser Monat</button></div>;
}
export function DataTable({headers,children}){return <div className="table-wrap"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;}
export function MonthlyPayroll({data,user,personal=false,act}) {
  const [month,setMonth]=useState(monthNow),[detail,setDetail]=useState(null),[payment,setPayment]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const paymentDialog=useRef(null);
  useEffect(()=>{
    if (!payment) return;
    if (!paymentDialog.current?.open) paymentDialog.current?.showModal();
    paymentDialog.current?.querySelector('input[name="amount"]')?.focus();
  },[payment?.requestId]);
  const [remote,setRemote]=useState(null);
  useEffect(()=>{let alive=true;api('payroll-month?month='+month).then(result=>{if(alive)setRemote(result);}).catch(()=>{});return()=>{alive=false;};},[month, data]);
  const ready=remote?.month===month;
  const payrollData=ready ? {...data, orders: remote.orders, shifts: remote.shifts} : data;
  const employees=(remote?.rows || []).map(row=>({...(data.employees.find(e=>e.id===row.employeeId) || {id:row.employeeId,name:row.name,role:row.role}), ...row}));
  const rows=employees.filter(e=>personal ? e.id===user.id : e.role!=='chef' || e.hours>0 || e.fees>0).map(e=>({e, ...e}));
  const shiftIndex=shiftsById(payrollData.shifts);
  const selectMonth=m=>{setMonth(m);setPayment(null);setError('');};
  const exportCsv=()=>save('abrechnung-'+month+'.csv','\ufeff'+[['Name','Rolle','Arbeitszeit','Lohn','Liefergeld','Online-Trinkgeld','Bar-Trinkgeld (erhalten)','Bar kassiert','Frühere bestätigte Bargeldrückgabe','Bargeldabzug','Auszahlung vor Zahlungen','Ausgezahlt','Offen'],...rows.map(r=>[r.e.name,roleName[r.e.role],formatHours(r.hours),r.wages,r.fees,r.onlineTips,r.cashTips,r.cash,r.returned,r.retained,r.payout,r.paid,r.balance])].map(r=>r.map(csvCell).join(';')).join('\n'),'text/csv');
  return <>
    <EarningsWeek user={user} data={data} />
    <div className="toolbar"><MonthPicker value={month} onChange={selectMonth} label="Abrechnungsmonat" /><div className="row"><button className="secondary" onClick={exportCsv}>CSV exportieren</button><a className="secondary" href={'/api/payroll.pdf?month='+month+(personal?'&employeeId='+encodeURIComponent(user.id):'')} download>Monat als PDF speichern</a></div></div>
    <Panel className="payroll-month" title={personal?'Dein Monatsverdienst':'Monatsabrechnung'} subtitle="Lohn + Liefergeld + Online-Trinkgeld − einbehaltenes Bargeld − bereits ausgezahltes Gehalt = noch offen. Bar-Trinkgeld ist bereits bei dir. Barzahlungen werden automatisch nach Zustellung verrechnet. Keine Bargeldübergabe oder Chef-Bestätigung erforderlich.">
      {!ready && <p role="status">Monatsabrechnung wird geladen …</p>}
      {ready && !personal && <div className="payroll-cards">{rows.map(r=><article className="payroll-card" key={r.e.id}><strong>{r.e.name}</strong><span>{formatHours(r.hours)}</span><span>Bargeld {euro(r.retained)}</span><span>Offen {euro(r.balance)}</span><button className="secondary" disabled={r.balance<=0 || month>monthNow()} onClick={()=>{setPayment({...r,requestId:crypto.randomUUID()});setError('');}}>Auszahlung erfassen</button></article>)}</div>}
      {ready && (personal ? rows.map(r=><div className="personal-earnings" key={r.e.id}><p className="earnings-owner">{r.e.name} · {month}</p>{[['Arbeitszeit',formatHours(r.hours)],['Stundenlohn gesamt',euro(r.wages)],['Liefergeld',euro(r.fees)],['Online-Trinkgeld · wird ausgezahlt',euro(r.onlineTips)],['Bar-Trinkgeld · bereits erhalten',euro(r.cashTips)],['Verdienst inkl. Trinkgeld',euro(r.totalEarnings)],['Bar kassiert',euro(r.cash)],...(r.returned ? [['Frühere bestätigte Bargeldrückgabe',euro(r.returned)]] : []),['Bargeldabzug',euro(r.retained)],['Auszahlung vor Zahlungen',euro(r.payout)],['Bereits ausgezahlt',euro(r.paid)],['Noch offen',euro(r.balance)]].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>) : <DataTable headers={['Mitarbeiter','Arbeitszeit','Lohn','Liefergeld','Online-Trinkgeld','Bar-Trinkgeld','Bargeldabzug','Ausgezahlt','Noch offen','Aktion']}>
        {rows.map(r=><tr key={r.e.id}><td><button className="text-button" onClick={()=>setDetail(detail===r.e.id?null:r.e.id)}>{r.e.name}</button><small>{roleName[r.e.role]}</small></td><td>{formatHours(r.hours)}</td><td>{euro(r.wages)}</td><td>{euro(r.fees)}</td><td>{euro(r.onlineTips)}</td><td>{euro(r.cashTips)}</td><td>{euro(r.retained)}</td><td>{euro(r.paid)}</td><td><strong>{euro(r.balance)}</strong>{r.balance<0 && <small>Bargeld übersteigt Verdienst</small>}</td><td><div className="row"><a className="text-button" href={'/api/payroll.pdf?month='+month+'&employeeId='+encodeURIComponent(r.e.id)} download>PDF</a><button className="secondary" disabled={r.balance<=0 || month>monthNow()} onClick={()=>{setPayment({...r,requestId:crypto.randomUUID()});setError('');}}>Auszahlung erfassen</button></div></td></tr>)}
        <tr className="total-row"><td>Gesamt</td><td>{formatHours(sum(rows,r=>r.hours))}</td><td>{euro(sum(rows,r=>r.wages))}</td><td>{euro(sum(rows,r=>r.fees))}</td><td>{euro(sum(rows,r=>r.onlineTips))}</td><td>{euro(sum(rows,r=>r.cashTips))}</td><td>{euro(sum(rows,r=>r.retained))}</td><td>{euro(sum(rows,r=>r.paid))}</td><td>{euro(sum(rows,r=>r.balance))}</td><td /></tr>
      </DataTable>)}
      {ready && !rows.length && <Empty />}
    <p className="panel-foot">Schichten einschließlich der Stunden nach Mitternacht zählen zum Tag und Monat des Schichtbeginns in Berlin. Laufende Schichten sind vorläufig. Barzahlungen werden automatisch nach Zustellung verrechnet. Bereits früher bestätigte Rückgaben bleiben im ursprünglichen Abrechnungsmonat berücksichtigt. Negative Beträge bleiben sichtbar.</p>
    </Panel>
    {payment && <dialog className="salary-payment-dialog" ref={paymentDialog} aria-labelledby="salary-payment-title" onCancel={event=>{if(busy)event.preventDefault();else setPayment(null);}}>
      <div className="salary-payment-header"><h2 id="salary-payment-title">Gehalt ausgezahlt · {payment.e.name}</h2><button className="text-button" disabled={busy} onClick={()=>setPayment(null)}>Abbrechen</button></div>
      <p>Abrechnungsmonat {month} · offen {euro(rows.find(r=>r.e.id===payment.e.id)?.balance || 0)}</p>
      <p>Hier eine tatsächlich erfolgte Zahlung dokumentieren. Es wird keine Überweisung ausgelöst.</p>
      <Form key={payment.requestId} submit="Erfolgte Auszahlung bestätigen" fields={[{name:'amount',label:'Ausgezahlter Betrag (€)',type:'number',min:0.01,max:payment.balance,step:0.01,value:payment.balance},{name:'method',label:'Zahlungsart',options:[{value:'transfer',label:'Überweisung'},{value:'cash',label:'Bar ausgezahlt'}]},{name:'note',label:'Notiz',required:false,maxLength:500}]} onSubmit={async v=>{setBusy(true);try{await act('recordSalaryPayment',{employeeId:payment.e.id,month,requestId:payment.requestId,...v,amount:Number(v.amount)});setPayment(null);}catch(e){setError(e.message);}finally{setBusy(false);}}} />
      {error && <p role="alert">{error}</p>}
    </dialog>}
    {(detail || personal) && <Panel title={'Arbeitszeit und Bargeld · '+month}>
      <TimeMonthChart data={data} employeeId={personal?user.id:detail} month={month} />
      <DataTable headers={['Schichttag','Bestellung','Bar kassiert','Status']}>{payrollData.orders.filter(o=>o.employeeId===(personal?user.id:detail) && o.payment==='cash' && orderWorkDate(o,shiftIndex).startsWith(month)).map(o=><tr key={o.id}><td>{orderWorkDate(o,shiftIndex)}</td><td>{o.orderNumber}</td><td>{euro(o.amount)}</td><td>{o.status==='delivered'?'Automatisch verrechnet':'Offen · Abzug nach Zustellung'}</td></tr>)}</DataTable>
    </Panel>}
    {(personal ? user.role==='driver' : !!detail && data.employees.some(e=>e.id===detail && e.role==='driver')) && <Panel title="Trinkgeld nach Bestellung" subtitle="Nur zugestellte Bestellungen zählen zur Abrechnung. Online-Trinkgeld wird zusätzlich ausgezahlt; Bar-Trinkgeld ist bereits erhalten.">
      <TipHistory orders={payrollData.orders.filter(o=>o.employeeId===(personal?user.id:detail) && ['open','delivered'].includes(o.status) && orderWorkDate(o,shiftIndex).startsWith(month))} act={act} canEdit={user.role==='chef'} shiftIndex={shiftIndex} />
    </Panel>}
    <Panel title="Erfasste Gehaltszahlungen"><DataTable headers={['Mitarbeiter','Datum','Zahlungsart','Betrag','Notiz']}>{(data.salaryPayments || []).filter(p=>p.month===month && (!personal || p.employeeId===user.id)).map(p=><tr key={p.id}><td>{data.employees.find(e=>e.id===p.employeeId)?.name || 'Mitarbeiter'}</td><td>{day(p.createdAt)}</td><td>{p.method==='cash'?'Bar':'Überweisung'}</td><td>{euro(p.amount)}</td><td>{p.note || '—'}</td></tr>)}</DataTable></Panel>

  </>;
}
export function TimeMonthChart({data,employeeId=null,month:given,chartMonth,onChartMonth,chartEmployee,onChartEmployee}) {
  const [localMonth,setLocalMonth]=useState(monthNow),[localPerson,setLocalPerson]=useState(employeeId || 'all');
  const month=chartMonth || localMonth, setMonth=onChartMonth || setLocalMonth;
  const person=chartEmployee || localPerson, setPerson=onChartEmployee || setLocalPerson;
  const selected=given || month, id=employeeId || (person==='all'?null:person);
  const range=periodRange('month',selected),values=[];
  for(let d=range.first;d<range.end;d=shiftDate(d,1))values.push({label:d.slice(8),value:dailyEarnings(data,id,d).hours});
  const max=Math.max(1,...values.map(v=>v.value));
  return <div className="time-month"><h3>Arbeitszeit im Monat</h3>{!given && <div className="toolbar"><MonthPicker value={month} onChange={setMonth} /><label>Mitarbeiter<select aria-label="Arbeitszeit Mitarbeiter" value={person} onChange={e=>setPerson(e.target.value)}><option value="all">Gesamtes Team</option>{data.employees.filter(e => e.active !== false && !e.archived).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label></div>}
    <div className="month-bars" aria-label={'Arbeitszeit '+selected}>{values.map(v=><div key={v.label}><span title={formatHours(v.value)} style={{height:Math.max(2,v.value/max*140)+'px'}} /><small>{v.label}</small></div>)}</div>
    <p><strong>{formatHours(sum(values,v=>v.value))}</strong> · {selected} · Schichtbeginn in Berlin</p>
    <details><summary>Tageswerte anzeigen</summary><DataTable headers={['Tag','Arbeitszeit']}>{values.map(v=><tr key={v.label}><td>{v.label+'.'+selected.slice(5)}</td><td>{formatHours(v.value)}</td></tr>)}</DataTable></details>
  </div>;
}
export function Expenses({data,act}) {
  const [month,setMonth]=useState(monthNow),[editing,setEditing]=useState(null),[attachment,setAttachment]=useState(undefined),[error,setError]=useState(''),[reading,setReading]=useState(false),[fileError,setFileError]=useState(false);
  const expenses=(data.expenses || []).filter(e=>e.date.startsWith(month)).sort((a,b)=>b.date.localeCompare(a.date));
  async function read(file){setError('');setFileError(false);setAttachment(undefined);if(!file)return;if(file.size>2*1024*1024 || !['application/pdf','image/jpeg','image/png'].includes(file.type)){setFileError(true);setError('Bitte PDF, JPG oder PNG bis 2 MB wählen.');return;}setReading(true);try{const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});setAttachment({name:file.name,type:file.type,data});}catch{setFileError(true);setError('Die Datei konnte nicht gelesen werden.');}finally{setReading(false);}}
  return <><div className="toolbar"><MonthPicker value={month} onChange={setMonth} label="Ausgabenmonat" /><button className="primary" onClick={()=>{setEditing({});setAttachment(undefined);setFileError(false);setError('');}}>+ Ausgabe / Rechnung</button></div>
    <Panel title="Erfasste Ausgaben" subtitle={'Gesamt '+euro(sum(expenses,e=>e.amount))+' · '+month}><DataTable headers={['Datum','Kategorie','Beschreibung','Betrag','Rechnung','Aktion']}>{expenses.map(e=><tr key={e.id}><td>{e.date}</td><td>{expenseNames[e.category]}</td><td>{e.description}</td><td>{euro(e.amount)}</td><td>{e.hasAttachment?<a className="text-button" href={'/api/expenses/'+encodeURIComponent(e.id)+'/attachment'} download>Herunterladen</a>:'—'}</td><td><button className="text-button" onClick={()=>{setEditing(e);setAttachment(undefined);setFileError(false);setError('');}}>Bearbeiten</button></td></tr>)}</DataTable>{!expenses.length && <Empty>In diesem Monat sind noch keine Ausgaben erfasst.</Empty>}</Panel>
    {editing && <Panel title={editing.id?'Ausgabe bearbeiten':'Ausgabe erfassen'} action={<button className="text-button" onClick={()=>setEditing(null)}>Abbrechen</button>}>
      <Form disabled={reading || fileError} key={editing.id || 'new'} initial={editing} fields={[{name:'date',label:'Datum',type:'date',max:day(Date.now()),value:day(Date.now())},{name:'category',label:'Kategorie',options:Object.entries(expenseNames).map(([value,label])=>({value,label}))},{name:'description',label:'Beschreibung',maxLength:200},{name:'amount',label:'Betrag (€)',type:'number',min:0,step:0.01}]} onSubmit={async v=>{if(reading || fileError)return;try{await act('saveExpense',{...v,id:editing.id,amount:Number(v.amount),...(attachment!==undefined?{attachment}:{})});setEditing(null);}catch(e){setError(e.message);}}}>
        <label>Rechnung (PDF, JPG, PNG · max. 2 MB)<input type="file" disabled={reading} accept="application/pdf,image/jpeg,image/png" onChange={e=>read(e.target.files[0])} /></label>{reading && <p>Datei wird gelesen …</p>}{attachment && <p>{attachment.name}</p>}{editing.hasAttachment && <p>Die gespeicherte Rechnung bleibt erhalten, bis eine neue gewählt wird.</p>}
      </Form>{error && <p role="alert">{error}</p>}
    </Panel>}</>;
}
function CustomerHistory({orders}) {
  const [open,setOpen]=useState(false);
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>Bestellverlauf</summary>{open && orders.map(o=><details key={o.id}><summary title={o.orderNumber}>{orderReference(o)} · {euro(o.amount)}</summary><OrderDetails order={o} /></details>)}</details>;
}
function TipHistory({orders, act, canEdit, shiftIndex}) {
  const [showAll, setShowAll] = useState(false), [page, setPage] = useState(1);
  const visible = (showAll ? orders : orders.filter(order => (order.tipOnline || 0) + (order.tipCash || 0) > 0));
  const slice = visible.slice((page-1)*50, page*50);
  return <>
    <div className="row"><button className="text-button" onClick={() => {setShowAll(value => !value); setPage(1);}}>{showAll ? 'Nur Bestellungen mit Trinkgeld' : 'Alle anzeigen'}</button></div>
    {slice.map(order => <div className="tip-history-entry" key={order.id}><strong>Bestellung {order.orderNumber} · {orderWorkDate(order,shiftIndex)}</strong><small className="muted">{order.status==='delivered'?'Zugestellt':'Offen · noch nicht abgerechnet'}</small><OrderTipEditor order={order} act={act} canEdit={canEdit} chef={canEdit} /></div>)}
    {!visible.length && <Empty>{showAll ? 'Keine Bestellungen in diesem Monat.' : 'Kein Trinkgeld in diesem Monat.'}</Empty>}
    {visible.length > 50 && <div className="row"><button className="secondary" disabled={page<=1} onClick={() => setPage(page-1)}>Zurück</button><span>Seite {page}</span><button className="secondary" disabled={page*50>=visible.length} onClick={() => setPage(page+1)}>Mehr laden</button></div>}
  </>;
}
export function Customers({data,act}) {
  const [sort,setSort]=useState('revenue'),[query,setQuery]=useState(''),[statusFilter,setStatusFilter]=useState('all'),[page,setPage]=useState(1),[remote,setRemote]=useState(null);
  useEffect(()=>{
    const timer=setTimeout(()=>api('customers?q='+encodeURIComponent(query.trim())+'&status='+encodeURIComponent(statusFilter)+'&sort='+encodeURIComponent(sort)+'&page='+page+'&limit=50').then(setRemote).catch(()=>setRemote({customers:[],total:0})),150);
    return ()=>clearTimeout(timer);
  },[query,statusFilter,sort,page]);
  const rows=remote?.customers || [];
  return <><Title title="Kunden" subtitle="Lieferkunden aus den Bestellungen." /><Panel title="Kunden" className="customer-directory"><div className="toolbar"><label>Kunden suchen<input type="search" placeholder="Name, Telefon oder Adresse" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} /></label><label>Sortieren<select value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}>{[['revenue','Höchster Umsatz'],['count','Meiste Bestellungen'],['recent','Zuletzt bestellt'],['inactive','Längste Bestellpause'],['address','Adresse A–Z']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>Status<select value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);setPage(1);}}><option value="all">Alle</option>{['Neu','Aktiv','Stammkunde','Gefährdet'].map(s=><option key={s}>{s}</option>)}</select></label></div>
    <DataTable headers={['Kunde','Lieferadresse','Bestellungen','Umsatz','Zuletzt','Status']}>{rows.map(r=><tr key={r.key}>
      <td data-label="Kunde"><CustomerContact info={r.info} showNotes={false} />{r.info.number && <small>Kd.-Nr. {r.info.number}</small>}</td>
      <td data-label="Lieferadresse">{r.address}<details><summary>Lieferdetails</summary>{r.info.notes && <p className="order-notes">{r.info.notes}</p>}<div className="order-contact-actions"><NavigationLinks order={r.last} /></div></details></td>
      <td data-label="Bestellungen">{r.count}<CustomerHistory orders={r.orders} /></td>
      <td data-label="Umsatz">{euro(r.revenue)}<small>Ø {euro(r.revenue/r.count)}</small></td>
      <td data-label="Zuletzt">{r.days===0 ? 'Heute' : r.days===1 ? 'Gestern' : 'Vor '+r.days+' Tagen'}</td>
      <td data-label="Status">{r.status}{r.status==='Gefährdet' && <button className="text-button" onClick={()=>act('addTask',{text:'Kundenreaktivierung prüfen: '+(r.info.name || r.info.company || '')+' · '+r.address,visibility:'chef'}).catch(()=>{})}>Aufgabe anlegen</button>}</td>
    </tr>)}</DataTable>
    {!rows.length && <Empty>{query || statusFilter!=='all' ? 'Keine passenden Kunden.' : 'Noch keine Kunden vorhanden.'}</Empty>}
    {remote && remote.total > 50 && <div className="row"><button className="secondary" disabled={page<=1} onClick={()=>setPage(page-1)}>Zurück</button><span>Seite {page} · {remote.total} Kunden</span><button className="secondary" disabled={page*50>=remote.total} onClick={()=>setPage(page+1)}>Mehr laden</button></div>}
  </Panel></>;
}
export function PeriodPicker({mode,setMode,value,setValue,businessDay=false}) {return <div className="toolbar"><div className="segmented">{[['day','Tag'],['week','Woche'],['month','Monat'],['year','Jahr']].map(([v,l])=><button key={v} className={mode===v?'selected':''} onClick={()=>{setMode(v);setValue((businessDay?revenueDate(Date.now()):day(Date.now())).slice(0,v==='year'?4:v==='month'?7:10));}}>{l}</button>)}</div><label>Zeitraum<input aria-label="Zeitraum" type={['day','week'].includes(mode)?'date':mode==='month'?'month':'number'} min={mode==='year'?2000:undefined} max={mode==='year'?2100:undefined} value={value} onChange={e=>{if(e.target.value && (mode!=='year'||/^\d{4}$/.test(e.target.value)))setValue(e.target.value);}} /></label></div>;}
export function EmployeeCosts({data,user}) {
  const [mode,setMode]=useState('month'),[value,setValue]=useState(()=>revenueDate(Date.now()).slice(0,7));
  const [remote,setRemote]=useState(null);
  const [chartMonth,setChartMonth]=useState(monthNow),[chartPerson,setChartPerson]=useState('all');
  const requestKey=mode+':'+value;
  useEffect(()=>{let alive=true;api('period?mode='+mode+'&value='+encodeURIComponent(value)).then(result=>{if(alive)setRemote({key:requestKey,...result});}).catch(()=>{});return()=>{alive=false;};},[mode,value,data,requestKey]);
  const report=remote?.key===requestKey ? remote : null;
  const staff=report?.staff || [];
  return <><PeriodPicker {...{mode,setMode,value,setValue}} businessDay />{!report && <p role="status">Mitarbeiterkosten werden geladen …</p>}{report && <><div className="daily-stat-grid">{[['Mitarbeiterkosten',euro(report.wages)],['Arbeitszeit',formatHours(sum(staff,p=>p.hours))],['Barumsatz',euro(report.cash)],['Onlineumsatz',euro(report.online)]].map(([label,v])=><div className="daily-stat" key={label}><small>{label}</small><strong>{v}</strong></div>)}</div><Panel title="Mitarbeiterkosten" subtitle="Stundenlohn und Liefergeld, vor Bargeldabzug. Bereits ausgezahltes Gehalt ist kein zusätzlicher Personalaufwand."><DataTable headers={['Mitarbeiter','Arbeitszeit','Stundenlohn','Liefergeld','Gesamtkosten']}>{staff.map(p=><tr key={p.employeeId}><td>{data.employees.find(e=>e.id===p.employeeId)?.name}</td><td>{formatHours(p.hours)}</td><td>{euro(p.hourlyPay)}</td><td>{euro(p.deliveryPay)}</td><td><strong>{euro(p.gross)}</strong></td></tr>)}</DataTable></Panel></>}<TimeMonthChart data={data} chartMonth={chartMonth} onChartMonth={setChartMonth} chartEmployee={chartPerson} onChartEmployee={setChartPerson} /></>;
}
export function RevenueTrend({data}) {
  const [mode,setMode]=useState('month'),[value,setValue]=useState(()=>revenueDate(Date.now()).slice(0,7)),[selected,setSelected]=useState(null),[remote,setRemote]=useState(null);
  useEffect(()=>{let alive=true;api('revenue-trend?mode='+mode+'&value='+encodeURIComponent(value)).then(result=>{if(alive)setRemote(result);}).catch(()=>{});return()=>{alive=false;};},[mode,value]);
  const stats=remote || {orders:[],revenue:0,cash:0,online:0,wages:0,actual:0,profit:0,estimatedFood:0,estimatedFixed:0,estimatedCommission:0,byPlatform:[],range:{first:value,end:value}};
  const buckets=[];
  if(mode==='day')for(let i=0;i<24;i++){const h=(i+2)%24;buckets.push({label:String(h).padStart(2,'0')+':00'+(h<2?' (+1)':''),key:String(h),orders:stats.orders.filter(o=>Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hour:'2-digit',hourCycle:'h23'}).format(new Date(o.createdAt)))===h)});}
  else if(mode==='year')for(let m=1;m<=12;m++){const key=value+'-'+String(m).padStart(2,'0');buckets.push({label:key.slice(5),key,orders:stats.orders.filter(o=>revenueDate(o.createdAt).startsWith(key))});}
  else for(let d=stats.range.first;d<stats.range.end;d=shiftDate(d,1))buckets.push({label:d.slice(8),key:d,orders:stats.orders.filter(o=>revenueDate(o.createdAt)===d)});
  const points=buckets.map(b=>({...b,revenue:sum(b.orders,o=>o.amount)})),max=Math.max(1,...points.map(p=>p.revenue));
  const coords=points.map((p,i)=>`${35+i*930/Math.max(1,points.length-1)},${180-p.revenue/max*150}`).join(' '),chosen=points.find(p=>p.key===selected);
  return <Panel title="Umsatzverlauf" subtitle="Erfasster Umsatz nach Tag, Woche, Monat oder Jahr · Bar und Online zusammen · Umsatztag 02:00 bis 02:00 (Berlin)."><PeriodPicker {...{mode,setMode,value,setValue}} businessDay /><div className="daily-stat-grid">{[['Umsatz',stats.revenue],['Bar',stats.cash],['Online',stats.online],['Personal',stats.wages],['Erfasste Ausgaben',stats.actual],['Gewinn (geschätzt)',stats.profit]].map(([label,v])=><div className="daily-stat" key={label}><small>{label}</small><strong>{euro(v)}</strong></div>)}</div><svg className="revenue-line" viewBox="0 0 1000 220" role="img" aria-label="Umsatz-Liniendiagramm. Werte und Auswahl unter dem Diagramm."><line x1="35" y1="180" x2="965" y2="180" stroke="#d5d9d6" /><text x="5" y="20">{euro(max)}</text><polyline fill="none" stroke="#eb622b" strokeWidth="3" points={coords} />{points.map((p,i)=><g key={p.key}><circle cx={35+i*930/Math.max(1,points.length-1)} cy={180-p.revenue/max*150} r="4" fill="#eb622b"><title>{p.label+': '+euro(p.revenue)}</title></circle>{(i%Math.max(1,Math.floor(points.length/12))===0 || i===points.length-1) && <text x={35+i*930/Math.max(1,points.length-1)} y="207" textAnchor="middle">{p.label}</text>}</g>)}</svg>
    <label>Datenpunkt auswählen<select aria-label="Umsatz-Datenpunkt" value={selected || ''} onChange={e=>setSelected(e.target.value)}><option value="">Bitte wählen</option>{points.map(p=><option key={p.key} value={p.key}>{p.label+' · '+euro(p.revenue)}</option>)}</select></label>{chosen && <p><strong>{chosen.label}: {euro(chosen.revenue)}</strong> · {chosen.orders.length} Bestellungen</p>}
    <details><summary>Alle Umsatzwerte</summary><DataTable headers={['Zeitraum','Bestellungen','Umsatz']}>{points.map(p=><tr key={p.key}><td>{p.label}</td><td>{p.orders.length}</td><td>{euro(p.revenue)}</td></tr>)}</DataTable></details>
    <p className="panel-foot">Gewinnschätzung: Umsatz − Personal − erfasste Ausgaben − Wareneinsatz-Schätzung ({euro(stats.estimatedFood)}) − anteilige Fixkosten-Schätzung bis heute ({euro(stats.estimatedFixed)}) − Plattformprovisionen ({euro(stats.estimatedCommission)}). Erfasste Waren-, Fix- bzw. Provisionskosten ersetzen die jeweilige Schätzung im gewählten Zeitraum.</p>
    <PlatformBreakdown rows={stats.byPlatform} />
  </Panel>;
}
export function PlatformBreakdown({rows=[]}) {
  const total=rows.reduce((n,row)=>n+row.revenue,0), orders=rows.reduce((n,row)=>n+row.orderCount,0), commission=rows.reduce((n,row)=>n+row.commission,0);
  return <div className="platform-breakdown"><DataTable headers={['Plattform','Bestellungen','Umsatz','Provision']}>{rows.map(row=><tr key={row.id}><td>{row.label}</td><td>{row.orderCount}</td><td>{euro(row.revenue)}</td><td>{row.commission?euro(row.commission):'—'}</td></tr>)}<tr className="total-row"><td>Gesamt</td><td>{orders}</td><td>{euro(total)}</td><td>{euro(commission)}</td></tr></DataTable></div>;
}
export function PlatformRevenues({data,act}) {
  const [date,setDate]=useState(()=>revenueDate(Date.now())),[error,setError]=useState(''),[remote,setRemote]=useState(null);
  useEffect(()=>{let alive=true;api('daily?date='+date).then(result=>{if(alive)setRemote(result.chefDay);}).catch(()=>{if(alive)setRemote(null);});return()=>{alive=false;};},[date,data]);
  const entries=(data.platformDays||[]).filter(row=>row.date===date);
  const stats=remote || {byPlatform:[]};
  return <Panel title="Umsätze nach Plattform" subtitle="Tagesumsatz und Bestellzahl je Plattform. Sind Werte erfasst, gelten sie für Übersicht und Provision; sonst zählen die zugeordneten Bestellungen.">
    <div className="toolbar"><label>Umsatztag<input aria-label="Umsatztag Plattform" type="date" max={day(Date.now())} value={date} onChange={e=>{if(e.target.value)setDate(e.target.value);}} /></label></div>
    <PlatformBreakdown rows={stats.byPlatform} />
    <div className="platform-entry"><Form key={date} fields={[{name:'platform',label:'Plattform',options:PLATFORMS.map(p=>({value:p.id,label:p.label}))},{name:'revenue',label:'Umsatz (€)',type:'number',min:0,step:0.01},{name:'orderCount',label:'Bestellungen',type:'number',min:0,step:1}]} submit="Tagesumsatz speichern" onSubmit={async v=>{try{await act('savePlatformRevenue',{date,platform:v.platform,revenue:Number(v.revenue),orderCount:Number(v.orderCount)});setError('');}catch(e){setError(e.message);}}} /></div>
    {error && <p role="alert">{error}</p>}
    <DataTable headers={['Plattform','Umsatz','Bestellungen','']}>{entries.map(row=><tr key={row.id}><td>{PLATFORMS.find(p=>p.id===row.platform)?.label || row.platform}</td><td>{euro(row.revenue)}</td><td>{row.orderCount}</td><td><button className="text-button" onClick={()=>act('deletePlatformRevenue',{id:row.id}).catch(()=>{})}>Löschen</button></td></tr>)}</DataTable>
    {!entries.length && <Empty>Für diesen Tag gelten die erfassten Bestellungen.</Empty>}
  </Panel>;
}
export function KalkulationForm({settings,act}) {
  const rates=commissionSettings(settings);
  return <form className="form-grid kalkulation-form" onSubmit={async event=>{
    event.preventDefault();
    const values=Object.fromEntries(new FormData(event.currentTarget));
    const platformCommissions=Object.fromEntries(COMMISSION_PLATFORMS.map(platform=>[platform.id,{percent:Number(values[platform.id+'Percent']),perOrder:Number(values[platform.id+'PerOrder'])}]));
    await act('saveSettings',{fixedCosts:Number(values.fixedCosts),foodCostPercent:Number(values.foodCostPercent),longShiftHours:Number(values.longShiftHours),platformCommissions});
  }}>
    <label>Monatliche Fixkosten (€)<input name="fixedCosts" type="number" min="0" step="0.01" defaultValue={settings.fixedCosts ?? 0} required /></label>
    <label>Wareneinsatz (%)<input name="foodCostPercent" type="number" min="0" max="100" step="0.01" defaultValue={settings.foodCostPercent ?? 30} required /></label>
    {COMMISSION_PLATFORMS.map(platform=><fieldset className="commission-fields" key={platform.id}><legend>{platform.label}</legend>
      <label>Provision-Plattform (%)<input name={platform.id+'Percent'} type="number" min="0" max="100" step="0.01" defaultValue={rates[platform.id].percent} required /></label>
      <label>Provision pro Bestellung (€)<input name={platform.id+'PerOrder'} type="number" min="0" step="0.01" defaultValue={rates[platform.id].perOrder} required /></label>
    </fieldset>)}
    <label>Warnung nach Schichtstunden<input name="longShiftHours" type="number" min="1" max="24" step="0.01" defaultValue={settings.longShiftHours ?? 10} required /></label>
    <button className="primary">Speichern</button>
  </form>;
}
export {inferPlatform};
