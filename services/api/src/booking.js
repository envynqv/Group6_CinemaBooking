import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {id,paymentInput,email} from '@cinema/shared';
import {fail,serviceCall,verifySignature,secret} from '@cinema/shared/server';
import {bookingSeats} from './booking-seats.js';
import {cancellationAllowed,checkinAllowed,sameCinema,seatCount} from './booking-policy.js';
import {operationsD} from './operations-d.js';

const params=z.object({id});
const codeParams=z.object({code:z.string().regex(/^[A-F0-9]{16}$/)});
const dto=b=>({id:b.id,code:b.code,status:b.status,amount:b.amount,items:b.items,
  expiresAt:b.expires_at,checkedInAt:b.checked_in_at});

export async function expire(db){
  const now=new Date();
  await db.transaction(async t=>{
    await t('bookings').where({status:'pending_payment'}).where('expires_at','<=',now).update({status:'expired'});
    await t('seat_claims').where({status:'held'}).where('expires_at','<=',now).delete();
  });
}

export function bookingModule(db,r,{optionalAuth,authorize,owner}){
  async function owned(req){
    const b=await db('bookings').where({id:req.params.id,owner:owner(req)}).first();
    if(!b)throw fail(404,'Không tìm thấy đặt chỗ');return b;
  }
  async function details(b){
    const show=await db('showtimes').where({id:b.showtime_id}).first();
    return {...dto(b),canCancel:cancellationAllowed(b,show),showtimeStartsAt:show?.starts_at};
  }
  async function refund(b,req){
    if(b.status==='cancelled'){
      // An earlier refund may have committed in Core but its response was lost.
      // Payment's durable pending event will reconcile without releasing another seat.
      return {status:'refunded'};
    }
    const show=await db('showtimes').where({id:b.showtime_id}).first();
    if(!cancellationAllowed(b,show))throw fail(409,'Chỉ hủy trước suất chiếu ít nhất 2 giờ, chưa check-in');
    return serviceCall(process.env.PAYMENT_URL,'/internal/refunds',{bookingId:b.id},req.id);
  }

  // Keep Task C's routes and response contract intact.
  bookingSeats(db,r,{optionalAuth,owner},dto);
  r.add('get','/bookings/:id',{params},optionalAuth,async(req,res)=>{
    await expire(db);res.json(await details(await owned(req)));
  });
  r.add('post','/bookings/:id/pay',{params,body:paymentInput},optionalAuth,async(req,res)=>{
    await expire(db);
    const b=await owned(req);
    if(b.status==='confirmed')return res.json({...await details(b),paymentStatus:'paid'});
    if(b.status!=='pending_payment')throw fail(409,'Đặt chỗ không còn chờ thanh toán');
    const payment=await serviceCall(process.env.PAYMENT_URL,'/internal/payments',{
      bookingId:b.id,bookingCode:b.code,amount:b.amount,currency:'VND',holdExpiresAt:b.expires_at,
      customerEmail:b.contact.email,items:b.items,idempotencyKey:b.id,
      callbackUrl:process.env.CORE_URL+'/internal/payment-webhook',outcome:req.body.outcome
    },req.id);
    const current=await owned(req);
    res.json({...await details(current),paymentStatus:payment.status});
  });
  r.add('post','/internal/payment-webhook',{
    body:z.object({bookingId:id,type:z.enum(['payment.succeeded','payment.failed','refund.succeeded'])}),
    responses:{401:{description:'Invalid signature or timestamp'},409:{description:'Booking no longer eligible'}}
  },async(req,res)=>{
    const event=req.get('x-event-id');
    if(!verifySignature(req.rawBody,req.get('x-timestamp'),event,req.get('x-signature'),secret('WEBHOOK_SECRET')))throw fail(401,'Invalid signature');
    await db.transaction(async t=>{
      const rows=await t('webhook_events').insert({id:event}).onConflict('id').ignore().returning('id');
      if(!rows.length)return;
      const b=await t('bookings').where({id:req.body.bookingId}).forUpdate().first();
      if(!b)throw fail(404,'Booking missing');
      if(req.body.type==='payment.failed')return; // customer can retry before expiry
      if(req.body.type==='payment.succeeded'){
        if(b.status==='confirmed')return;
        const now=new Date();
        if(b.status!=='pending_payment'||+new Date(b.expires_at)<=+now)throw fail(409,'Booking expired');
        const count=await t('seat_claims').where({booking_id:b.id,status:'held'}).where('expires_at','>',now).update({status:'sold'});
        if(!count||count!==seatCount(b.items))throw fail(409,'Seats missing');
        await t('bookings').where({id:b.id}).update({status:'confirmed'});
        const show=await t('showtimes as s').join('movies as m','m.id','s.movie_id')
          .join('rooms as r','r.id','s.room_id').join('cinemas as c','c.id','r.cinema_id')
          .where('s.id',b.showtime_id).select('m.title','c.name as cinema','r.name as room','s.starts_at').first();
        const localTime=new Intl.DateTimeFormat('vi-VN',{dateStyle:'full',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(show.starts_at));
        await t('notification_outbox').insert({id:randomUUID(),payload:JSON.stringify({
          to:b.contact.email,subject:'Vé Cinema '+b.code,
          text:`Mã đặt chỗ: ${b.code}\nPhim: ${show.title}\nRạp: ${show.cinema} · ${show.room}\nSuất chiếu: ${localTime}\n${b.items.map(x=>x.name+' × '+x.quantity).join(', ')}\nTổng tiền: ${b.amount} VND\nXuất trình QR hoặc mã đặt chỗ khi check-in.`,
          qr:b.code
        })});
      }else{
        if(b.status==='cancelled')return;
        const show=await t('showtimes').where({id:b.showtime_id}).first();
        if(!cancellationAllowed(b,show))throw fail(409,'Không thể hủy');
        await t('bookings').where({id:b.id}).update({status:'cancelled'});
        await t('seat_claims').where({booking_id:b.id}).delete();
        await t('notification_outbox').insert({id:randomUUID(),payload:JSON.stringify({
          to:b.contact.email,subject:'Đã hủy vé '+b.code,
          text:`Đã hủy đặt chỗ ${b.code} và hoàn tiền giả lập ${b.amount} VND.`
        })});
      }
    });
    res.json({ok:true});
  });
  r.add('get','/tickets/:code',{params:codeParams},async(req,res)=>{
    await expire(db);
    const b=await db('bookings').where({code:req.params.code}).first();
    if(!b)throw fail(404,'Không tìm thấy vé');
    const show=await db('showtimes').where({id:b.showtime_id}).first();
    res.json({code:b.code,status:b.status,items:b.items,amount:b.amount,checkedIn:!!b.checked_in_at,
      canCancelGuest:!b.user_id&&cancellationAllowed(b,show),showtimeStartsAt:show?.starts_at});
  });
  r.add('post','/bookings/:id/cancel',{params},optionalAuth,async(req,res)=>{
    const b=await owned(req),payment=await refund(b,req);
    res.json({...await details(await owned(req)),refundStatus:payment.status});
  });
  r.add('post','/tickets/:code/cancel',{params:codeParams,body:z.object({email})},async(req,res)=>{
    const b=await db('bookings').where({code:req.params.code}).whereNull('user_id').first();
    if(!b||b.contact.email!==req.body.email)throw fail(404,'Không tìm thấy vé');
    const payment=await refund(b,req);
    res.json({ok:true,status:(await db('bookings').where({id:b.id}).first()).status,refundStatus:payment.status});
  });
  r.add('get','/me/bookings',{security:'bearerAuth'},optionalAuth,authorize(),async(req,res)=>{
    await expire(db);
    res.json((await db('bookings').where({user_id:req.user.id}).orderBy('created_at','desc').limit(100)).map(dto));
  });
  r.add('post','/tickets/:code/check-in',{params:codeParams,security:'bearerAuth'},optionalAuth,authorize('staff','manager','admin'),async(req,res)=>{
    await db.transaction(async t=>{
      const b=await t('bookings as b').join('showtimes as s','s.id','b.showtime_id')
        .join('rooms as r','r.id','s.room_id').where('b.code',req.params.code)
        .select('b.*','r.cinema_id','s.starts_at','s.ends_at').forUpdate('b').first();
      if(!b||!sameCinema(req.user,b.cinema_id))throw fail(404,'Không tìm thấy vé');
      if(!checkinAllowed(b,b))throw fail(409,'Vé không hợp lệ, đã soát hoặc ngoài thời gian check-in');
      await t('bookings').where({id:b.id}).update({checked_in_at:new Date()});
    });res.json({ok:true});
  });
  operationsD(db,r,{optionalAuth,authorize});
}

export function startJobs(db,log){
  let running=false,cursor=null;
  setInterval(async()=>{
    if(running)return;running=true;
    try{
      await expire(db);
      // Each failed email is isolated; one unavailable recipient cannot block the batch.
      const query=db('notification_outbox').whereNull('sent_at').select('id').orderBy('id').limit(10);
      if(cursor)query.where('id','>',cursor);
      const ids=await query;
      cursor=ids.length===10?ids[ids.length-1].id:null;
      for(const {id} of ids){
        try{
          await db.transaction(async t=>{
            const job=await t('notification_outbox').where({id}).whereNull('sent_at').forUpdate().skipLocked().first();
            if(!job)return;
            await serviceCall(process.env.NOTIFICATION_URL,'/internal/email',{id:job.id,...job.payload});
            await t('notification_outbox').where({id:job.id}).update({sent_at:new Date()});
          });
        }catch{log.error('Notification delivery pending');}
      }
    }catch{log.error('Background job failed');}finally{running=false;}
  },5000).unref();
}
