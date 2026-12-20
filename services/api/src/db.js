import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import bcrypt from 'bcrypt';

export async function migrate(db){
  await db.migrate.latest({
    directory:fileURLToPath(new URL('../migrations',import.meta.url)),
  });
}

export async function seed(db){
  await db.transaction(async t=>{
    await t.raw('SELECT pg_advisory_xact_lock(?)',[726521049285]);
    await t('pricing_rules').insert([
      {id:randomUUID(),code:'seat-vip',category:'seat',label:'Ghế VIP',amount:25000,enabled:true},
      {id:randomUUID(),code:'seat-couple',category:'seat',label:'Ghế đôi',amount:80000,enabled:true},
      {id:randomUUID(),code:'format-3d',category:'format',label:'Định dạng 3D',amount:30000,enabled:true},
      {id:randomUUID(),code:'format-imax',category:'format',label:'Định dạng IMAX',amount:60000,enabled:true},
      {id:randomUUID(),code:'time-evening',category:'time',label:'Suất chiếu từ 18h',amount:10000,enabled:true,from_hour:18,to_hour:24},
    ]).onConflict('code').ignore();
    if(await t('cinemas').first())return;

    const cinema=randomUUID(),room=randomUUID(),genre=randomUUID();
    await t('cinemas').insert({id:cinema,name:'Cinema Central',address:'Quận 1, TP. Hồ Chí Minh'});
    await t('rooms').insert({id:room,cinema_id:cinema,name:'Phòng 01'});
    await t('genres').insert({id:genre,name:'Phiêu lưu'});
    for(const [i,title] of ['Hành trình sao băng','Thành phố ánh sáng','Vùng biển bí ẩn'].entries()){
      const movie=randomUUID();
      await t('movies').insert({
        id:movie,title,description:'Một câu chuyện điện ảnh đầy cảm xúc và bất ngờ.',
        genre_id:genre,duration:120,
      });
      for(let d=1;d<=3;d++){
        const start=new Date();
        start.setUTCHours(7+i*3,0,0,0);
        start.setUTCDate(start.getUTCDate()+d);
        await t('showtimes').insert({
          id:randomUUID(),movie_id:movie,room_id:room,starts_at:start,
          ends_at:new Date(+start+7200000),format:['2D','3D','IMAX'][i],
          status:'on_sale',base_price:75000,
        });
      }
    }
    const seats=[];
    for(let row=0;row<7;row++)for(let number=1;number<=10;number++){
      seats.push({
        id:randomUUID(),room_id:room,row_label:String.fromCharCode(65+row),
        number,type:row===6?'couple':row>=3?'vip':'regular',
      });
    }
    await t('seats').insert(seats);
    await t('combos').insert([
      {id:randomUUID(),name:'Bắp + nước',price:69000},
      {id:randomUUID(),name:'Combo đôi',price:119000},
    ]);
    const password_hash=await bcrypt.hash(process.env.DEMO_PASSWORD,12);
    for(const role of ['admin','manager','staff','customer']){
      await t('users').insert({
        id:randomUUID(),name:role,email:role+'@cinema.test',role,
        cinema_id:['manager','staff'].includes(role)?cinema:null,password_hash,verified:true,
      });
    }
  });
}
