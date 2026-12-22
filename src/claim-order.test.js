import test from 'node:test';
import assert from 'node:assert/strict';
import {optimisticClaim} from './claim-order.js';

test('optimistic claim removes the available order and assigns it to the driver immediately', () => {
  const data = {
    availableOrders: [{id:'o1', status:'available', address:'Teststraße 1', amount:12}],
    orders: [],
    shifts: [{id:'s1', employeeId:'leo', end:null}],
  };
  const next = optimisticClaim(data, {id:'leo', role:'driver'}, {id:'o1'});
  assert.equal(next.availableOrders.length, 0);
  assert.equal(next.orders[0].employeeId, 'leo');
  assert.equal(next.orders[0].status, 'open');
  assert.equal(next.orders[0].shiftId, 's1');
  assert.equal(data.availableOrders.length, 1);
});
