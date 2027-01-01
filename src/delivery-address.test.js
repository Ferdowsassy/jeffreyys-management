import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryAddressMissing} from './delivery-address.js';

test('manual receipts saved without an address are not treated as a missing delivery address', () => {
  assert.equal(deliveryAddressMissing({noAddress:true, address:'', city:'', postalCode:''}), false);
  assert.equal(deliveryAddressMissing({noAddress:true, address:'', city:'', postalCode:'80331', payment:'cash'}), false);
});

test('incomplete WinOrder addresses stay marked as missing', () => {
  assert.equal(deliveryAddressMissing({address:'Places-ID: ChIJExamplePlace123', city:'', postalCode:'', reviewIssues:['Lieferadresse ergänzen']}), true);
  assert.equal(deliveryAddressMissing({address:'', city:'', postalCode:'80802'}), true);
  assert.equal(deliveryAddressMissing({address:'Teststraße 12', city:'München', postalCode:'80802'}), false);
});
