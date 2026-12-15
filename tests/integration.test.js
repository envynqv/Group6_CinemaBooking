import {describe,it,expect} from 'vitest';
import request from 'supertest';
import {randomBytes} from 'node:crypto';
const enabled=process.env.RUN_INTEGRATION==='1';const api=request(process.env.TEST_API_URL||'http://localhost:3000');
// Only run against a disposable Compose database: the tests create bookings and holds.
describe.runIf(enabled)('Core API integration',()=>{
 it('health',async()=>{await api.get('/health').expect(200)});
 it('rejects anonymous operations',async()=>{await api.get('/operations/stats').expect(401)});
 it('rejects a malformed JWT',async()=>{await api.get('/me').set('Authorization','Bearer invalid').expect(401)});
 it('rejects oversized page size',async()=>{await api.get('/movies?pageSize=101').expect(422)});
 it('rejects invalid webhook HMAC',async()=>{await api.post('/internal/payment-webhook').send({bookingId:'123e4567-e89b-42d3-a456-426614174000',type:'payment.succeeded'}).expect(401)});
 it('atomically rejects double holds',async()=>{const shows=(await api.get('/showtimes').expect(200)).body.items;expect(shows.length).toBeGreaterThan(0);const showtimeId=shows[0].id;const seats=(await api.get(`/showtimes/${showtimeId}/seats`).expect(200)).body.seats;const seatIds=[seats.find(s=>s.status==='available').id];const hold=()=>api.post('/holds').set('x-guest-token',randomBytes(32).toString('hex')).send({showtimeId,seatIds});const responses=await Promise.all([hold(),hold()]);expect(responses.map(r=>r.status).sort()).toEqual([201,409])});
});
