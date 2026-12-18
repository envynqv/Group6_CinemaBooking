import {z} from 'zod';
import {id,pageInput} from '@cinema/shared';
import {fail} from '@cinema/shared/server';
import {sameCinema,seatCount,occupancy} from './booking-policy.js';

const dateRange=z.object({
  from:z.iso.date().optional(),to:z.iso.date().optional(),
  cinemaId:id.optional(),movieId:id.optional(),
}).refine(q=>!q.from||!q.to||q.from<=q.to,{message:'Khoảng ngày không hợp lệ'});
const audienceInput=pageInput.extend({q:z.string().trim().max(100).optional()});

function scopedShowtimes(db,user,filters={}){
  const q=db('showtimes as s').join('rooms as r','r.id','s.room_id')
    .join('cinemas as c','c.id','r.cinema_id').join('movies as m','m.id','s.movie_id');
  if(user.role!=='admin')q.where('r.cinema_id',user.cinema_id);
  if(filters.cinemaId)q.where('r.cinema_id',filters.cinemaId);
  if(filters.movieId)q.where('s.movie_id',filters.movieId);
  if(filters.from)q.whereRaw("(s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= ?::date",[filters.from]);
  if(filters.to)q.whereRaw("(s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= ?::date",[filters.to]);
  return q;
}
export function operationsD(db,r,{optionalAuth,authorize}){
  const staff=[optionalAuth,authorize('staff','manager','admin')];
  const managers=[optionalAuth,authorize('manager','admin')];
  r.add('get','/operations/audience/showtimes',{
    query:dateRange,security:'bearerAuth',
  },...staff,async(req,res)=>{
    const rows=await scopedShowtimes(db,req.user,req.validQuery)
      .whereIn('s.status',['on_sale','started','completed'])
      .select('s.id','s.starts_at','s.ends_at','s.status','m.title','r.name as room','c.name as cinema')
      .orderBy('s.starts_at','desc').limit(100);
    res.json(rows);
  });
  r.add('get','/operations/showtimes/:id/audience',{
    params:z.object({id}),query:audienceInput,security:'bearerAuth',
  },...staff,async(req,res)=>{
    const show=await db('showtimes as s').join('rooms as r','r.id','s.room_id')
      .where('s.id',req.params.id).select('s.id','r.cinema_id').first();
    if(!show||!sameCinema(req.user,show.cinema_id))throw fail(404,'Không tìm thấy suất chiếu');
    const {page,pageSize,q}=req.validQuery;
    const query=db('bookings').where({showtime_id:show.id,status:'confirmed'});
    if(q){
      // Search by literal code/name; escape LIKE wildcard characters.
      const needle='%'+q.replace(/[\\%_]/g,c=>'\\'+c)+'%';
      query.where(b=>b.whereILike('code',needle).orWhereRaw("contact->>'name' ILIKE ?",[needle]));
    }
    const total=Number((await query.clone().count('* as total').first()).total);
    const rows=await query.orderBy('created_at','asc').orderBy('id').offset((page-1)*pageSize).limit(pageSize);
    // Staff only needs the name, booking code, seat labels and check-in status, not contact email/phone.
    res.json({items:rows.map(b=>({code:b.code,name:b.contact.name,
      seats:b.items.filter(i=>i.kind==='seat').map(i=>i.name),
      tickets:seatCount(b.items),checkedInAt:b.checked_in_at})),total,page,pageSize});
  });
  r.add('get','/operations/stats',{query:dateRange,security:'bearerAuth'},...managers,async(req,res)=>{
    // Capacity is counted once per showtime, including shows with no confirmed bookings.
    const shows=scopedShowtimes(db,req.user,req.validQuery)
      .whereIn('s.status',['on_sale','started','completed'])
      .select('s.id','s.room_id','s.movie_id','c.id as cinema_id','m.title','c.name as cinema');
    const raw=await db.raw(`
      WITH filtered AS (${shows.toSQL().sql}),
      capacity AS (SELECT room_id, count(*) AS seats FROM seats GROUP BY room_id),
      sales AS (
        SELECT b.showtime_id, sum(b.amount) AS revenue, count(*) AS bookings,
          sum((SELECT coalesce(sum((item->>'quantity')::int),0)
            FROM jsonb_array_elements(b.items) AS item WHERE item->>'kind'='seat')) AS tickets
        FROM bookings b JOIN filtered f ON f.id=b.showtime_id
        WHERE b.status='confirmed' GROUP BY b.showtime_id
      )
      SELECT f.movie_id,f.cinema_id,f.title,f.cinema,
        coalesce(sum(sales.revenue),0) AS revenue,
        coalesce(sum(sales.bookings),0) AS bookings,
        coalesce(sum(sales.tickets),0) AS tickets,
        coalesce(sum(capacity.seats),0) AS capacity,
        count(*) AS showtimes
      FROM filtered f LEFT JOIN capacity ON capacity.room_id=f.room_id
      LEFT JOIN sales ON sales.showtime_id=f.id
      GROUP BY f.movie_id,f.cinema_id,f.title,f.cinema
      ORDER BY f.title,f.cinema
    `,shows.toSQL().bindings);
    res.json(raw.rows.map(row=>{
      const tickets=Number(row.tickets),capacity=Number(row.capacity);
      return {...row,revenue:Number(row.revenue),bookings:Number(row.bookings),tickets,capacity,
        showtimes:Number(row.showtimes),occupancyRate:occupancy(tickets,capacity)};
    }));
  });
}
