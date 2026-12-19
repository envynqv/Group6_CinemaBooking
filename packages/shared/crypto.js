import {createHmac,timingSafeEqual,createHash} from 'node:crypto';
export const hash=v=>createHash('sha256').update(v).digest('hex');
export function safeEqual(a,b){
  if(typeof a!=='string'||typeof b!=='string')return false;
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length===y.length&&timingSafeEqual(x,y);
}
export function signature(raw,time,eventId,key){
  return createHmac('sha256',key).update(`${time}.${eventId}.${raw}`).digest('hex');
}
export function verifySignature(raw,time,eventId,sig,key,now=Date.now()){
  return typeof raw==='string'&&typeof time==='string'&&/^\d{13}$/.test(time)&&
    typeof eventId==='string'&&/^[a-zA-Z0-9-]{1,128}$/.test(eventId)&&
    typeof sig==='string'&&/^[a-f0-9]{64}$/.test(sig)&&
    Math.abs(now-Number(time))<=300000&&safeEqual(sig,signature(raw,time,eventId,key));
}
