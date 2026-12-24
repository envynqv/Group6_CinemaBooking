export async function up(knex){
  await knex.raw('CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public');
  const {rows:[trigramExtension]}=await knex.raw(`
    SELECT namespace.nspname AS schema_name
    FROM pg_extension AS extension
    JOIN pg_namespace AS namespace ON namespace.oid=extension.extnamespace
    WHERE extension.extname='pg_trgm'
  `);
  if(!trigramExtension)throw new Error('PostgreSQL pg_trgm extension is not available');
  const trigramOperatorClass=[
    knex.client.wrapIdentifier(trigramExtension.schema_name),
    knex.client.wrapIdentifier('gin_trgm_ops'),
  ].join('.');
  await knex.raw(`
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

    CREATE INDEX IF NOT EXISTS movies_title_order_idx ON movies(title,id);
    CREATE INDEX IF NOT EXISTS movies_title_trgm_idx ON movies USING gin(title ${trigramOperatorClass});
    CREATE INDEX IF NOT EXISTS movies_genre_title_idx ON movies(genre_id,title,id) WHERE genre_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS rooms_cinema_id_idx ON rooms(cinema_id);
    CREATE INDEX IF NOT EXISTS showtime_public_start_idx ON showtimes(starts_at) WHERE status='on_sale';
    CREATE INDEX IF NOT EXISTS showtime_public_format_start_idx ON showtimes(format,starts_at) WHERE status='on_sale';
    CREATE INDEX IF NOT EXISTS showtime_public_date_idx
      ON showtimes(((starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)) WHERE status='on_sale';
    CREATE INDEX IF NOT EXISTS showtime_public_hour_idx
      ON showtimes((EXTRACT(hour FROM (starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')))) WHERE status='on_sale';
  `);
}

export async function down(){
  throw new Error('The initial Core schema migration is a non-destructive baseline and cannot be rolled back.');
}
