import {chromium,expect} from '@playwright/test';
import {mkdtemp,rm,readFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import express from 'express';
import {createApp} from '../server/app.js';
import {orderWorkDate,shiftsById} from '../shared/daily-stats.js';

const dir=await mkdtemp(tmpdir()+'/jeffreyys-order-payments-');
const credentials={username:'test-winorder',password:'isolated-ui-winorder-password-123456'};
const app=await createApp({demo:true,dataFile:dir+'/state.json',winorder:credentials});
app.use(express.static(resolve('dist')));
const server=app.listen(0,'127.0.0.1');
await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port;
const errors=[];
let browser;
async function login(name,pin,mobile=false) {
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},timezoneId:'Europe/Berlin'});
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await page.getByRole('button',{name:new RegExp(name)}).click();
  await page.getByLabel('PIN',{exact:true}).fill(pin);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  await page.locator('.sidebar').waitFor({state:'attached'});
  return {page,context};
}
async function nav(page,name) {
  if(page.viewportSize().width<768)await page.getByRole('button',{name:'Menü',exact:true}).click();
  name=({Geld:'Lohnabrechnung',Tour:'Meine Tour',Belege:'Meine Belege'})[name] || name;
  await page.locator('.sidebar').getByRole('button',{name:new RegExp('^'+name+'(?:\\s*\\d+)?$')}).click();
}
async function fits(page) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
}
try {
  browser=await chromium.launch({headless:true});
  const chef=await login('Alex','1234');
  await nav(chef.page,'Geld');
  const row=chef.page.getByRole('row').filter({has:chef.page.getByRole('button',{name:'Samira',exact:true})});
  const payrollCard=chef.page.locator('.payroll-card').filter({hasText:'Samira'});
  const openPayment=async()=>{
    if(await payrollCard.isVisible()) await payrollCard.getByRole('button',{name:'Auszahlung erfassen',exact:true}).click();
    else await row.getByRole('button',{name:'Auszahlung erfassen',exact:true}).click();
  };
  const dialog=chef.page.getByRole('dialog',{name:'Gehalt ausgezahlt · Samira',exact:true});
  await openPayment();
  await expect(dialog).toBeInViewport();
  await expect(dialog.getByLabel('Ausgezahlter Betrag (€)',{exact:true})).toBeFocused();
  await dialog.getByRole('button',{name:'Abbrechen',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(app.locals.store.read().salaryPayments).toHaveLength(0);
  await openPayment();
  await dialog.getByLabel('Ausgezahlter Betrag (€)',{exact:true}).fill('100000');
  await dialog.getByRole('button',{name:'Erfolgte Auszahlung bestätigen',exact:true}).click();
  expect(await dialog.getByLabel('Ausgezahlter Betrag (€)',{exact:true}).evaluate(input=>input.validity.rangeOverflow)).toBe(true);
  expect(app.locals.store.read().salaryPayments).toHaveLength(0);
  await dialog.getByLabel('Ausgezahlter Betrag (€)',{exact:true}).fill('1');
  await dialog.getByLabel('Zahlungsart',{exact:true}).selectOption('cash');
  await dialog.getByLabel('Notiz',{exact:true}).fill('UI-Auszahlung');
  const saved=chef.page.waitForResponse(response=>response.url()===base+'/api/action' && response.request().postDataJSON()?.type==='recordSalaryPayment');
  await dialog.getByRole('button',{name:'Erfolgte Auszahlung bestätigen',exact:true}).click();
  const response=await saved;
  expect(response.status()).toBe(200);
  await expect(dialog).toHaveCount(0);
  expect(app.locals.store.read().salaryPayments).toHaveLength(1);
  const payment=app.locals.store.read().salaryPayments[0];
  expect(payment.amount).toBe(1);expect(payment.method).toBe('cash');
  // A replay of the same successful request cannot record a second payout.
  expect((await chef.context.request.post(base+'/api/action',{data:response.request().postDataJSON()})).status()).toBe(200);
  expect(app.locals.store.read().salaryPayments).toHaveLength(1);
  await chef.page.reload();await chef.page.locator('.sidebar').waitFor({state:'attached'});await nav(chef.page,'Geld');
  await expect(chef.page.getByText('UI-Auszahlung',{exact:true})).toBeVisible();
  await chef.page.setViewportSize({width:390,height:844});
  await expect(chef.page.locator('.sidebar')).not.toBeInViewport();
  await openPayment();await expect(dialog).toBeInViewport();
  await fits(chef.page);
  await dialog.screenshot({path:tmpdir()+'/jeffreyys-payment-mobile.png'});
  await chef.page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
  console.log('PASS payout dialog opens in view, validates, saves, survives reload, rejects duplicate recording, and fits mobile.');

  const kitchen=await login('Samira','2345'), driver=await login('Leo','3456',true), other=await login('Mia','4567');
  for(const session of [kitchen,driver,other])await nav(session.page,'Bestellungen');
  await nav(chef.page,'Bestellungen');
  for(const session of [kitchen,driver,other])await expect(session.page.locator('.delivery-board')).toHaveCount(0);
  const sample=JSON.parse(await readFile(new URL('./fixtures/winorder-detailed.json',import.meta.url),'utf8'));
  const now=new Date().toISOString();
  sample.OrderList.CreateDateTime=now;sample.OrderList.Order.ServerData.CreateDateTime=now;
  const imported=await fetch(base+'/sendorder',{method:'POST',headers:{authorization:'Basic '+Buffer.from(credentials.username+':'+credentials.password).toString('base64')},body:Buffer.from(JSON.stringify(sample))});
  expect(imported.status).toBe(200);await imported.json();
  for(const session of [kitchen,driver,other]) {
    await expect(session.page.getByRole('heading',{name:'Teststraße 12',exact:true})).toBeVisible();
    await expect(session.page.getByText('Frau Erika Mustermann',{exact:true})).toBeVisible();
    await expect(session.page.getByRole('link',{name:'Anrufen: +49 89123456',exact:true})).toBeVisible();
    if(session!==kitchen) {
      await expect(session.page.getByText('Bestellte Artikel',{exact:true})).toHaveCount(0);
      await expect(session.page.getByText('Alle Bestellangaben',{exact:true})).toHaveCount(0);
      await expect(session.page.getByText('2 × Cheeseburger · Groß',{exact:true})).toHaveCount(0);
    }
  }
  await expect(kitchen.page.getByRole('button',{name:'Übernehmen',exact:true})).toHaveCount(0);
  const card=driver.page.locator('.order-queue-card').filter({has:driver.page.getByRole('heading',{name:'Teststraße 12',exact:true})});
  for(const [label,parameter] of [['Google Maps öffnen','destination'],['Waze öffnen','q']]) {
    const href=new URL(await card.getByRole('link',{name:label,exact:true}).getAttribute('href'));
    expect(href.searchParams.get(parameter)).toBe('Teststraße 12, 80802 München');
    if(parameter==='q')expect(href.searchParams.get('navigate')).toBe('yes');
  }
  await expect(kitchen.page.getByText('2 × Cheeseburger · Groß',{exact:true})).toBeVisible();
  await expect(kitchen.page.getByText('2 × Extra Käse',{exact:true})).toBeVisible();
  const chefCard=chef.page.locator('.order-queue-card').filter({has:chef.page.getByRole('heading',{name:'Teststraße 12',exact:true})});
  await chefCard.getByText('Bestellte Artikel',{exact:true}).click();
  await expect(chefCard.getByText('2 × Cheeseburger · Groß',{exact:true})).toBeVisible();
  await chefCard.getByText('Alle Bestellangaben',{exact:true}).click();
  for(const value of ['Testgutschein','TEST-PORTAL-100','Rechnungsstraße'])await expect(chefCard.getByText(value,{exact:true}).first()).toBeVisible();
  await chefCard.getByText('Alle Bestellangaben',{exact:true}).click();
  await nav(chef.page,'Kunden');
  const search=chef.page.getByRole('searchbox',{name:'Kunden suchen',exact:true});
  for(const query of ['Erika','+49 89123456','erika@example.com','C00077','Teststraße']) {
    await search.fill(query);
    await expect(chef.page.getByText('Frau Erika Mustermann',{exact:true})).toBeVisible();
  }
  await expect(chef.page.getByRole('link',{name:'erika@example.com',exact:true})).toHaveAttribute('href','mailto:erika@example.com');
  await expect(chef.page.getByText('Kd.-Nr. C00077',{exact:true})).toBeVisible();
  await chef.page.getByText('Lieferdetails',{exact:true}).click();
  await expect(chef.page.getByText(/2. Stock/)).toBeVisible();
  await fits(chef.page);
  await chef.page.locator('.customer-directory').screenshot({path:tmpdir()+'/jeffreyys-customers-mobile.png'});
  await chef.page.setViewportSize({width:1440,height:900});await fits(chef.page);
  await chef.page.locator('.customer-directory').screenshot({path:tmpdir()+'/jeffreyys-customers-desktop.png'});
  await search.fill('unbekannter Kunde');await expect(chef.page.getByText('Keine passenden Kunden.',{exact:true})).toBeVisible();
  await nav(chef.page,'Bestellungen');
  console.log('PASS chef customer names, contact links, customer number, delivery notes, search and responsive layout.');
  expect((await card.boundingBox()).height).toBeLessThan(800);
  await fits(driver.page);await card.screenshot({path:tmpdir()+'/jeffreyys-order-details-mobile.png'});
  await card.getByRole('button',{name:'Übernehmen',exact:true}).click();
  await expect(card).toHaveCount(0);
  await expect(driver.page.getByText('Bestellung übernommen.',{exact:true})).toBeVisible();
  await expect(driver.page.getByRole('heading',{name:'Verfügbare Bestellungen',exact:true})).toBeVisible();
  await expect(driver.page.getByRole('heading',{name:'Meine Tour',exact:true})).toHaveCount(0);
  for(const session of [kitchen,other]) {
    await expect(session.page.locator('.delivery-board')).toHaveCount(0);
    await expect(session.page.getByRole('heading',{name:'Teststraße 12',exact:true})).toHaveCount(0);
    expect((await (await session.context.request.get(base+'/api/state')).json()).deliveryBoard).toEqual([]);
  }
  await expect(chef.page.locator('.delivery-board-card').filter({hasText:'Teststraße 12'}).getByRole('heading',{name:'Leo',exact:true})).toBeVisible();
  await chef.page.locator('.delivery-board').screenshot({path:tmpdir()+'/jeffreyys-chef-assignment.png'});
  await nav(driver.page,'Tour');
  await expect(driver.page.getByText('Frau Erika Mustermann',{exact:true})).toBeVisible();
  await expect(driver.page.getByRole('link',{name:'Waze öffnen',exact:true})).toBeVisible();
  await expect(driver.page.getByText('Preis laut Kasse: 12.50',{exact:true})).toHaveCount(0);
  await expect(driver.page.getByText('Bestellte Artikel',{exact:true})).toHaveCount(0);
  await expect(driver.page.getByText('Alle Bestellangaben',{exact:true})).toHaveCount(0);
  await fits(driver.page);
  await driver.page.getByRole('button',{name:'Zugestellt',exact:true}).click();
  await expect(chef.page.locator('.delivery-board-card').getByText('Zugestellt',{exact:true})).toBeVisible();
  await nav(driver.page,'Belege');
  await driver.page.getByText('Bestelldetails',{exact:true}).click();
  await expect(driver.page.getByText('Frau Erika Mustermann',{exact:true})).toBeVisible();
  await expect(driver.page.getByText('Bestellte Artikel',{exact:true})).toHaveCount(0);
  await expect(driver.page.getByText('Alle Bestellangaben',{exact:true})).toHaveCount(0);
  console.log('PASS role-specific order details in queue, tour and receipts, navigation, immediate claiming and chef-only assignment board.');
  await nav(driver.page,'Bestellungen');
  for(const place of [false,true]) {
    const uber={OrderList:{CreateDateTime:new Date().toISOString(),Order:{OrderID:'UBER-UI-'+place,StoreData:{StoreId:'1'},
      Customer:{DeliveryAddress:{FirstName:'A.',LastName:'Test',Street:place?'Places-ID: ChIJExamplePlace123':'Uberstraße',...(place?{}:{HouseNo:'12',City:'81249 München, Deutschland'}),PhoneNo:'--',AddAddress:'2. Etage'}},
      AddInfo:{PaymentType:'UberEats Onlinezahlung',Total:'25.50'},
      ArticleList:{Article:[{Count:'1',Price:'0',Comment:'Bitte kurz klingeln'},{Count:'1',Price:'0',Comment:'Deine Bestellnummer: AB123'},{Count:'1',Price:'0',Comment:'Tel. +49 32 211076159 (123 45 678)'}]}}}};
    const sent=await fetch(base+'/sendorder',{method:'POST',headers:{authorization:'Basic '+Buffer.from(credentials.username+':'+credentials.password).toString('base64')},body:JSON.stringify(uber)});
    expect(sent.status).toBe(200);await sent.json();
    const uberCard=driver.page.locator('.order-queue-card').filter({has:driver.page.getByRole('heading',{name:place?'Adresse unvollständig':'Uberstraße 12',exact:true})});
    await expect(uberCard.getByRole('link',{name:'Anrufen: +49 32 211076159',exact:true})).toBeVisible();
    await expect(uberCard.getByText('AB123',{exact:true})).toBeVisible();
    await expect(uberCard).toContainText('Bitte kurz klingeln');await expect(uberCard).toContainText('Telefon-Zugangscode: 123 45 678');
    const map=new URL(await uberCard.getByRole('link',{name:'Google Maps öffnen',exact:true}).getAttribute('href'));
    if(place) {
      expect(map.searchParams.get('destination_place_id')).toBe('ChIJExamplePlace123');
      await expect(uberCard.getByRole('link',{name:'Waze öffnen',exact:true})).toHaveCount(0);
      await uberCard.screenshot({path:tmpdir()+'/jeffreyys-uber-place-mobile.png'});
    } else {
      await expect(uberCard).toContainText('81249 München');
      expect(map.searchParams.get('destination')).toBe('Uberstraße 12, 81249 München');
    }
    await fits(driver.page);
  }
  console.log('PASS Uber PLZ, portal reference, masked telephone/access code, notes and Places-ID navigation on mobile.');
  const placeCard=driver.page.locator('.order-queue-card').filter({has:driver.page.getByRole('heading',{name:'Adresse unvollständig',exact:true})});
  await expect(placeCard.getByText('Angaben fehlen',{exact:true})).toBeVisible();
  await expect(placeCard.getByRole('button',{name:'Übernehmen',exact:true})).toBeEnabled();
  await expect(placeCard).not.toContainText('Places-ID:');
  await mkdir('/opt/cursor/artifacts',{recursive:true});
  await placeCard.screenshot({path:'/opt/cursor/artifacts/queue_incomplete_address_mobile.png'});
  const chefPlace=chef.page.locator('.order-queue-card').filter({has:chef.page.getByRole('heading',{name:'Adresse unvollständig',exact:true})});
  await expect(chefPlace.getByRole('button',{name:'Fahrer zuordnen',exact:true})).toBeEnabled();
  await placeCard.getByRole('button',{name:'Übernehmen',exact:true}).click();
  await expect(placeCard).toHaveCount(0);
  await expect(driver.page.getByText('Bestellung übernommen.',{exact:true})).toBeVisible();
  await expect(driver.page.getByRole('heading',{name:'Verfügbare Bestellungen',exact:true})).toBeVisible();
  await expect(driver.page.getByRole('heading',{name:'Meine Tour',exact:true})).toHaveCount(0);
  await nav(driver.page,'Tour');
  const delivery=driver.page.locator('.delivery-card').filter({has:driver.page.getByRole('heading',{name:/Adresse unvollständig/})});
  await expect(delivery.getByText('Adresse fehlt',{exact:true})).toBeVisible();
  await expect(delivery.getByText('Die Lieferadresse fehlt. Bitte Straße, PLZ und Ort eintragen, bevor du zustellst.',{exact:true})).toBeVisible();
  await expect(delivery.getByText('Adresse eintragen',{exact:true})).toBeVisible();
  await expect(delivery.getByLabel('Straße & Hausnummer',{exact:true})).toBeVisible();
  await expect(delivery).not.toContainText('Places-ID:');
  await expect(driver.page.getByText('Bestellung übernommen.',{exact:true})).toHaveCount(0,{timeout:10000});
  await delivery.getByText('Adresse eintragen',{exact:true}).scrollIntoViewIfNeeded();
  await delivery.screenshot({path:'/opt/cursor/artifacts/tour_incomplete_address_mobile.png'});
  await delivery.getByLabel('Straße & Hausnummer',{exact:true}).fill('Placestraße 12');
  await delivery.getByLabel('PLZ',{exact:true}).fill('80802');
  await delivery.getByLabel('Ort',{exact:true}).fill('München');
  await delivery.getByRole('button',{name:'Adresse speichern',exact:true}).click();
  const filled=driver.page.locator('.delivery-card').filter({has:driver.page.getByRole('heading',{name:/Placestraße 12/})});
  await expect(filled).toBeVisible();
  await expect(filled).toContainText(/Liefergeld\s+2,50/);
  const filledMap=new URL(await filled.getByRole('link',{name:'Google Maps öffnen',exact:true}).getAttribute('href'));
  expect(filledMap.searchParams.get('destination')).toBe('Placestraße 12, 80802 München');
  await expect(filled.getByRole('link',{name:'Waze öffnen',exact:true})).toBeVisible();
  await filled.getByRole('button',{name:'Zugestellt',exact:true}).click();
  await expect(filled).toHaveCount(0);
  await nav(driver.page,'Verdienst');
  const {orders,shifts}=app.locals.store.read();
  const order=orders.find(o=>o.orderNumber==='UBER-UI-true');
  await driver.page.getByLabel('Verdiensttag',{exact:true}).fill(orderWorkDate(order,shiftsById(shifts)));
  await expect(driver.page.locator('.earnings-orders li').filter({hasText:'Bestellung AB123'})).toContainText('2,50');
  await fits(driver.page);
  const assignUber={OrderList:{CreateDateTime:new Date().toISOString(),Order:{OrderID:'UBER-UI-assign',StoreData:{StoreId:'1'},
    Customer:{DeliveryAddress:{FirstName:'A.',LastName:'Test',Street:'Places-ID: ChIJAssignPlace123',PhoneNo:'--',AddAddress:'2. Etage'}},
    AddInfo:{PaymentType:'UberEats Onlinezahlung',Total:'25.50'},
    ArticleList:{Article:[{Count:'1',Price:'0',Comment:'Bitte kurz klingeln'},{Count:'1',Price:'0',Comment:'Deine Bestellnummer: CD456'},{Count:'1',Price:'0',Comment:'Tel. +49 32 211076159 (123 45 678)'}]}}}};
  const assignedSend=await fetch(base+'/sendorder',{method:'POST',headers:{authorization:'Basic '+Buffer.from(credentials.username+':'+credentials.password).toString('base64')},body:JSON.stringify(assignUber)});
  expect(assignedSend.status).toBe(200);await assignedSend.json();
  await nav(chef.page,'Bestellungen');
  const assignCard=chef.page.locator('.order-queue-card').filter({has:chef.page.getByRole('heading',{name:'Adresse unvollständig',exact:true})});
  await expect(assignCard.getByRole('button',{name:'Fahrer zuordnen',exact:true})).toBeEnabled();
  await assignCard.getByLabel('Fahrer für Bestellung CD456',{exact:true}).selectOption('leo');
  await assignCard.getByRole('button',{name:'Fahrer zuordnen',exact:true}).click();
  await expect(assignCard).toHaveCount(0);
  await nav(driver.page,'Tour');
  const assignedTour=driver.page.locator('.delivery-card').filter({has:driver.page.getByRole('heading',{name:/Adresse unvollständig/})});
  await expect(assignedTour.getByText('Adresse eintragen',{exact:true})).toBeVisible();
  console.log('PASS driver claims an incomplete Uber address, adds it on the tour, and the chef can assign another incomplete order.');
  if(errors.length)throw new Error(errors.join('\n'));
} finally {
  await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));
  await app.locals.close();await rm(dir,{recursive:true,force:true});
}
