import {describe,it,expect} from 'vitest';
import {seatSelection,contact,bookingInput,pageInput,credentials,seatPrice,bookingReducer,showtimePricing} from '../packages/shared/index.js';
import {signature,verifySignature} from '../packages/shared/crypto.js';
const a='123e4567-e89b-42d3-a456-426614174000';
describe('shared schema',()=>{
 it('rejects duplicate seats',()=>expect(seatSelection.safeParse({showtimeId:a,seatIds:[a,a]}).success).toBe(false));
 it('accepts valid selection',()=>expect(seatSelection.safeParse({showtimeId:a,seatIds:[a]}).success).toBe(true));
 it('rejects empty seats',()=>expect(seatSelection.safeParse({showtimeId:a,seatIds:[]}).success).toBe(false));
 it('rejects invalid uuid',()=>expect(seatSelection.safeParse({showtimeId:'bad',seatIds:[a]}).success).toBe(false));
 it('rejects invalid phone',()=>expect(contact.safeParse({name:'Test',email:'a@b.com',phone:'abc'}).success).toBe(false));
 it('normalizes email',()=>expect(credentials.parse({email:'A@B.COM',password:'12345678'}).email).toBe('a@b.com'));
 it('caps page size',()=>expect(pageInput.safeParse({pageSize:101}).success).toBe(false));
 it('rejects negative quantities',()=>expect(bookingInput.safeParse({holdId:a,contact:{name:'Test',email:'a@b.com',phone:'0901234567'},combos:[{id:a,quantity:-1}]}).success).toBe(false));
});
describe('pricing',()=>{it.each([['regular','2D',10,75000],['vip','2D',10,100000],['couple','2D',10,155000],['regular','3D',10,105000],['regular','IMAX',10,135000],['regular','2D',18,85000],['vip','IMAX',19,170000],['regular','2D',17,75000]])('%s %s %i',(type,format,hour,want)=>expect(seatPrice(75000,type,format,hour)).toBe(want));});
describe('reducer',()=>{const init={seats:[],combos:[],hold:null};it('selects',()=>expect(bookingReducer(init,{type:'SEAT',id:a}).seats).toEqual([a]));it('toggles',()=>expect(bookingReducer({...init,seats:[a]},{type:'SEAT',id:a}).seats).toEqual([]));it('limits',()=>expect(bookingReducer({...init,seats:[1,2,3,4,5,6,7,8]},{type:'SEAT',id:9}).seats).toHaveLength(8));it('changes show',()=>expect(bookingReducer({...init,seats:[a]},{type:'SHOW',id:a}).seats).toEqual([]));it('stores hold',()=>expect(bookingReducer(init,{type:'HOLD',hold:{id:a}}).hold.id).toBe(a));it('stores combos',()=>expect(bookingReducer(init,{type:'COMBOS',combos:[{id:a,quantity:2}]}).combos).toHaveLength(1));it('resets',()=>expect(bookingReducer({...init,seats:[a]},{type:'RESET'})).toEqual(init));it('unknown',()=>expect(bookingReducer(init,{type:'none'})).toBe(init));});
describe('HMAC',()=>{const raw='{}',now=1700000000000,t=String(now),e='test',key='x'.repeat(32),sig=signature(raw,t,e,key);it.each([[raw,t,e,sig,key,now,true],['x',t,e,sig,key,now,false],[raw,t,e,sig,key,now+300001,false],[raw,t,e,sig,key,now-300001,false],[raw,t,'other',sig,key,now,false],[raw,t,e,'bad',key,now,false],[raw,t,e,sig,'other',now,false],[raw,'bad',e,sig,key,now,false]])('checks signature %#',(r,t,e,s,k,n,result)=>expect(verifySignature(r,t,e,s,k,n)).toBe(result));});

describe('configured seat prices', () => {
  const pricing = {
    seatSurcharges: {regular: 0, vip: 2000, couple: 4000},
    formatSurcharges: {'2D': 0, '3D': 3000, IMAX: 6000},
    timeSurcharges: [{fromHour: 22, toHour: 2, amount: 9000}],
  };
  it.each([
    ['regular', '2D', 21, 0],
    ['vip', '2D', 22, 11000],
    ['couple', '2D', 23, 13000],
    ['regular', '3D', 0, 12000],
    ['vip', 'IMAX', 1, 17000],
    ['vip', 'IMAX', 2, 8000],
    ['couple', '3D', 10, 7000],
    ['regular', '2D', 23, 9000],
  ])('quotes %s %s at %d', (type, format, hour, surcharge) => {
    expect(seatPrice(75000, type, format, hour, showtimePricing.parse(pricing))).toBe(75000 + surcharge);
  });
  it('rejects overlapping configured time windows', () => {
    const timeSurcharges = [...pricing.timeSurcharges, {fromHour: 0, toHour: 3, amount: 1000}];
    expect(showtimePricing.safeParse({...pricing, timeSurcharges}).success).toBe(false);
  });
});

describe('booking hold state', () => {
  const state = {showtimeId: 'a', seats: ['1', '2'], hold: {id: 'hold'}, combos: [{id: 'popcorn', quantity: 2}]};
  it('keeps the draft when releasing its hold', () => {
    expect(bookingReducer(state, {type: 'RELEASE_HOLD', id: 'hold'})).toEqual({...state, hold: null});
  });
  it('ignores a late release for an older hold', () => {
    expect(bookingReducer(state, {type: 'RELEASE_HOLD', id: 'older'})).toBe(state);
  });
  it('ignores a late result for a different showtime', () => {
    expect(bookingReducer(state, {type: 'HOLD', showtimeId: 'b', hold: {id: 'older'}})).toBe(state);
  });
  it('ignores reselecting the same showtime', () => {
    expect(bookingReducer(state, {type: 'SHOW', id: 'a'})).toBe(state);
  });
  it('keeps a held seat selected during polling or attempted edits', () => {
    expect(bookingReducer(state, {type: 'SEAT', id: '1'})).toBe(state);
    expect(bookingReducer(state, {type: 'UNAVAILABLE_SEATS', ids: ['1']})).toBe(state);
  });
  it('removes unavailable seats and keeps other unheld choices', () => {
    expect(bookingReducer({...state, hold: null}, {type: 'UNAVAILABLE_SEATS', ids: ['1']}))
      .toEqual({...state, seats: ['2'], hold: null});
  });
});
