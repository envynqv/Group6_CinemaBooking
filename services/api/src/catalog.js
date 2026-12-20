import {z} from 'zod';import {randomUUID} from 'node:crypto';import {id,pageInput} from '@cinema/shared';import {fail} from '@cinema/shared/server';
import {sameCinema} from './booking-policy.js';
const params=z.object({id});const text=z.string().trim().min(1).max(200);const format=z.enum(['2D','3D','IMAX']);
const seatLayoutSchema=z.object({seats:z.array(z.object({id:id.optional(),row_label:z.string().trim().min(1).max(4),number:z.number().int().min(1).max(2147483647),type:z.enum(['regular','vip','couple'])})).min(1).max(400)});
export function catalog(db,r,{optionalAuth,authorize}){const admin=[optionalAuth,authorize('admin')];const manage=[optionalAuth,authorize('admin','manager')];
const listQuery=pageInput.extend({q:z.string().max(100).optional(),genreId:id.optional(),cinemaId:id.optional(),movieId:id.optional(),format:format.optional(),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),hour:z.coerce.number().int().min(0).max(23).optional()});
const jsonResponse=(description,schema)=>({description,content:{'application/json':{schema}}});
const movieRow=z.object({id,title:z.string(),description:z.string(),genre_id:id.nullable(),duration:z.number(),poster:z.string()});
const showtimeRow=z.object({id,movie_id:id,room_id:id,starts_at:z.iso.datetime({offset:true}),ends_at:z.iso.datetime({offset:true}),format,status:z.enum(['draft','on_sale','started','completed']),base_price:z.number()});
const resourceRows={
  cinemas:z.object({id,name:z.string(),address:z.string()}),
  rooms:z.object({id,cinema_id:id,name:z.string()}),
  genres:z.object({id,name:z.string()}),
  movies:movieRow,
  seats:z.object({id,room_id:id,row_label:z.string(),number:z.number(),type:z.enum(['regular','vip','couple'])}),
  combos:z.object({id,name:z.string(),price:z.number()}),
};
const pricingRuleRow=z.object({id,code:z.string(),category:z.enum(['seat','format','time']),label:z.string(),amount:z.number(),enabled:z.boolean(),from_hour:z.number().nullable(),to_hour:z.number().nullable()});
const moviePage=z.object({items:z.array(movieRow),total:z.number(),page:z.number(),pageSize:z.number()});
const showtimePage=z.object({items:z.array(showtimeRow.extend({title:z.string(),room:z.string(),cinema:z.string(),cinema_id:id})),total:z.number(),page:z.number(),pageSize:z.number()});
const okResponse=z.object({ok:z.literal(true)});
r.add('get','/movies',{query:listQuery,summary:'Tìm kiếm, lọc và phân trang phim',responses:{200:jsonResponse('Danh sách phim và thông tin phân trang',moviePage)}},async(req,res)=>{
  const {page,pageSize,q,genreId}=req.validQuery;
  const query=db('movies');
  if(q)query.whereILike('title',`%${q}%`);
  if(genreId)query.where('genre_id',genreId);
  const count=await query.clone().count('* as total').first();
  res.json({
    items:await query.orderBy([{column:'title'},{column:'id'}])
      .limit(pageSize).offset((page-1)*pageSize),
    total:Number(count.total),page,pageSize,
  });
});
r.add('get','/movies/:id',{params,summary:'Lấy chi tiết phim',responses:{200:jsonResponse('Chi tiết phim',movieRow),404:jsonResponse('Không tìm thấy phim',z.object({message:z.string()}))}},async(req,res)=>{const movie=await db('movies').where(req.params).first();if(!movie)throw fail(404,'Không tìm thấy phim');res.json(movie)});
r.add('get','/showtimes',{query:listQuery,summary:'Tìm kiếm, lọc và phân trang suất chiếu đang mở bán',responses:{200:jsonResponse('Danh sách suất chiếu và thông tin phân trang',showtimePage)}},async(req,res)=>{
  const {page,pageSize,cinemaId,movieId,format,date,hour,q}=req.validQuery;
  const query=db('showtimes as s').join('rooms as r','r.id','s.room_id')
    .join('cinemas as c','c.id','r.cinema_id').join('movies as m','m.id','s.movie_id')
    .where('s.status','on_sale').where('s.starts_at','>',new Date());
  if(cinemaId)query.where('c.id',cinemaId);
  if(movieId)query.where('m.id',movieId);
  if(format)query.where('s.format',format);
  if(date)query.whereRaw("(s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = ?",[date]);
  if(hour!==undefined)query.whereRaw("extract(hour from s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh') = ?",[hour]);
  if(q)query.whereILike('m.title',`%${q}%`);
  const count=await query.clone().count('* as total').first();
  res.json({
    items:await query.select('s.*','m.title','r.name as room','c.name as cinema','c.id as cinema_id')
      .orderBy([{column:'s.starts_at'},{column:'s.id'}])
      .limit(pageSize).offset((page-1)*pageSize),
    total:Number(count.total),page,pageSize,
  });
});
r.add('get','/share/movies/:id',{params,summary:'Trang chia sẻ phim',responses:{200:{description:'HTML metadata page'},404:jsonResponse('Không tìm thấy phim',z.object({message:z.string()}))}},async(req,res)=>{const m=await db('movies').where(req.params).first();if(!m)throw fail(404,'Not found');const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const title=esc(m.title),desc=esc(m.description),url=esc(process.env.WEB_ORIGIN+'/movies/'+m.id);res.type('html').send(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} | Cinema</title><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><body><h1>${title}</h1><p>${desc}</p><p>${m.duration} phút</p><a href="${url}">Xem lịch chiếu và đặt vé</a></body></html>`)});
const schemas={cinemas:z.object({name:text,address:text}),rooms:z.object({cinema_id:id,name:text}),genres:z.object({name:text}),movies:z.object({title:text,description:z.string().max(4000),genre_id:id.nullable().optional(),duration:z.number().int().min(1).max(600),poster:z.string().max(500).default('')}),seats:z.object({room_id:id,row_label:z.string().max(4),number:z.number().int().positive(),type:z.enum(['regular','vip','couple'])}),combos:z.object({name:text,price:z.number().int().nonnegative()})};
const deleteReferences={cinemas:[['rooms','cinema_id'],['users','cinema_id']],rooms:[['seats','room_id'],['showtimes','room_id']],seats:[['seat_claims','seat_id']],genres:[['movies','genre_id']],movies:[['showtimes','movie_id']]};
const roomSeatLayout=z.object({room:z.object({id,name:z.string()}),seats:z.array(resourceRows.seats.extend({sold:z.boolean(),held:z.boolean()}))});
r.add('get','/rooms/:id/seats',{params,security:'bearerAuth',summary:'Xem sơ đồ ghế và trạng thái giữ/bán',responses:{200:jsonResponse('Sơ đồ ghế',roomSeatLayout),404:jsonResponse('Không tìm thấy phòng',z.object({message:z.string()}))}},...admin,async(req,res)=>{const room=await db('rooms').where(req.params).first();if(!room)throw fail(404,'Không tìm thấy phòng');const seats=await db('seats').where({room_id:room.id}).orderBy(['row_label','number']);const seatIds=seats.map(seat=>seat.id);const now=new Date();const claims=seatIds.length?await db('seat_claims').whereIn('seat_id',seatIds).where(q=>q.where('status','sold').orWhere(inner=>inner.where('status','held').andWhere(claim=>claim.where('expires_at','>',now).orWhereNotNull('booking_id')))).select('seat_id','status'):[];const claimsBySeat=new Map();for(const claim of claims){if(!claimsBySeat.has(claim.seat_id))claimsBySeat.set(claim.seat_id,new Set());claimsBySeat.get(claim.seat_id).add(claim.status)}res.json({room:{id:room.id,name:room.name},seats:seats.map(seat=>({...seat,sold:claimsBySeat.get(seat.id)?.has('sold')||false,held:claimsBySeat.get(seat.id)?.has('held')||false}))})});
r.add('put','/rooms/:id/seats',{params,body:seatLayoutSchema,security:'bearerAuth',summary:'Thay thế sơ đồ ghế của phòng',responses:{200:jsonResponse('Sơ đồ ghế sau khi lưu',z.object({seats:z.array(resourceRows.seats)})),404:jsonResponse('Không tìm thấy phòng',z.object({message:z.string()})),409:jsonResponse('Ghế đang bán/giữ hoặc mã ghế bị trùng',z.object({message:z.string()})),422:jsonResponse('Sơ đồ hoặc ID ghế không hợp lệ',z.object({message:z.string()}))}},...admin,async(req,res)=>{const incoming=req.body.seats.map(seat=>({...seat,row_label:seat.row_label.toUpperCase()}));const codes=new Set(),requestIds=new Set();for(const seat of incoming){const code=`${seat.row_label}${seat.number}`;if(codes.has(code))throw fail(409,`Mã ghế ${code} bị trùng`);codes.add(code);if(seat.id){if(requestIds.has(seat.id))throw fail(422,'ID ghế bị trùng');requestIds.add(seat.id)}}try{const seats=await db.transaction(async trx=>{const room=await trx('rooms').where(req.params).forUpdate().first();if(!room)throw fail(404,'Không tìm thấy phòng');const existing=await trx('seats').where({room_id:room.id}).forUpdate();const existingById=new Map(existing.map(seat=>[seat.id,seat]));for(const seat of incoming)if(seat.id&&!existingById.has(seat.id))throw fail(422,'Ghế không thuộc phòng này');const incomingById=new Map(incoming.filter(seat=>seat.id).map(seat=>[seat.id,seat]));const changed=existing.filter(old=>{const next=incomingById.get(old.id);return !next||old.row_label!==next.row_label||Number(old.number)!==next.number||old.type!==next.type});const now=new Date();const claims=changed.length?await trx('seat_claims').whereIn('seat_id',changed.map(seat=>seat.id)).where(q=>q.where('status','sold').orWhere(inner=>inner.where('status','held').andWhere(claim=>claim.where('expires_at','>',now).orWhereNotNull('booking_id')))).forUpdate().select('seat_id','status','expires_at','booking_id'):[];const claimsBySeat=new Map();for(const claim of claims){if(!claimsBySeat.has(claim.seat_id))claimsBySeat.set(claim.seat_id,[]);claimsBySeat.get(claim.seat_id).push(claim)}for(const old of changed){const code=`${old.row_label}${old.number}`;const seatClaims=claimsBySeat.get(old.id)||[];if(seatClaims.some(claim=>claim.status==='sold'))throw fail(409,`Không thể sửa hoặc xóa ghế ${code}: ghế đã bán vé cho suất chiếu.`);if(seatClaims.some(claim=>claim.status==='held'&&(new Date(claim.expires_at)>now||claim.booking_id)))throw fail(409,`Không thể sửa hoặc xóa ghế ${code}: ghế đang được giữ cho một lượt đặt chỗ.`)}const removed=existing.filter(seat=>!incomingById.has(seat.id));if(removed.length){const removedIds=removed.map(seat=>seat.id);await trx('seat_claims').whereIn('seat_id',removedIds).where('status','held').whereNull('booking_id').where('expires_at','<=',now).delete();await trx('seats').whereIn('id',removedIds).delete()}const changedExisting=changed.filter(seat=>incomingById.has(seat.id));for(const seat of changedExisting)await trx('seats').where({id:seat.id}).update({row_label:`__tmp_${seat.id}`,number:1});for(const old of changedExisting){const next=incomingById.get(old.id);await trx('seats').where({id:old.id}).update({row_label:next.row_label,number:next.number,type:next.type})}const added=incoming.filter(seat=>!seat.id);if(added.length)await trx('seats').insert(added.map(seat=>({id:randomUUID(),room_id:room.id,row_label:seat.row_label,number:seat.number,type:seat.type})));return trx('seats').where({room_id:room.id}).orderBy(['row_label','number'])});res.json({seats})}catch(error){if(error.code==='23505')throw fail(409,'Mã ghế bị trùng trong sơ đồ');if(error.code==='23503')throw fail(409,'Không thể cập nhật sơ đồ: ghế đang được sử dụng cho suất chiếu hoặc lượt đặt chỗ');throw error}});
for(const [table,schema] of Object.entries(schemas)){
  const label=table==='movies'?'phim':table==='genres'?'thể loại':table==='cinemas'?'cụm rạp':table==='rooms'?'phòng':table==='seats'?'ghế':'combo';
  const rowSchema=resourceRows[table];
  if(table!=='movies')r.add('get','/'+table,{query:pageInput,summary:`Liệt kê ${label}`,responses:{200:jsonResponse(`Danh sách ${label}`,z.array(rowSchema))}},...(table==='rooms'?manage:table==='seats'?admin:[]),async(req,res)=>{const q=db(table);if(table==='rooms'&&req.user.role==='manager')q.where('cinema_id',req.user.cinema_id);res.json(await q.orderBy('id').limit(req.validQuery.pageSize).offset((req.validQuery.page-1)*req.validQuery.pageSize))});
  r.add('post','/'+table,{body:schema,security:'bearerAuth',summary:`Tạo ${label}`,responses:{201:jsonResponse(`${label} vừa tạo`,rowSchema)}},...admin,async(req,res)=>res.status(201).json((await db(table).insert({id:randomUUID(),...req.body}).returning('*'))[0]));
  r.add('patch','/'+table+'/:id',{params,body:schema.partial(),security:'bearerAuth',summary:`Cập nhật ${label}`,responses:{200:jsonResponse(`${label} sau cập nhật`,rowSchema),404:jsonResponse(`Không tìm thấy ${label}`,z.object({message:z.string()}))}},...admin,async(req,res)=>{const [row]=await db(table).where(req.params).update(req.body).returning('*');if(!row)throw fail(404,'Not found');res.json(row)});
  r.add('delete','/'+table+'/:id',{params,security:'bearerAuth',summary:`Xóa ${label}`,responses:{200:jsonResponse('Kết quả xóa',okResponse),404:jsonResponse(`Không tìm thấy ${label}`,z.object({message:z.string()})),409:jsonResponse(`${label} đang được dữ liệu khác sử dụng`,z.object({message:z.string()}))}},...admin,async(req,res)=>{const conflict='Không thể xóa vì dữ liệu đang được sử dụng';try{if(table==='rooms'&&await db('seat_claims as c').join('seats as s','s.id','c.seat_id').where('s.room_id',req.params.id).where('c.status','sold').first())throw fail(409,'Không thể xóa phòng vì có ghế đã bán vé cho suất chiếu.');for(const [dependent,foreignKey] of deleteReferences[table]||[])if(await db(dependent).where(foreignKey,req.params.id).first())throw fail(409,conflict);if(!await db(table).where(req.params).delete())throw fail(404,'Not found');res.json({ok:true})}catch(error){if(error.code==='23503')throw fail(409,conflict);throw error}});
}
const pricingRuleSchema=z.object({
  code:z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  category:z.enum(['seat','format','time']),
  label:text,
  amount:z.number().int().min(0).max(2147483647),
  enabled:z.boolean(),
  from_hour:z.number().int().min(0).max(23).nullable(),
  to_hour:z.number().int().min(0).max(24).nullable(),
}).superRefine((rule,ctx)=>{
  if(rule.category==='time'){
    if(rule.from_hour===null||rule.to_hour===null||rule.from_hour===rule.to_hour)
      ctx.addIssue({code:'custom',message:'Khung giờ phải có giờ bắt đầu và kết thúc khác nhau'});
  }else if(rule.from_hour!==null||rule.to_hour!==null){
    ctx.addIssue({code:'custom',message:'Chỉ quy tắc theo giờ mới có khung giờ'});
  }
});
const pricingRulePatch=z.object({
  code:pricingRuleSchema.shape.code.optional(),
  category:pricingRuleSchema.shape.category.optional(),
  label:pricingRuleSchema.shape.label.optional(),
  amount:pricingRuleSchema.shape.amount.optional(),
  enabled:pricingRuleSchema.shape.enabled.optional(),
  from_hour:pricingRuleSchema.shape.from_hour.optional(),
  to_hour:pricingRuleSchema.shape.to_hour.optional(),
});
r.add('get','/pricing-rules',{security:'bearerAuth',summary:'Liệt kê quy tắc giá',responses:{200:jsonResponse('Danh sách quy tắc giá',z.array(pricingRuleRow))}},...admin,async(req,res)=>{
  res.json(await db('pricing_rules').orderBy(['category','code']));
});
r.add('post','/pricing-rules',{body:pricingRuleSchema,security:'bearerAuth',summary:'Tạo quy tắc giá',responses:{201:jsonResponse('Quy tắc giá vừa tạo',pricingRuleRow),409:jsonResponse('Mã quy tắc giá đã tồn tại',z.object({message:z.string()}))}},...admin,async(req,res)=>{
  try{
    const [row]=await db('pricing_rules').insert({id:randomUUID(),...req.body}).returning('*');
    res.status(201).json(row);
  }catch(error){if(error.code==='23505')throw fail(409,'Mã cấu hình giá đã tồn tại');throw error}
});
r.add('patch','/pricing-rules/:id',{params,body:pricingRulePatch,security:'bearerAuth',summary:'Cập nhật quy tắc giá',responses:{200:jsonResponse('Quy tắc giá sau cập nhật',pricingRuleRow),404:jsonResponse('Không tìm thấy quy tắc giá',z.object({message:z.string()})),409:jsonResponse('Mã quy tắc giá đã tồn tại',z.object({message:z.string()})),422:jsonResponse('Cấu hình giá không hợp lệ',z.object({message:z.string()}))}},...admin,async(req,res)=>{
  const current=await db('pricing_rules').where(req.params).first();
  if(!current)throw fail(404,'Không tìm thấy cấu hình giá');
  const parsed=pricingRuleSchema.safeParse({...current,...req.body});
  if(!parsed.success)throw fail(422,'Cấu hình giá không hợp lệ');
  try{
    const [row]=await db('pricing_rules').where(req.params).update(parsed.data).returning('*');
    res.json(row);
  }catch(error){if(error.code==='23505')throw fail(409,'Mã cấu hình giá đã tồn tại');throw error}
});
r.add('delete','/pricing-rules/:id',{params,security:'bearerAuth',summary:'Xóa quy tắc giá',responses:{200:jsonResponse('Kết quả xóa',okResponse),404:jsonResponse('Không tìm thấy quy tắc giá',z.object({message:z.string()}))}},...admin,async(req,res)=>{
  const removed=await db('pricing_rules').where(req.params).delete();
  if(!removed)throw fail(404,'Không tìm thấy cấu hình giá');
  res.json({ok:true});
});
const showtimeManage=[optionalAuth,authorize('admin','manager','staff')];
const showSchema=z.object({movie_id:id,room_id:id,starts_at:z.iso.datetime({offset:true}),ends_at:z.iso.datetime({offset:true}).optional(),format,base_price:z.number().int().nonnegative()});
const showUpdateSchema=z.object({movie_id:id,room_id:id,starts_at:z.iso.datetime({offset:true}),ends_at:z.iso.datetime({offset:true}),format,base_price:z.number().int().nonnegative()}).partial().refine(value=>Object.keys(value).length>0);
async function showtimeSchedule(query,user,input,existing){
  const roomId=input.room_id||existing?.room_id;
  const room=await query('rooms').where({id:roomId}).first();
  if(!room||!sameCinema(user,room.cinema_id))throw fail(404,'Không tìm thấy phòng');
  const movieId=input.movie_id||existing?.movie_id;
  const movie=await query('movies').where({id:movieId}).first();
  if(!movie)throw fail(404,'Không tìm thấy phim');
  const start=new Date(input.starts_at||existing?.starts_at);
  const end=input.ends_at?new Date(input.ends_at):
    existing&&input.starts_at===undefined&&input.movie_id===undefined?
      new Date(existing.ends_at):new Date(+start+movie.duration*60000);
  if(!Number.isFinite(+start)||!Number.isFinite(+end)||+end<=+start)throw fail(422,'Giờ kết thúc phải sau giờ bắt đầu');
  if(+start<=Date.now())throw fail(422,'Suất chiếu phải ở tương lai');
  return {room,movie,starts_at:start,ends_at:end};
}
async function assertNoShowtimeOverlap(query,roomId,start,end,excludeId){
  const conflicts=query('showtimes').where({room_id:roomId})
    .where('starts_at','<',end).where('ends_at','>',start);
  if(excludeId)conflicts.whereNot({id:excludeId});
  if(await conflicts.first())throw fail(409,'Trùng lịch phòng');
}
r.add('post','/showtimes',{body:showSchema,security:'bearerAuth',summary:'Tạo suất chiếu ở trạng thái nháp',responses:{201:jsonResponse('Suất chiếu vừa tạo',showtimeRow),404:jsonResponse('Không tìm thấy phim hoặc phòng thuộc rạp khác',z.object({message:z.string()})),409:jsonResponse('Phòng bị trùng lịch',z.object({message:z.string()})),422:jsonResponse('Thời gian suất chiếu không hợp lệ',z.object({message:z.string()}))}},...showtimeManage,async(req,res)=>{
  const preliminary=await showtimeSchedule(db,req.user,req.body);
  await assertNoShowtimeOverlap(db,preliminary.room.id,preliminary.starts_at,preliminary.ends_at);
  const row=await db.transaction(async t=>{
    const room=await t('rooms').where({id:req.body.room_id}).forUpdate().first();
    if(!room||!sameCinema(req.user,room.cinema_id))throw fail(404,'Không tìm thấy phòng');
    const schedule=await showtimeSchedule(t,req.user,req.body);
    await assertNoShowtimeOverlap(t,room.id,schedule.starts_at,schedule.ends_at);
    return (await t('showtimes').insert({id:randomUUID(),movie_id:schedule.movie.id,room_id:room.id,
      starts_at:schedule.starts_at,ends_at:schedule.ends_at,format:req.body.format,
      base_price:req.body.base_price,status:'draft'}).returning('*'))[0];
  });
  res.status(201).json(row);
});
r.add('get','/operations/showtimes',{security:'bearerAuth',summary:'Liệt kê suất chiếu trong phạm vi vận hành',responses:{200:jsonResponse('Danh sách suất chiếu và thông tin phòng/rạp/phim',z.array(showtimeRow.extend({title:z.string(),room:z.string(),cinema:z.string(),cinema_id:id})))}},...showtimeManage,async(req,res)=>{
  const q=db('showtimes as s').join('rooms as r','r.id','s.room_id')
    .join('cinemas as c','c.id','r.cinema_id').join('movies as m','m.id','s.movie_id')
    .select('s.*','m.title','r.name as room','c.name as cinema','c.id as cinema_id');
  if(req.user.role!=='admin')q.where('r.cinema_id',req.user.cinema_id);
  res.json(await q.orderBy('s.starts_at').limit(100));
});
r.add('patch','/showtimes/:id',{params,body:showUpdateSchema,security:'bearerAuth',summary:'Cập nhật suất chiếu nháp',responses:{200:jsonResponse('Suất chiếu sau cập nhật',showtimeRow),404:jsonResponse('Không tìm thấy suất chiếu/phòng/phim',z.object({message:z.string()})),409:jsonResponse('Chỉ sửa nháp hoặc lịch phòng bị trùng',z.object({message:z.string()})),422:jsonResponse('Lịch suất chiếu không hợp lệ',z.object({message:z.string()}))}},...showtimeManage,async(req,res)=>{
  const current=await db('showtimes as s').join('rooms as r','r.id','s.room_id')
    .where('s.id',req.params.id).select('s.*','r.cinema_id').first();
  if(!current||!sameCinema(req.user,current.cinema_id))throw fail(404,'Không tìm thấy suất chiếu');
  if(current.status!=='draft')throw fail(409,'Chỉ có thể sửa suất chiếu ở trạng thái nháp');
  const preliminary=await showtimeSchedule(db,req.user,req.body,current);
  await assertNoShowtimeOverlap(db,preliminary.room.id,preliminary.starts_at,preliminary.ends_at,current.id);
  const row=await db.transaction(async t=>{
    const locked=await t('showtimes').where({id:req.params.id}).forUpdate().first();
    if(!locked)throw fail(404,'Không tìm thấy suất chiếu');
    const oldRoom=await t('rooms').where({id:locked.room_id}).first();
    if(!oldRoom||!sameCinema(req.user,oldRoom.cinema_id))throw fail(404,'Không tìm thấy suất chiếu');
    if(locked.status!=='draft')throw fail(409,'Chỉ có thể sửa suất chiếu ở trạng thái nháp');
    const schedule=await showtimeSchedule(t,req.user,req.body,locked);
    await t('rooms').where({id:schedule.room.id}).forUpdate().first();
    await assertNoShowtimeOverlap(t,schedule.room.id,schedule.starts_at,schedule.ends_at,locked.id);
    const [updated]=await t('showtimes').where({id:locked.id}).update({
      movie_id:schedule.movie.id,room_id:schedule.room.id,starts_at:schedule.starts_at,
      ends_at:schedule.ends_at,format:req.body.format??locked.format,
      base_price:req.body.base_price??locked.base_price
    }).returning('*');
    return updated;
  });
  res.json(row);
});
r.add('delete','/showtimes/:id',{params,security:'bearerAuth',summary:'Xóa suất chiếu chưa bắt đầu',responses:{200:jsonResponse('Kết quả xóa',okResponse),404:jsonResponse('Không tìm thấy suất chiếu',z.object({message:z.string()})),409:jsonResponse('Suất chiếu đã bắt đầu, có vé bán hoặc còn ghế giữ',z.object({message:z.string()}))}},...showtimeManage,async(req,res)=>{
  const found=await db('showtimes as s').join('rooms as r','r.id','s.room_id')
    .where('s.id',req.params.id).select('s.*','r.cinema_id').first();
  if(!found||!sameCinema(req.user,found.cinema_id))throw fail(404,'Không tìm thấy suất chiếu');
  if(!['draft','on_sale'].includes(found.status))throw fail(409,'Không thể xóa suất chiếu đã bắt đầu');
  await db.transaction(async t=>{
    const expired=await t('holds as h').where('h.showtime_id',found.id)
      .where('h.expires_at','<=',new Date()).whereNotExists(
        t('bookings as b').select('b.id').whereColumn('b.hold_id','h.id')
      ).select('h.id');
    const expiredIds=expired.map(hold=>hold.id);
    if(expiredIds.length){
      await t('seat_claims').whereIn('hold_id',expiredIds).delete();
      await t('holds').whereIn('id',expiredIds).delete();
    }
  });
  await db.transaction(async t=>{
    const show=await t('showtimes as s').join('rooms as r','r.id','s.room_id')
      .select('s.*','r.cinema_id').where('s.id',req.params.id).forUpdate('s').first();
    if(!show||!sameCinema(req.user,show.cinema_id))throw fail(404,'Không tìm thấy suất chiếu');
    if(!['draft','on_sale'].includes(show.status))throw fail(409,'Không thể xóa suất chiếu đã bắt đầu');
    if(await t('bookings').where({showtime_id:show.id}).first())
      throw fail(409,'Không thể xóa suất chiếu đã có đơn đặt vé');
    if(await t('seat_claims').where({showtime_id:show.id,status:'sold'}).forUpdate().first())
      throw fail(409,'Không thể xóa suất chiếu đã bán vé');
    if(await t('holds').where({showtime_id:show.id}).first())
      throw fail(409,'Không thể xóa suất chiếu đang có ghế được giữ');
    await t('showtimes').where({id:show.id}).delete();
  });
  res.json({ok:true});
});
r.add('patch','/showtimes/:id/status',{params,body:z.object({status:z.enum(['on_sale','started','completed'])}),security:'bearerAuth',summary:'Chuyển trạng thái suất chiếu theo luồng hợp lệ',responses:{200:jsonResponse('Kết quả chuyển trạng thái',okResponse),404:jsonResponse('Không tìm thấy suất chiếu',z.object({message:z.string()})),409:jsonResponse('Chuyển trạng thái không hợp lệ',z.object({message:z.string()}))}},...showtimeManage,async(req,res)=>{
  await db.transaction(async t=>{
    const s=await t('showtimes as s').join('rooms as r','r.id','s.room_id')
      .select('s.*','r.cinema_id').where('s.id',req.params.id).forUpdate('s').first();
    if(!s||!sameCinema(req.user,s.cinema_id))throw fail(404,'Not found');
    if(({draft:'on_sale',on_sale:'started',started:'completed'})[s.status]!==req.body.status)
      throw fail(409,'Trạng thái không hợp lệ');
    await t('showtimes').where(req.params).update(req.body);
  });
  res.json({ok:true});
});
}
