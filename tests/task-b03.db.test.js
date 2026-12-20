import {randomUUID} from 'node:crypto';
import knex from 'knex';
import request from 'supertest';
import {SignJWT} from 'jose';
import {beforeAll,afterAll,describe,it,expect,vi} from 'vitest';
import {makeApp,routes,hash} from '@cinema/shared/server';
import {migrate} from '../services/api/src/db.js';
import {authModule} from '../services/api/src/auth.js';
import {catalog} from '../services/api/src/catalog.js';

const url=process.env.BOOKING_TEST_DATABASE_URL;
const schema='task_b03_'+randomUUID().replaceAll('-','');
describe.runIf(Boolean(url))('B03 showtime management with isolated PostgreSQL schema',()=>{
  let db,api;
  const key='j'.repeat(40);

  beforeAll(async()=>{
    vi.stubEnv('JWT_SECRET',key);
    db=knex({client:'pg',connection:url,searchPath:[schema]});
    await db.raw('create schema ??',[schema]);
    await migrate(db);
    const app=makeApp(db,'B03 test'),r=routes(app,'B03 test');
    const auth=authModule(db,r,(_req,_res,next)=>next());
    catalog(db,r,auth);r.finish();api=request(app);
  },30000);

  afterAll(async()=>{
    try{if(db)await db.raw('drop schema if exists ?? cascade',[schema]);}
    finally{await db?.destroy();vi.unstubAllEnvs();}
  });

  async function fixture(){
    const cinema=randomUUID(),room=randomUUID(),movie=randomUUID();
    await db('cinemas').insert({id:cinema,name:'B03 Cinema',address:'Test'});
    await db('rooms').insert({id:room,cinema_id:cinema,name:'B03 Room'});
    await db('movies').insert({id:movie,title:'B03 Movie',description:'Test',duration:120});
    return {cinema,room,movie};
  }

  async function token(role,cinema_id=null){
    const id=randomUUID();
    await db('users').insert({id,email:id+'@test.invalid',name:role,password_hash:hash('test'),
      role,cinema_id,verified:true});
    return 'Bearer '+await new SignJWT({role}).setProtectedHeader({alg:'HS256'}).setSubject(id)
      .setIssuer('cinema-core').setAudience('cinema-web').setIssuedAt()
      .setExpirationTime('15m').sign(new TextEncoder().encode(key));
  }

  function showtimeBody(f,start,endsAt){
    return {movie_id:f.movie,room_id:f.room,starts_at:start.toISOString(),
      ends_at:endsAt.toISOString(),format:'2D',base_price:75000};
  }

  it('rejects overlapping schedules and accepts a back-to-back schedule',async()=>{
    const f=await fixture(),admin=await token('admin');
    const start=new Date(Date.now()+48*60*60*1000),end=new Date(+start+2*60*60*1000);
    const create=body=>api.post('/showtimes').set('Authorization',admin).send(body);
    await create(showtimeBody(f,start,end)).expect(201);
    await create(showtimeBody(f,new Date(+start+30*60*1000),new Date(+end+30*60*1000))).expect(409);
    const adjacent=(await create(showtimeBody(f,end,new Date(+end+2*60*60*1000))).expect(201)).body;
    await api.delete('/showtimes/'+adjacent.id).set('Authorization',admin).expect(200);
  });

  it('edits draft shows, preserves the state machine, and blocks deleting booked shows',async()=>{
    const f=await fixture(),admin=await token('admin');
    const start=new Date(Date.now()+72*60*60*1000),end=new Date(+start+2*60*60*1000);
    const show=(await api.post('/showtimes').set('Authorization',admin)
      .send(showtimeBody(f,start,end)).expect(201)).body;
    const nextStart=new Date(+start+60*60*1000),nextEnd=new Date(+end+60*60*1000);
    await api.patch('/showtimes/'+show.id).set('Authorization',admin)
      .send({starts_at:nextStart.toISOString(),ends_at:nextEnd.toISOString()}).expect(200);
    await api.patch('/showtimes/'+show.id+'/status').set('Authorization',admin)
      .send({status:'started'}).expect(409);
    await api.patch('/showtimes/'+show.id+'/status').set('Authorization',admin)
      .send({status:'on_sale'}).expect(200);

    const holdId=randomUUID(),bookingId=randomUUID(),expires=new Date(Date.now()+60000);
    await db('holds').insert({id:holdId,showtime_id:show.id,owner:'test',expires_at:expires});
    await db('bookings').insert({id:bookingId,code:randomUUID().replaceAll('-','').slice(0,16),
      showtime_id:show.id,hold_id:holdId,owner:'test',contact:'{}',items:'[]',amount:0,
      status:'cancelled',expires_at:expires});
    await api.delete('/showtimes/'+show.id).set('Authorization',admin).expect(409);
  });

  it('scopes manager and staff showtime actions to their cinema',async()=>{
    const own=await fixture(),other=await fixture();
    const manager=await token('manager',own.cinema),staff=await token('staff',own.cinema);
    const start=new Date(Date.now()+96*60*60*1000),end=new Date(+start+2*60*60*1000);
    const show=(await api.post('/showtimes').set('Authorization',manager)
      .send(showtimeBody(own,start,end)).expect(201)).body;
    await api.post('/showtimes').set('Authorization',staff)
      .send(showtimeBody(other,new Date(+start+4*60*60*1000),new Date(+end+4*60*60*1000))).expect(404);
    await api.patch('/showtimes/'+show.id+'/status').set('Authorization',staff)
      .send({status:'on_sale'}).expect(200);

    const otherShow=(await api.post('/showtimes').set('Authorization',manager)
      .send(showtimeBody(own,new Date(+start+4*60*60*1000),new Date(+end+4*60*60*1000))).expect(201)).body;
    const outsider=await token('staff',other.cinema);
    await api.patch('/showtimes/'+otherShow.id+'/status').set('Authorization',outsider)
      .send({status:'on_sale'}).expect(404);
  });
});
