import React, {useEffect, useState} from 'react';
import {Panel, Title} from './main';
import {berlinDate, revenueDate} from '../shared/daily-stats';
import {api} from './main';
import {monthlyPayroll} from '../shared/accounting';
import {euro, formatHours} from './finance';
import EarningsWeek from './earnings-week';
import {EmployeeCosts,PeriodPicker,PlatformBreakdown} from './operations';

function Bars({title, values}) {
  const maximum=Math.max(1,...values.map(v=>v.value));
  return <Panel title={title}>
    <div className="daily-chart" role="img" aria-label={title+'. Genaue Werte in der Tabelle darunter.'}>
      {values.map((v,i)=><div className="daily-bar-slot" key={i}>
        <span>{v.value}</span>
        <div className="daily-bar" style={{height:`${v.value/maximum*130}px`}} />
        <small>{v.label}</small>
      </div>)}
    </div>
    <details><summary>Alle Werte anzeigen</summary>
      <div className="table-wrap"><table><thead><tr><th>Zeit</th><th>Bestellungen</th></tr></thead>
        <tbody>{values.map((v,i)=><tr key={i}><td>{v.label}</td><td>{v.value}</td></tr>)}</tbody>
      </table></div>
    </details>
  </Panel>;
}
export default function DailyStatistics({user,data}) {
  const [date,setDate]=useState(()=>(user.role==='chef'?revenueDate:berlinDate)(Date.now())),[now,setNow]=useState(Date.now());
  const [mode,setMode]=useState('day'),[value,setValue]=useState(()=>berlinDate(Date.now()));
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(timer);},[]);
  const [remote,setRemote]=useState(null);
  useEffect(()=>{let alive=true;api('daily?date='+date).then(result=>{if(alive)setRemote(result);}).catch(()=>{});return()=>{alive=false;};},[date, data]);
  const stats=remote?.date===date ? remote.stats : null;
  const self=data.employees.find(e=>e.id===user.id);
  const own=data.monthPayroll?.find(row => row.employeeId === user.id) || (self ? monthlyPayroll(self, data, berlinDate(now).slice(0,7), now) : {retained:0, balance:0});
  const business=user.role==='chef',driver=user.role==='driver';
  const metrics=stats ? [['Erfasste Bestellungen',stats.orders],['Am gewählten Tag zugestellt',stats.completed],
    ['Automatisch beim Ausstempeln geschlossen',stats.automatic],['Jetzt offene Lieferungen',stats.open],
    [business ? 'Arbeitsstunden · Team' : 'Deine Arbeitsstunden',formatHours(stats.hours)],
    [business ? 'Teamverdienst vor Bargeldabzug' : 'Dein Verdienst vor Bargeldabzug',euro(stats.totalEarnings)],
    ['Ø bestätigte Lieferzeit',stats.averageMinutes===null ? '—' : Math.round(stats.averageMinutes)+' Min.']] : [];
  if(business && stats)metrics.push(['Umsatz erfasster Bestellungen',euro(stats.revenue)],['Barumsatz',euro(stats.cashRevenue)]);
  const chefDay=business && remote?.date===date ? remote.chefDay : null;
  if(driver && stats)metrics.push(['Barzahlungen zugestellter Schichtbestellungen',euro(stats.collectedCash)],
    ['Bargeld bei dir · dieser Monat',euro(own.retained)],['Deine Auszahlung · dieser Monat',euro(own.balance)]);
  else if(driver)metrics.push(['Bargeld bei dir · dieser Monat',euro(own.retained)],['Deine Auszahlung · dieser Monat',euro(own.balance)]);
  return <>
    <Title title="Dein Tag in Zahlen." subtitle={driver ? 'Deine Lieferungen und dein Verdienst.' : business ? 'Täglicher Überblick für deinen Betrieb.' : 'Küchenüberblick und dein persönlicher Verdienst.'} />
    {!business && <p className="muted">Standard ist der heutige Tag.</p>}
    {business && <EmployeeCosts data={data} user={user} />}
    {!business && <><PeriodPicker {...{mode,setMode,value,setValue}} />{mode!=='day' && <PeriodSummary data={data} user={user} mode={mode} value={value} />}</>}
    <EarningsWeek user={user} data={data} date={date} onDateChange={setDate} />
    <div className="toolbar"><label>Statistiktag <input type="date" value={date} max={berlinDate(now)} onChange={e=>{if(e.target.value)setDate(e.target.value);}} /></label><span>{business?'Umsatztag: 02:00 bis 02:00 · Berlin':'Zeitzone: Berlin'}</span></div>
    {!stats && <p role="status">Tageszahlen werden geladen …</p>}
    <div className="daily-stat-grid">{metrics.map(([label,value])=><div className="daily-stat" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
    {chefDay && <Panel title="Umsatz nach Plattform"><PlatformBreakdown rows={chefDay.byPlatform} /></Panel>}
    <details className="earnings-help"><summary>Details zu den Tageszahlen</summary><p className="muted">Arbeitszeit, Lohn und Liefergeld zählen vollständig zum Berliner Tag des Schichtbeginns, auch nach Mitternacht. Laufende Schichten sind vorläufig. {business?'Bestell-, Zustell- und Umsatzwerte vor 02:00 zählen zum Vortag (Berlin).':'Bestell- und Zustellzahlen verwenden den tatsächlichen Kalendertag.'} Automatische Abschlüsse zählen als zugestellt, werden aus der durchschnittlichen Lieferzeit ausgenommen.</p></details>
    {stats && <><Bars title="Erfasste Bestellungen nach Uhrzeit" values={stats.hourly} />
    <Bars title="Erfasste Bestellungen · letzte 7 Tage bis zum gewählten Tag" values={stats.weekly} /></>}
  </>;
}
function PeriodSummary({data,user,mode,value}) {
  const [remote,setRemote]=useState(null);
  const requestKey=mode+':'+value;
  useEffect(()=>{let alive=true;api('period?mode='+mode+'&value='+encodeURIComponent(value)).then(result=>{if(alive)setRemote({key:requestKey,...result});}).catch(()=>{});return()=>{alive=false;};},[mode,value,data,requestKey]);
  if (!remote || remote.key!==requestKey) return <Panel title={mode==='year'?'Jahresübersicht':mode==='week'?'Wochenübersicht':'Monatsübersicht'} subtitle={value}><p role="status">Zeitraum wird geladen …</p></Panel>;
  return <Panel title={mode==='year'?'Jahresübersicht':mode==='week'?'Wochenübersicht':'Monatsübersicht'} subtitle={value}><div className="daily-stat-grid">{[['Bestellungen',remote.orders],['Arbeitszeit',formatHours(remote.hours)],['Verdienst vor Bargeldabzug',euro(remote.totalEarnings)],...(user.role==='driver'?[['Barzahlungen',euro(remote.cash)]]:[])].map(([label,v])=><div className="daily-stat" key={label}><small>{label}</small><strong>{v}</strong></div>)}</div></Panel>;
}
