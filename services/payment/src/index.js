import {dbConnect,secret} from '@cinema/shared/server';
import {migratePayments,buildPaymentApp} from './payment-service.js';
const db=dbConnect();
secret('SERVICE_API_KEY');secret('WEBHOOK_SECRET');
await migratePayments(db);
const {app,service}=buildPaymentApp(db);
let running=false;
setInterval(async()=>{
  if(running)return;running=true;
  try{await service.reconcilePending();}catch{ /* transient DB errors; retry */ }
  finally{running=false;}
},5000).unref();
app.listen(Number(process.env.PORT||3001),'0.0.0.0');
