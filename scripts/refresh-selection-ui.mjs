import {chromium, expect} from '@playwright/test';
import {mkdtemp, rm, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import express from 'express';
import {createApp} from '../server/app.js';

const dir = await mkdtemp(tmpdir() + '/jeffreyys-refresh-selection-');
const evidence = '/opt/cursor/artifacts';
await mkdir(evidence, {recursive:true});
const app = await createApp({dataFile:dir + '/state.json', demo:true});
app.use(express.static(resolve('dist')));
const server = app.listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const base = 'http://127.0.0.1:' + server.address().port;
const previous = new Date();
previous.setUTCDate(1);
previous.setUTCMonth(previous.getUTCMonth() - 1);
const month = previous.toISOString().slice(0, 7);
const day = month + '-15';
let browser;

async function login(page, name, pin) {
  await page.goto(base);
  await page.getByRole('button', {name: new RegExp(name)}).click();
  await page.getByLabel('PIN', {exact:true}).fill(pin);
  await page.getByRole('button', {name:'Anmelden', exact:true}).click();
  await page.locator('.sidebar').waitFor();
}

async function triggerRefresh(page, waitPath) {
  const other = await browser.newContext();
  await other.request.post(base + '/api/login', {data:{id:'leo', pin:'3456'}});
  const locationReload = page.waitForResponse(r => r.url().includes(waitPath) && r.ok(), {timeout:15000});
  await other.request.post(base + '/api/action', {data:{type:'saveLocation', latitude:48.141, longitude:11.582}});
  await locationReload;
  await other.request.post(base + '/api/login', {data:{id:'alex', pin:'1234'}});
  const reload = page.waitForResponse(r => r.url().includes(waitPath) && r.ok(), {timeout:15000});
  const stateReload = page.waitForResponse(r => r.url().includes('/api/state') && r.request().method() === 'GET' && r.ok(), {timeout:15000});
  await other.request.post(base + '/api/action', {data:{type:'addTask', text:'Auswahl nach Aktualisierung prüfen', visibility:'chef'}});
  await stateReload;
  await reload;
  await other.close();
}

try {
  browser = await chromium.launch({headless:true});
  const context = await browser.newContext({viewport:{width:1440, height:1000}, timezoneId:'Europe/Berlin'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await login(page, 'Alex', '1234');
  await page.locator('.sidebar').getByRole('button', {name:'Statistik', exact:true}).click();
  await expect(page.getByRole('heading', {name:'Arbeitszeit im Monat'})).toBeVisible();
  await page.getByLabel('Zeitraum', {exact:true}).fill(month);
  await expect(page.getByRole('heading', {name:'Mitarbeiterkosten', exact:true})).toBeVisible();
  await page.getByLabel('Monat', {exact:true}).fill(month);
  await page.getByLabel('Arbeitszeit Mitarbeiter', {exact:true}).selectOption('leo');
  await page.getByLabel('Verdienst für', {exact:true}).selectOption('leo');
  await page.getByLabel('Verdiensttag', {exact:true}).fill(day);
  await page.getByLabel('Statistiktag').fill(day);
  await expect(page.locator('.time-month')).toContainText(month);
  await expect(page.locator('.earnings-detail')).toContainText(day.slice(8) + '.' + day.slice(5, 7) + '.');
  await triggerRefresh(page, '/api/period?mode=month');
  await expect(page.getByLabel('Zeitraum', {exact:true})).toHaveValue(month);
  await expect(page.getByLabel('Monat', {exact:true})).toHaveValue(month);
  await expect(page.getByLabel('Arbeitszeit Mitarbeiter', {exact:true})).toHaveValue('leo');
  await expect(page.getByLabel('Verdienst für', {exact:true})).toHaveValue('leo');
  await expect(page.getByLabel('Verdiensttag', {exact:true})).toHaveValue(day);
  await expect(page.getByLabel('Statistiktag')).toHaveValue(day);
  await expect(page.locator('.time-month')).toContainText(month);
  await page.screenshot({path:evidence + '/statistik-selection-after-refresh.png', fullPage:true});

  await page.locator('.sidebar').getByRole('button', {name:'Lohnabrechnung', exact:true}).click();
  await expect(page.getByLabel('Abrechnungsmonat', {exact:true})).toBeVisible();
  await page.getByLabel('Abrechnungsmonat', {exact:true}).fill(month);
  await page.getByLabel('Verdienst für', {exact:true}).selectOption('leo');
  await page.getByLabel('Verdiensttag', {exact:true}).fill(day);
  await expect(page.locator('.payroll-month')).toContainText('Monatsabrechnung');
  await triggerRefresh(page, '/api/payroll-month');
  await expect(page.getByLabel('Abrechnungsmonat', {exact:true})).toHaveValue(month);
  await expect(page.getByLabel('Verdienst für', {exact:true})).toHaveValue('leo');
  await expect(page.getByLabel('Verdiensttag', {exact:true})).toHaveValue(day);
  await page.screenshot({path:evidence + '/lohnabrechnung-selection-after-refresh.png', fullPage:true});

  await page.getByRole('button', {name:'Abmelden'}).click();
  await login(page, 'Samira', '2345');
  await page.locator('.sidebar').getByRole('button', {name:'Statistik', exact:true}).click();
  await page.getByRole('button', {name:'Monat', exact:true}).click();
  await page.getByLabel('Zeitraum', {exact:true}).fill(month);
  await page.getByLabel('Verdiensttag', {exact:true}).fill(day);
  await page.getByLabel('Statistiktag').fill(day);
  await expect(page.getByRole('heading', {name:'Monatsübersicht'})).toBeVisible();
  await triggerRefresh(page, '/api/period?mode=month');
  await expect(page.getByRole('button', {name:'Monat', exact:true})).toHaveClass(/selected/);
  await expect(page.getByLabel('Zeitraum', {exact:true})).toHaveValue(month);
  await expect(page.getByLabel('Verdiensttag', {exact:true})).toHaveValue(day);
  await expect(page.getByLabel('Statistiktag')).toHaveValue(day);

  await page.getByRole('button', {name:'Abmelden'}).click();
  await login(page, 'Leo', '3456');
  await page.locator('.sidebar').getByRole('button', {name:'Verdienst', exact:true}).click();
  await expect(page.getByLabel('Abrechnungsmonat', {exact:true})).toBeVisible();
  await page.getByLabel('Abrechnungsmonat', {exact:true}).fill(month);
  await page.getByLabel('Verdiensttag', {exact:true}).fill(day);
  await expect(page.locator('.personal-earnings')).toContainText(month);
  await triggerRefresh(page, '/api/payroll-month');
  await expect(page.getByLabel('Abrechnungsmonat', {exact:true})).toHaveValue(month);
  await expect(page.getByLabel('Verdiensttag', {exact:true})).toHaveValue(day);
  await page.screenshot({path:evidence + '/verdienst-selection-after-refresh.png', fullPage:true});

  if (errors.length) throw new Error(errors.join('\n'));
  console.log('PASS Statistik, Lohnabrechnung and Verdienst keep the selected month, day and employee after location updates and state refresh.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(r => server.close(r));
  await app.locals.close();
  await rm(dir, {recursive:true, force:true});
}
