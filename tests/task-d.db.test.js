import {randomUUID,randomBytes,generateKeyPairSync} from 'node:crypto';
import knex from 'knex';
import request from 'supertest';
import {SignJWT} from 'jose';
import {beforeAll,afterAll,describe,it,expect,vi} from 'vitest';
import {makeApp,routes,signature,hash} from '@cinema/shared/server';
import {migrate} from '../services/api/src/db.js';
import {authModule} from '../services/api/src/auth.js';
import {bookingModule} from '../services/api/src/booking.js';
import {migratePayments,paymentService} from '../services/payment/src/payment-service.js';
import {migrateNotifications,buildNotificationApp} from '../services/notification/src/notification-service.js';

const url=process.env.BOOKING_TEST_DATABASE_URL;
const schema='task_d_'+randomUUID().replaceAll('-','');
describe.runIf(Boolean(url))('Task D with isolated PostgreSQL schema',()=>{
  let db,core,payment,privateKey,mail,notify;
  const key='d'.repeat(40), serviceKey='s'.repeat(40), guestSecret='g'.repeat(40);
  const guest=()=>randomBytes(32).toString('hex');
  async function webhook({bookingId,type,eventId}){
    const raw=JSON.stringify({bookingId,type}),time=String(Date.now());
    const r=await core.post('/internal/payment-webhook').set('content-type','application/json')
      .set('x-event-id',eventId).set('x-timestamp',time).set('x-signature',signature(raw,time,eventId,key)).send(raw);
    return r.status;
  }
  beforeAll(async()=>{
    vi.stubEnv('JWT_SECRET','j'.repeat(40));vi.stubEnv('WEBHOOK_SECRET',key);
    vi.stubEnv('SERVICE_API_KEY',serviceKey);vi.stubEnv('GUEST_SECRET',guestSecret);
    vi.stubEnv('WEB_ORIGIN','http://localhost:5173');vi.stubEnv('CORE_URL','http://core.test');
    const pair=generateKeyPairSync('ed25519');privateKey=pair.privateKey;
    vi.stubEnv('SERVICE_PUBLIC_KEY',pair.publicKey.export({format:'der',type:'spki'}).toString('base64'));
    db=knex({client:'pg',connection:url,searchPath:[schema]});
    await db.raw('create schema ??',[schema]);await migrate(db);
    await migratePayments(db);await migrateNotifications(db);
    const app=makeApp(db,'core-d-test'),r=routes(app,'Core D test');
    const auth=authModule(db,r,(_req,_res,next)=>next());
    bookingModule(db,r,auth);r.finish();core=request(app);
    payment=paymentService(db,{deliver:webhook});
    mail=vi.fn(async()=>({messageId:'ok'}));
    notify=request(buildNotificationApp(db,{mail:{sendMail:mail}}));
  },30000);
  afterAll(async()=>{try{if(db)await db.raw('drop schema if exists ?? cascade',[schema]);}
    finally{await db?.destroy();vi.unstubAllEnvs();}});
  async function fixture({status='pending_payment',startsIn=24*3600000,expired=false}={}){
    const cinema=randomUUID(),room=randomUUID(),movie=randomUUID(),showtime=randomUUID(),hold=randomUUID(),bookingId=randomUUID();
    const seats=[randomUUID(),randomUUID(),randomUUID()],g=guest(),expires=new Date(Date.now()+(expired?-1000:120000));
    await db('cinemas').insert({id:cinema,name:'Rạp D',address:'Test'});
    await db('rooms').insert({id:room,cinema_id:cinema,name:'Phòng D'});
    await db('movies').insert({id:movie,title:'Phim D',duration:120,description:'Test'});
    const starts=new Date(Date.now()+startsIn);
    await db('showtimes').insert({id:showtime,room_id:room,movie_id:movie,starts_at:starts,ends_at:new Date(+starts+7200000),format:'2D',status:'on_sale',base_price:75000});
    await db('seats').insert(seats.map((id,i)=>({id,room_id:room,row_label:'A',number:i+1,type:'regular'})));
    const {createHmac}=await import('node:crypto');
    const owner='guest:'+createHmac('sha256',guestSecret).update(g).digest('hex');
    await db('holds').insert({id:hold,showtime_id:showtime,owner,expires_at:expires});
    const code=randomBytes(8).toString('hex').toUpperCase();
    const items=[...seats.slice(0,2).map((id,i)=>({kind:'seat',id,name:'A'+(i+1),quantity:1,price:75000})),
      {kind:'combo',id:randomUUID(),name:'Combo',quantity:1,price:50000}];
    await db('bookings').insert({id:bookingId,code,showtime_id:showtime,hold_id:hold,owner,
      contact:JSON.stringify({name:'Khách D',email:'d-test@cinema.test',phone:'0901234567'}),
      items:JSON.stringify(items),amount:200000,status,expires_at:expires});
    await db('seat_claims').insert(seats.slice(0,2).map(id=>({showtime_id:showtime,seat_id:id,hold_id:hold,
      booking_id:bookingId,status:status==='confirmed'?'sold':'held',expires_at:expires})));
    return {cinema,room,movie,showtime,bookingId,code,g,items,expires,contract:{
      bookingId,bookingCode:code,amount:200000,currency:'VND',holdExpiresAt:expires.toISOString(),
      customerEmail:'d-test@cinema.test',items,idempotencyKey:bookingId,
      callbackUrl:'http://core.test/internal/payment-webhook',outcome:'success'
    }};
  }
  async function token(role,cinema){
    const u=randomUUID();await db('users').insert({id:u,email:u+'@cinema.test',name:role,
      password_hash:hash('not-a-login'),role,cinema_id:cinema||null,verified:true});
    return 'Bearer '+await new SignJWT({role}).setProtectedHeader({alg:'HS256'}).setSubject(u)
      .setIssuer('cinema-core').setAudience('cinema-web').setIssuedAt().setExpirationTime('15m')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));
  }
  const booking=f=>db('bookings').where({id:f.bookingId}).first();
  const outbox=f=>db('notification_outbox').whereRaw("payload->>'text' LIKE ?",['%'+f.code+'%']);

  it('failure can retry, success confirms once, duplicate event sends one QR email',async()=>{
    const f=await fixture();
    expect((await payment.pay({...f.contract,outcome:'failure'})).status).toBe('failed');
    expect((await booking(f)).status).toBe('pending_payment');
    expect((await payment.pay(f.contract)).status).toBe('paid');
    expect((await payment.pay(f.contract)).status).toBe('paid');
    expect((await booking(f)).status).toBe('confirmed');
    expect(await outbox(f)).toHaveLength(1);
    expect(await db('seat_claims').where({booking_id:f.bookingId,status:'sold'})).toHaveLength(2);
    await core.post('/bookings/'+f.bookingId+'/pay').set('x-guest-token',f.g).send({outcome:'success'}).expect(200);
  });
  it('persists paid intention when callback response is lost; retry reconciles same event',async()=>{
    const f=await fixture();let first=true;const ids=[];
    const svc=paymentService(db,{deliver:async args=>{ids.push(args.eventId);const code=await webhook(args);if(first){first=false;throw Error('connection lost');}return code;}});
    expect((await svc.pay(f.contract)).status).toBe('pay_pending');
    expect((await booking(f)).status).toBe('confirmed');
    expect((await svc.reconcile(f.bookingId)).status).toBe('paid');
    expect(ids[0]).toBe(ids[1]);expect(await outbox(f)).toHaveLength(1);
  });
  it('rejects expired bookings, no sales',async()=>{
    const f=await fixture({expired:true});
    await expect(payment.pay(f.contract)).rejects.toMatchObject({status:409});
    expect((await booking(f)).status).not.toBe('confirmed');
  });
  it('refund twice releases sold seats once and creates one cancellation email',async()=>{
    const f=await fixture();await payment.pay(f.contract);
    expect((await payment.refund(f.bookingId)).status).toBe('refunded');
    expect((await payment.refund(f.bookingId)).status).toBe('refunded');
    expect((await booking(f)).status).toBe('cancelled');
    expect(await db('seat_claims').where({booking_id:f.bookingId})).toHaveLength(0);
    expect(await outbox(f)).toHaveLength(2);
    await core.post('/tickets/'+f.code+'/cancel').send({email:'d-test@cinema.test'}).expect(200);
  });
  it('public lookup omits owner and contact; guest cancel checks email',async()=>{
    const f=await fixture();await payment.pay(f.contract);
    const result=(await core.get('/tickets/'+f.code).expect(200)).body;
    expect(result).not.toHaveProperty('contact');expect(result).not.toHaveProperty('owner');
    expect(result).not.toHaveProperty('user_id');
    await core.post('/tickets/'+f.code+'/cancel').send({email:'wrong@cinema.test'}).expect(404);
    await core.post('/bookings/'+f.bookingId+'/cancel').set('x-guest-token',guest()).expect(404);
  });
  it('rejects cancellation within two hours, keeps seats',async()=>{
    const f=await fixture({startsIn:3600000});await payment.pay(f.contract);
    await core.post('/bookings/'+f.bookingId+'/cancel').set('x-guest-token',f.g).expect(409);
    expect((await payment.refund(f.bookingId)).status).toBe('paid');
    expect((await booking(f)).status).toBe('confirmed');
  });
  it('staff audience/check-in is scoped, check-in is single-use',async()=>{
    const f=await fixture({status:'confirmed',startsIn:10*60000});
    const staff=await token('staff',f.cinema),customer=await token('customer'),wrong=await token('staff',(await fixture()).cinema);
    await core.get('/operations/showtimes/'+f.showtime+'/audience').set('Authorization',customer).expect(403);
    await core.get('/operations/showtimes/'+f.showtime+'/audience').set('Authorization',wrong).expect(404);
    const list=(await core.get('/operations/showtimes/'+f.showtime+'/audience').set('Authorization',staff).expect(200)).body;
    expect(list.total).toBe(1);expect(list.items[0]).toMatchObject({code:f.code,tickets:2});
    expect(list.items[0]).not.toHaveProperty('email');
    await core.post('/tickets/'+f.code+'/check-in').set('Authorization',wrong).expect(404);
    await core.post('/tickets/'+f.code+'/check-in').set('Authorization',staff).expect(200);
    await core.post('/tickets/'+f.code+'/check-in').set('Authorization',staff).expect(409);
  });
  it('dashboard separates bookings, seats, revenue and occupancy; scope and filters',async()=>{
    const f=await fixture({status:'confirmed'}),manager=await token('manager',f.cinema),staff=await token('staff',f.cinema);
    const other=await fixture({status:'confirmed'});
    await core.get('/operations/stats').set('Authorization',staff).expect(403);
    const rows=(await core.get('/operations/stats?movieId='+f.movie).set('Authorization',manager).expect(200)).body;
    expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({bookings:1,tickets:2,capacity:3,revenue:200000,occupancyRate:66.67});
    expect((await core.get('/operations/stats?cinemaId='+other.cinema).set('Authorization',manager).expect(200)).body).toEqual([]);
    expect((await core.get('/operations/stats?from=2099-01-01').set('Authorization',manager).expect(200)).body).toEqual([]);
  });
  it('rejects webhook bad HMAC and stale timestamp',async()=>{
    const f=await fixture(),raw=JSON.stringify({bookingId:f.bookingId,type:'payment.succeeded'}),event='test-'+f.bookingId;
    for(const [time,sig] of [[String(Date.now()),'bad'],[String(Date.now()-600000),null]]){
      await core.post('/internal/payment-webhook').set('content-type','application/json').set('x-event-id',event)
        .set('x-timestamp',time).set('x-signature',sig||signature(raw,time,event,key)).send(raw).expect(401);
    }
    expect((await booking(f)).status).toBe('pending_payment');
  });
  async function serviceJwt({scope='email:send',aud='cinema-notification',exp='60s',includeExpiry=true}={}){
    let jwt=new SignJWT({scope}).setProtectedHeader({alg:'EdDSA'}).setIssuer('cinema-core').setAudience(aud).setIssuedAt();
    if(includeExpiry)jwt=jwt.setExpirationTime(exp);return jwt.sign(privateKey);
  }
  const emailPayload=()=>({id:randomUUID(),to:'d-test@cinema.test',subject:'Vé test',text:'Mã đặt chỗ',qr:'ABCDEF0123456789'});
  it('notification requires API key and EdDSA audience/scope/expiry',async()=>{
    const body=emailPayload(),valid=await serviceJwt();
    await notify.post('/internal/email').set('Authorization','Bearer '+valid).send(body).expect(401);
    for(const jwt of [await serviceJwt({scope:'wrong'}),await serviceJwt({aud:'wrong'}),await serviceJwt({exp:1}),await serviceJwt({includeExpiry:false})]){
      await notify.post('/internal/email').set('x-api-key',serviceKey).set('Authorization','Bearer '+jwt).send(body).expect(401);
    }
  });
  it('notification sends QR attachment once for replayed ID',async()=>{
    const body=emailPayload(),jwt=await serviceJwt();mail.mockClear();
    for(let i=0;i<2;i++)await notify.post('/internal/email').set('x-api-key',serviceKey).set('Authorization','Bearer '+jwt).send(body).expect(200);
    expect(mail).toHaveBeenCalledTimes(1);
    expect(mail.mock.calls[0][0].attachments[0].filename).toBe('ticket-qr.png');
    expect(Buffer.isBuffer(mail.mock.calls[0][0].attachments[0].content)).toBe(true);
  });
  it('failed SMTP can be retried with same ID',async()=>{
    const body=emailPayload(),jwt=await serviceJwt();mail.mockClear();mail.mockRejectedValueOnce(Error('SMTP down'));
    await notify.post('/internal/email').set('x-api-key',serviceKey).set('Authorization','Bearer '+jwt).send(body).expect(500);
    await notify.post('/internal/email').set('x-api-key',serviceKey).set('Authorization','Bearer '+jwt).send(body).expect(200);
    expect(mail).toHaveBeenCalledTimes(2);
  });
});
