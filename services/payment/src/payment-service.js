import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {id,email} from '@cinema/shared';
import {makeApp,routes,apiKey,secret,signature,fail} from '@cinema/shared/server';

const paymentInput=z.object({
  bookingId:id,bookingCode:z.string(),amount:z.number().int().nonnegative(),
  currency:z.literal('VND'),holdExpiresAt:z.iso.datetime({offset:true}),
  customerEmail:email,items:z.array(z.object({name:z.string(),quantity:z.number(),price:z.number()}).passthrough()),
  idempotencyKey:id,callbackUrl:z.string().url(),outcome:z.enum(['success','failure']),
});
const pendingTypes={
  pay_pending:'payment.succeeded',
  failure_pending:'payment.failed',
  refund_pending:'refund.succeeded',
};
export async function migratePayments(db){
  await db.raw(`CREATE TABLE IF NOT EXISTS payments(
    booking_id uuid PRIMARY KEY, amount int NOT NULL, status text NOT NULL,
    expires_at timestamptz NOT NULL, event_id text NOT NULL
  )`);
  await db.raw('ALTER TABLE payments ADD COLUMN IF NOT EXISTS attempted_at timestamptz');
  await db.raw('CREATE INDEX IF NOT EXISTS payments_pending_status ON payments(status)');
}

// Each delivery has a stable event ID; timestamps/signatures are regenerated on retry.
export async function sendWebhook({bookingId,type,eventId,requestId}){
  const time=String(Date.now()), raw=JSON.stringify({bookingId,type});
  const result=await fetch(process.env.CORE_URL+'/internal/payment-webhook',{
    method:'POST',headers:{'content-type':'application/json','x-event-id':eventId,
      'x-timestamp':time,'x-signature':signature(raw,time,eventId,secret('WEBHOOK_SECRET')),
      'x-request-id':requestId||randomUUID()},body:raw,signal:AbortSignal.timeout(4000),
  });
  return result.status;
}

export function paymentService(db,{deliver=sendWebhook}={}){
  // The intention is committed before any network call. A crash after Core commits
  // leaves a durable pending row. Retrying sends the same event ID, not a new charge.
  async function preparePayment(b){
    return db.transaction(async t=>{
      await t('payments').insert({booking_id:b.bookingId,amount:b.amount,status:'open',
        expires_at:b.holdExpiresAt,event_id:randomUUID()}).onConflict('booking_id').ignore();
      const p=await t('payments').where({booking_id:b.bookingId}).forUpdate().first();
      if(p.amount!==b.amount || +new Date(p.expires_at)!==+new Date(b.holdExpiresAt))throw fail(409,'Payment contract changed');
      if(['paid','pay_pending','refund_pending','refunded'].includes(p.status))return p;
      if(p.status==='voided'||+new Date(p.expires_at)<=Date.now())throw fail(409,'Payment expired');
      if(p.status==='failure_pending')return p;
      const next=b.outcome==='success'
        ? {status:'pay_pending',event_id:'pay-'+p.booking_id}
        : {status:'failure_pending',event_id:randomUUID()};
      const [row]=await t('payments').where({booking_id:p.booking_id}).update({...next,attempted_at:null}).returning('*');
      return row;
    });
  }
  async function prepareRefund(bookingId){
    return db.transaction(async t=>{
      const p=await t('payments').where({booking_id:bookingId}).forUpdate().first();
      if(!p||!['paid','refund_pending','refunded'].includes(p.status))throw fail(409,'Not paid');
      if(p.status!=='paid')return p;
      const [row]=await t('payments').where({booking_id:bookingId})
        .update({status:'refund_pending',event_id:'refund-'+bookingId,attempted_at:null}).returning('*');
      return row;
    });
  }
  async function reconcile(bookingId,requestId){
    return db.transaction(async t=>{
      const p=await t('payments').where({booking_id:bookingId}).forUpdate().first();
      if(!p)throw fail(404,'Payment not found');
      const type=pendingTypes[p.status];
      if(!type)return p;
      await t('payments').where({booking_id:bookingId}).update({attempted_at:new Date()});
      let code;
      try{code=await deliver({bookingId:p.booking_id,type,eventId:p.event_id,requestId});}
      catch{return p;} // transport errors and unknown outcomes are retried
      let status;
      if(code>=200&&code<300)status={pay_pending:'paid',failure_pending:'failed',refund_pending:'refunded'}[p.status];
      else if(code===404||code===409){
        // Definitive Core rejection: no simulated charge for an expired booking.
        status={pay_pending:'voided',failure_pending:'failed',refund_pending:'paid'}[p.status];
      }else return p;
      const [row]=await t('payments').where({booking_id:bookingId}).update({status}).returning('*');
      return row;
    });
  }
  async function pay(b,requestId){
    let row=await preparePayment(b);
    // A previously undelivered failure can be acknowledged before a new attempt.
    if(row.status==='failure_pending'&&b.outcome==='success'){
      row=await reconcile(b.bookingId,requestId);
      if(row.status==='failed')row=await preparePayment(b);
    }
    return reconcile(row.booking_id,requestId);
  }
  async function refund(bookingId,requestId){
    // If the original success callback committed but its response was lost,
    // reconcile that durable event first before accepting a refund.
    const p=await reconcile(bookingId,requestId);
    if(p.status==='pay_pending')return p;
    const row=await prepareRefund(bookingId);
    return reconcile(row.booking_id,requestId);
  }
  async function reconcilePending(){
    const rows=await db('payments').whereIn('status',Object.keys(pendingTypes)).select('booking_id').orderByRaw('attempted_at ASC NULLS FIRST, booking_id ASC').limit(25);
    for(const row of rows){try{await reconcile(row.booking_id);}catch{/* retry on a future tick */}}
  }
  return {pay,refund,reconcile,reconcilePending};
}

export function buildPaymentApp(db,options={}){
  const app=makeApp(db,'payment'),r=routes(app,'Cinema Payment'),service=paymentService(db,options);
  r.add('post','/internal/payments',{body:paymentInput,security:'serviceKey'},apiKey,async(req,res)=>{
    const b=req.body;
    if(b.idempotencyKey!==b.bookingId||b.callbackUrl!==process.env.CORE_URL+'/internal/payment-webhook')throw fail(422,'Invalid contract');
    const p=await service.pay(b,req.id);
    res.json({status:p.status});
  });
  r.add('post','/internal/refunds',{body:z.object({bookingId:id}),security:'serviceKey'},apiKey,async(req,res)=>{
    const p=await service.refund(req.body.bookingId,req.id);
    res.json({status:p.status});
  });
  r.finish();return {app,service};
}
