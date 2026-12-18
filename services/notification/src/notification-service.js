import {z} from 'zod';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import {id,email} from '@cinema/shared';
import {makeApp,routes,apiKey,serviceToken} from '@cinema/shared/server';

export async function migrateNotifications(db){
  await db.raw('CREATE TABLE IF NOT EXISTS emails(id uuid PRIMARY KEY, sent_at timestamptz)');
}
export function smtpTransport(){
  return nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||1025),
    secure:process.env.SMTP_SECURE==='true',
    ...(process.env.SMTP_USER?{auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD}}:{}),
    connectionTimeout:3000,greetingTimeout:3000,socketTimeout:4000});
}
export function buildNotificationApp(db,{mail=smtpTransport()}={}){
  const app=makeApp(db,'notification'),r=routes(app,'Cinema Notification');
  r.add('post','/internal/email',{
    security:'serviceKey',body:z.object({id,to:email,subject:z.string().max(200),
      text:z.string().max(10000),qr:z.string().max(100).optional()})
  },apiKey,serviceToken,async(req,res)=>{
    const b=req.body;
    await db.transaction(async t=>{
      await t('emails').insert({id:b.id}).onConflict('id').ignore();
      const row=await t('emails').where({id:b.id}).forUpdate().first();
      if(row.sent_at)return;
      await mail.sendMail({from:process.env.SMTP_FROM||'Cinema <tickets@cinema.test>',
        to:b.to,subject:b.subject,text:b.text,messageId:`<${b.id}@cinema.test>`,
        attachments:b.qr?[{filename:'ticket-qr.png',content:await QRCode.toBuffer(b.qr)}]:[]});
      await t('emails').where({id:b.id}).update({sent_at:new Date()});
    });
    res.json({ok:true});
  });
  r.finish();return app;
}
