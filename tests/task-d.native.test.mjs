import test from 'node:test';
import assert from 'node:assert/strict';
import {cancellationAllowed,checkinAllowed,sameCinema,seatCount,occupancy} from '../services/api/src/booking-policy.js';
import {signature,verifySignature} from '../packages/shared/crypto.js';

const now=1700000000000, hour=3600000;
const confirmed={status:'confirmed',checked_in_at:null};
const show=(offset,length=2*hour)=>({starts_at:new Date(now+offset),ends_at:new Date(now+offset+length)});
test('cancel exactly two hours before showtime',()=>assert.equal(cancellationAllowed(confirmed,show(2*hour),now),true));
test('cancel rejected one millisecond after cutoff',()=>assert.equal(cancellationAllowed(confirmed,show(2*hour-1),now),false));
test('cannot cancel checked-in ticket',()=>assert.equal(cancellationAllowed({...confirmed,checked_in_at:new Date(now)},show(3*hour),now),false));
test('cannot cancel pending/expired/cancelled bookings',()=>{for(const status of ['pending_payment','expired','cancelled'])assert.equal(cancellationAllowed({status},show(3*hour),now),false);});
test('check-in begins 30 minutes before showtime',()=>assert.equal(checkinAllowed(confirmed,show(30*60000),now),true));
test('check-in before window rejected',()=>assert.equal(checkinAllowed(confirmed,show(30*60000+1),now),false));
test('check-in allowed while movie is playing',()=>assert.equal(checkinAllowed(confirmed,show(-hour),now),true));
test('check-in after movie ends rejected',()=>assert.equal(checkinAllowed(confirmed,show(-2*hour-1),now),false));
test('second check-in rejected',()=>assert.equal(checkinAllowed({...confirmed,checked_in_at:new Date(now-1)},show(0),now),false));
test('unconfirmed ticket rejected for check-in',()=>assert.equal(checkinAllowed({status:'pending_payment'},show(0),now),false));
test('scope: admin any cinema, staff and manager assigned cinema, customer none',()=>{
  assert(sameCinema({role:'admin'},'A'));
  for(const role of ['staff','manager']){
    assert(sameCinema({role,cinema_id:'A'},'A'));
    assert(!sameCinema({role,cinema_id:'B'},'A'));
  }
  assert(!sameCinema({role:'customer',cinema_id:'A'},'A'));
});
test('ticket total excludes combos',()=>assert.equal(seatCount([{kind:'seat',quantity:2},{kind:'seat',quantity:1},{kind:'combo',quantity:5}]),3));
test('occupancy uses capacity, not order count',()=>assert.equal(occupancy(3,8),37.5));
test('occupancy with zero capacity is zero',()=>assert.equal(occupancy(0,0),0));
const raw='{"bookingId":"test","type":"payment.succeeded"}',key='x'.repeat(32),ts=String(now),event='pay-test',sig=signature(raw,ts,event,key);
test('payment webhook signed body accepted',()=>assert(verifySignature(raw,ts,event,sig,key,now)));
test('payment webhook rejects changed event/body/key',()=>{
  assert(!verifySignature(raw,ts,'refund-test',sig,key,now));
  assert(!verifySignature(raw+' ',ts,event,sig,key,now));
  assert(!verifySignature(raw,ts,event,sig,'y'.repeat(32),now));
});
test('payment webhook rejects stale and future timestamp',()=>{
  assert(!verifySignature(raw,ts,event,sig,key,now+300001));
  assert(!verifySignature(raw,ts,event,sig,key,now-300001));
});
test('payment webhook rejects malformed or oversized event id',()=>{
  const bad='bad.event';assert(!verifySignature(raw,ts,bad,signature(raw,ts,bad,key),key,now));
  assert(!verifySignature(raw,ts,'a'.repeat(129),sig,key,now));
});
test('payment webhook rejects noncanonical timestamps and missing signatures',()=>{
  assert(!verifySignature(raw,'1.7e12',event,signature(raw,'1.7e12',event,key),key,now));
  assert(!verifySignature(raw,ts,event,undefined,key,now));
});
