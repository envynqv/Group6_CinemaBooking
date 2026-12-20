import {randomUUID} from 'node:crypto';
import bcrypt from 'bcrypt';
export async function migrate(db){await db.raw(`
CREATE TABLE IF NOT EXISTS cinemas(id uuid PRIMARY KEY, name text NOT NULL, address text NOT NULL);
CREATE TABLE IF NOT EXISTS rooms(id uuid PRIMARY KEY, cinema_id uuid NOT NULL REFERENCES cinemas, name text NOT NULL, UNIQUE(cinema_id,name));
CREATE TABLE IF NOT EXISTS seats(id uuid PRIMARY KEY, room_id uuid NOT NULL REFERENCES rooms, row_label text NOT NULL, number int NOT NULL CHECK(number>0), type text NOT NULL CHECK(type IN ('regular','vip','couple')), UNIQUE(room_id,row_label,number));
CREATE TABLE IF NOT EXISTS genres(id uuid PRIMARY KEY,name text UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS movies(id uuid PRIMARY KEY,title text NOT NULL, description text NOT NULL, genre_id uuid REFERENCES genres, duration int NOT NULL CHECK(duration>0), poster text NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS showtimes(id uuid PRIMARY KEY,movie_id uuid NOT NULL REFERENCES movies, room_id uuid NOT NULL REFERENCES rooms, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, format text NOT NULL CHECK(format IN ('2D','3D','IMAX')), status text NOT NULL CHECK(status IN ('draft','on_sale','started','completed')), base_price int NOT NULL CHECK(base_price>=0), CHECK(ends_at>starts_at));
CREATE INDEX IF NOT EXISTS showtime_room_time ON showtimes(room_id,starts_at,ends_at);
CREATE INDEX IF NOT EXISTS showtime_movie_time ON showtimes(movie_id,starts_at);
CREATE TABLE IF NOT EXISTS users(id uuid PRIMARY KEY,email text UNIQUE NOT NULL,name text NOT NULL,password_hash text NOT NULL,role text NOT NULL CHECK(role IN ('customer','staff','manager','admin')),cinema_id uuid REFERENCES cinemas, verified boolean NOT NULL DEFAULT false,locked boolean NOT NULL DEFAULT false,verification_hash text,verification_expires timestamptz);
CREATE TABLE IF NOT EXISTS refresh_tokens(token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users,family uuid NOT NULL,expires_at timestamptz NOT NULL,used boolean NOT NULL DEFAULT false,revoked boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS refresh_family ON refresh_tokens(family);
CREATE TABLE IF NOT EXISTS combos(id uuid PRIMARY KEY,name text NOT NULL,price int NOT NULL CHECK(price>=0));
CREATE TABLE IF NOT EXISTS holds(id uuid PRIMARY KEY,showtime_id uuid NOT NULL REFERENCES showtimes,owner text NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS bookings(id uuid PRIMARY KEY,code text UNIQUE NOT NULL,showtime_id uuid NOT NULL REFERENCES showtimes,hold_id uuid UNIQUE NOT NULL REFERENCES holds,user_id uuid REFERENCES users,owner text NOT NULL,contact jsonb NOT NULL,items jsonb NOT NULL,amount int NOT NULL,status text NOT NULL CHECK(status IN ('pending_payment','confirmed','expired','cancelled')),expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),checked_in_at timestamptz);
CREATE TABLE IF NOT EXISTS seat_claims(showtime_id uuid NOT NULL REFERENCES showtimes,seat_id uuid NOT NULL REFERENCES seats,hold_id uuid NOT NULL REFERENCES holds,booking_id uuid REFERENCES bookings,status text NOT NULL CHECK(status IN ('held','sold')),expires_at timestamptz NOT NULL,PRIMARY KEY(showtime_id,seat_id));
CREATE INDEX IF NOT EXISTS claim_expiry ON seat_claims(expires_at) WHERE status='held';
CREATE TABLE IF NOT EXISTS webhook_events(id text PRIMARY KEY,received_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS notification_outbox(id uuid PRIMARY KEY, payload jsonb NOT NULL,sent_at timestamptz);
CREATE TABLE IF NOT EXISTS pricing_rules(
  id uuid PRIMARY KEY,
  code text UNIQUE NOT NULL,
  category text NOT NULL CHECK(category IN ('seat','format','time')),
  label text NOT NULL,
  amount int NOT NULL CHECK(amount>=0),
  enabled boolean NOT NULL DEFAULT true,
  from_hour int,
  to_hour int,
  CHECK(from_hour IS NULL OR from_hour BETWEEN 0 AND 23),
  CHECK(to_hour IS NULL OR to_hour BETWEEN 0 AND 24),
  CHECK((category='time' AND from_hour IS NOT NULL AND to_hour IS NOT NULL AND from_hour<>to_hour)
    OR (category<>'time' AND from_hour IS NULL AND to_hour IS NULL))
);
`);}
export async function seed(db){
  await db('pricing_rules').insert([
    {id:randomUUID(),code:'seat-vip',category:'seat',label:'Ghế VIP',amount:25000,enabled:true},
    {id:randomUUID(),code:'seat-couple',category:'seat',label:'Ghế đôi',amount:80000,enabled:true},
    {id:randomUUID(),code:'format-3d',category:'format',label:'Định dạng 3D',amount:30000,enabled:true},
    {id:randomUUID(),code:'format-imax',category:'format',label:'Định dạng IMAX',amount:60000,enabled:true},
    {id:randomUUID(),code:'time-evening',category:'time',label:'Suất chiếu từ 18h',amount:10000,enabled:true,from_hour:18,to_hour:24},
  ]).onConflict('code').ignore();
  if(await db('cinemas').first())return;
  await db.transaction(async t=>{const cinema=randomUUID(),room=randomUUID(),genre=randomUUID();await t('cinemas').insert({id:cinema,name:'Cinema Central',address:'Quận 1, TP. Hồ Chí Minh'});await t('rooms').insert({id:room,cinema_id:cinema,name:'Phòng 01'});await t('genres').insert({id:genre,name:'Phiêu lưu'});for(const [i,title] of ['Hành trình sao băng','Thành phố ánh sáng','Vùng biển bí ẩn'].entries()){const movie=randomUUID();await t('movies').insert({id:movie,title,description:'Một câu chuyện điện ảnh đầy cảm xúc và bất ngờ.',genre_id:genre,duration:120});for(let d=1;d<=3;d++){let start=new Date();start.setUTCHours(7+i*3,0,0,0);start.setUTCDate(start.getUTCDate()+d);await t('showtimes').insert({id:randomUUID(),movie_id:movie,room_id:room,starts_at:start,ends_at:new Date(+start+7200000),format:['2D','3D','IMAX'][i],status:'on_sale',base_price:75000});}}const seats=[];for(let row=0;row<7;row++)for(let n=1;n<=10;n++)seats.push({id:randomUUID(),room_id:room,row_label:String.fromCharCode(65+row),number:n,type:row===6?'couple':row>=3?'vip':'regular'});await t('seats').insert(seats);await t('combos').insert([{id:randomUUID(),name:'Bắp + nước',price:69000},{id:randomUUID(),name:'Combo đôi',price:119000}]);const password_hash=await bcrypt.hash(process.env.DEMO_PASSWORD,12);for(const role of ['admin','manager','staff','customer'])await t('users').insert({id:randomUUID(),name:role,email:role+'@cinema.test',role,cinema_id:['manager','staff'].includes(role)?cinema:null,password_hash,verified:true});});
}
