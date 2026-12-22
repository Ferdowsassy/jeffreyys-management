import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReceipt} from './receipt-parser.js';
test('receipt parser selects customer address and final total rather than store address, item prices or VAT',()=>{
  const result=parseReceipt(`Example Burger
Storestraße 7
81245 München
Test Customer
Teststralle 80
81375 Munchen
Etage EG
RE / AN-Nr.: 9848 / 46
RECHNUNG
Deine Bestellnummer: ABC123
1 Burger 14,99 €
Rabatt -4,20 €
Rechnungsbetrag 56,93 €
7% MwSt. 56,93 € 3,72 €
Zahlungsart: Online bezahlt`);
  assert.deepEqual(result.draft,{address:'Teststraße 80',postalCode:'81375',city:'München',amount:56.93,payment:'online',orderNumber:'ABC123',platform:'instore'});
  assert.deepEqual(result.warnings,[]);
});
test('unknown or conflicting values remain blank and never default to online payment',()=>{
  const result=parseReceipt('Burger 12,99 €\nRechnungsbetrag 15,00 €\nGesamtbetrag 17,00 €');
  assert.equal(result.draft.payment,'');assert.equal(result.draft.amount,'');assert.equal(result.draft.address,'');
  assert.ok(result.warnings.some(w=>w.includes('Mehrere')));
  assert.equal(parseReceipt('Zahlungsart: Bar\nRechnungsbetrag\n1.234,56 €').draft.amount,1234.56);
  assert.equal(parseReceipt('Zahlungsart: Bar').draft.payment,'cash');
  assert.equal(parseReceipt('Zahlungsart: Bar\nOnline bezahlt').draft.payment,'');
  assert.equal(parseReceipt('RE / AN-Nr.: 9848 / 46').draft.orderNumber,'9848/46');
});

test('Uber Eats copies recognize provider payment and final discounted total without using store address',()=>{
  const result=parseReceipt(`Jeffreys Burger\nAltostr 7 81245 München\nJ. Customer\nAdresse: QR-Code\nRE / AN-Nr.: 10309 / 63\nRECHNUNG (KOPIE)\nUberEats (Jeffrey's Burger Aubing)\nDeine Bestellnummer: C21E5\nRabatt -25,80 €\nLieferpauschale 0,99 € B\nRechnungsbetrag 56,66 €\n7% MwSt. (B) 56,66 € 3,71 €\nZahlungsart: UberEats Onlinezahlung`);
  assert.equal(result.format,'Uber Eats');assert.equal(result.draft.payment,'online');assert.equal(result.draft.amount,56.66);assert.equal(result.draft.platform,'uber');
  assert.equal(result.draft.orderNumber,'C21E5');assert.equal(result.draft.address,'');
});
test('Lieferando receipts recognize explicit delivery address, alphanumeric order and Gesamt after discounts',()=>{
  const result=parseReceipt(`Jeffrey's Burger\nBestellung 6AAYB4RHEWQB\nLieferart Lieferung\nZahlung Barzahlung\nZahlungsstatus Unbezahlt\nKunde\nTest Customer\nLieferadresse\nTeststr. 10\n80999 München\nDE\nArtikel\n1 x Burger 16,99 €\nZwischensumme 62,77 €\nRabatt 12,55 €\nLiefergebühr 0,00 €\nGesamt 50,22 €\nAktion: LIEFERANDO (12,55 €)`);
  assert.equal(result.format,'Lieferando');assert.equal(result.draft.payment,'cash');assert.equal(result.draft.amount,50.22);assert.equal(result.draft.platform,'lieferando');
  assert.equal(result.draft.orderNumber,'6AAYB4RHEWQB');assert.equal(result.draft.address,'Teststr. 10');assert.equal(result.draft.postalCode,'80999');
  assert.deepEqual(result.warnings,[]);
});
