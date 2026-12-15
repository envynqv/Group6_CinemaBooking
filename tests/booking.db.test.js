import {randomBytes, randomUUID} from 'node:crypto';
import bcrypt from 'bcrypt';
import knex from 'knex';
import request from 'supertest';
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {makeApp, routes} from '@cinema/shared/server';
import {authModule} from '../services/api/src/auth.js';
import {bookingModule} from '../services/api/src/booking.js';
import {migrate} from '../services/api/src/db.js';

const databaseUrl = process.env.BOOKING_TEST_DATABASE_URL;
const testSchema = 'booking_test_' + randomUUID().replaceAll('-', '');
const guest = () => ({'x-guest-token': randomBytes(32).toString('hex')});
const contact = {name: 'Khách kiểm thử', email: 'guest@cinema.test', phone: '0901234567'};

describe.runIf(Boolean(databaseUrl))('Booking API with PostgreSQL', () => {
  let db;
  let api;
  let fixture;

  beforeAll(async () => {
    vi.stubEnv('GUEST_SECRET', randomBytes(32).toString('hex'));
    vi.stubEnv('JWT_SECRET', randomBytes(32).toString('hex'));
    vi.stubEnv('WEB_ORIGIN', 'http://localhost:5173');
    db = knex({client: 'pg', connection: databaseUrl, searchPath: [testSchema]});
    await db.raw('create schema ??', [testSchema]);
    await migrate(db);
    // Model the nullable config supplied by catalog B04 once its migration is integrated.
    await db.schema.alterTable('showtimes', table => table.jsonb('pricing'));
    const app = makeApp(db, 'booking-test');
    const registry = routes(app, 'Booking integration');
    const auth = authModule(db, registry, (_req, _res, next) => next());
    bookingModule(db, registry, auth);
    registry.finish();
    api = request(app);
  }, 12000);

  afterAll(async () => {
    try {
      if (db) await db.raw('drop schema if exists ?? cascade', [testSchema]);
    } finally {
      await db?.destroy();
      vi.unstubAllEnvs();
    }
  });

  beforeEach(async () => {
    const cinemaId = randomUUID();
    const roomId = randomUUID();
    const movieId = randomUUID();
    const seats = ['regular', 'vip', 'couple'].map((type, index) => ({
      id: randomUUID(), room_id: roomId, row_label: 'A', number: index + 1, type,
    }));
    const shows = Array.from({length: 3}, (_, index) => ({
      id: randomUUID(), movie_id: movieId, room_id: roomId,
      starts_at: new Date(Date.now() + (24 + index * 3) * 3600000),
      ends_at: new Date(Date.now() + (26 + index * 3) * 3600000),
      format: '2D', status: 'on_sale', base_price: 75000,
    }));
    await db('cinemas').insert({id: cinemaId, name: 'Rạp thử', address: 'TP.HCM'});
    await db('rooms').insert({id: roomId, cinema_id: cinemaId, name: 'Phòng thử'});
    await db('movies').insert({id: movieId, title: 'Phim thử', duration: 120, description: 'Mẫu'});
    await db('seats').insert(seats);
    await db('showtimes').insert(shows);
    const combo = {id: randomUUID(), name: 'Bắp nước', price: 42000};
    await db('combos').insert(combo);
    fixture = {seats, shows, combo};
  });

  function hold(headers, show = 0, indexes = [0]) {
    return api.post('/holds').set(headers).send({
      showtimeId: fixture.shows[show].id,
      seatIds: indexes.map(index => fixture.seats[index].id),
    });
  }

  function checkout(headers, holdId, input = {}) {
    return api.post('/bookings').set(headers).send({holdId, contact, ...input});
  }

  function seatMap(show = 0) {
    return api.get('/showtimes/' + fixture.shows[show].id + '/seats').expect(200);
  }

  it('serializes the quota for one owner across different showtimes', async () => {
    const owner = guest();
    const results = await Promise.all([hold(owner, 0), hold(owner, 1), hold(owner, 2)]);
    expect(results.map(response => response.status).sort()).toEqual([201, 201, 429]);
  });

  it('counts pending payment holds until expiry and excludes a confirmed booking', async () => {
    const owner = guest();
    const pendingHold = (await hold(owner, 0).expect(201)).body.id;
    await checkout(owner, pendingHold).expect(201);
    const completedHold = (await hold(owner, 1).expect(201)).body.id;
    const booked = (await checkout(owner, completedHold).expect(201)).body;
    await hold(owner, 2).expect(429);
    await db('bookings').where({id: booked.id}).update({status: 'confirmed'});
    await db('seat_claims').where({booking_id: booked.id}).update({status: 'sold'});
    await hold(owner, 2).expect(201);
    expect((await seatMap(1)).body.seats[0].status).toBe('sold');
  });

  it('lets only one guest hold a seat and rolls back a mixed-seat conflict', async () => {
    const results = await Promise.all([hold(guest(), 0, [0, 1]), hold(guest(), 0, [0, 2])]);
    expect(results.map(response => response.status).sort()).toEqual([201, 409]);
    expect((await seatMap()).body.seats.map(seat => seat.status).sort()).toEqual(['available', 'held', 'held']);
    expect(await db('holds').where({showtime_id: fixture.shows[0].id})).toHaveLength(1);
  });

  it('releases expired claims from the current availability view and permits a new hold', async () => {
    const owner = guest();
    const previous = (await hold(owner).expect(201)).body.id;
    const expiredAt = new Date(Date.now() - 1000);
    await db('holds').where({id: previous}).update({expires_at: expiredAt});
    await db('seat_claims').where({hold_id: previous}).update({expires_at: expiredAt});
    expect((await seatMap()).body.seats[0].status).toBe('available');
    await checkout(owner, previous).expect(409);
    await hold(guest()).expect(201);
    expect((await seatMap()).body.seats[0].status).toBe('held');
  });

  it('lets the owner release a hold repeatedly and choose a different seat', async () => {
    const owner = guest();
    const previous = (await hold(owner).expect(201)).body.id;
    await api.delete('/holds/' + previous).set(guest()).expect(404);
    expect((await seatMap()).body.seats[0].status).toBe('held');
    await api.delete('/holds/' + previous).set(owner).expect(200);
    await api.delete('/holds/' + previous).set(owner).expect(200);
    await checkout(owner, previous).expect(409);
    expect((await seatMap()).body.seats[0].status).toBe('available');
    await hold(owner, 0, [1]).expect(201);
    expect((await seatMap()).body.seats[1].status).toBe('held');
  });

  it('protects pending and sold seats from hold release', async () => {
    const owner = guest();
    const holdId = (await hold(owner).expect(201)).body.id;
    const bookingId = (await checkout(owner, holdId).expect(201)).body.id;
    await api.delete('/holds/' + holdId).set(owner).expect(409);
    await db('bookings').where({id: bookingId}).update({status: 'confirmed'});
    await db('seat_claims').where({booking_id: bookingId}).update({status: 'sold'});
    await api.delete('/holds/' + holdId).set(owner).expect(409);
    await hold(guest()).expect(409);
    expect((await seatMap()).body.seats[0].status).toBe('sold');
  });

  it('serializes hold release against checkout', async () => {
    const owner = guest();
    const holdId = (await hold(owner).expect(201)).body.id;
    const [release, book] = await Promise.all([api.delete('/holds/' + holdId).set(owner), checkout(owner, holdId)]);
    expect([[200, 409], [409, 201]]).toContainEqual([release.status, book.status]);
    expect((await seatMap()).body.seats[0].status).toBe(book.status === 201 ? 'held' : 'available');
  });

  it('reuses the booking on concurrent retry and protects checkout and reads by owner', async () => {
    const owner = guest();
    const holdId = (await hold(owner).expect(201)).body.id;
    await checkout(guest(), holdId).expect(404);
    const results = await Promise.all([checkout(owner, holdId).expect(201), checkout(owner, holdId).expect(201)]);
    expect(results[0].body.id).toBe(results[1].body.id);
    expect(await db('bookings').where({hold_id: holdId})).toHaveLength(1);
    await api.get('/bookings/' + results[0].body.id).set(guest()).expect(404);
    await api.get('/bookings/' + results[0].body.id).set(owner).expect(200);
  });

  it('quotes configured prices, requires acceptance after a change and freezes booked totals', async () => {
    const showtime = fixture.shows[0];
    const pricing = {
      seatSurcharges: {regular: 0, vip: 3000, couple: 15000},
      formatSurcharges: {'2D': 0, '3D': 12000, IMAX: 34000},
      timeSurcharges: [{fromHour: 0, toHour: 24, amount: 1500}],
    };
    await db('showtimes').where({id: showtime.id}).update({pricing: JSON.stringify(pricing), format: 'IMAX'});
    const oldPrice = (await seatMap()).body.seats[1].price;
    expect(oldPrice).toBe(113500);
    const owner = guest();
    const holdId = (await hold(owner, 0, [1]).expect(201)).body.id;
    const combos = [{id: fixture.combo.id, quantity: 2}];
    await db('showtimes').where({id: showtime.id}).update({base_price: 90000});
    await checkout(owner, holdId, {combos, expectedAmount: oldPrice + 84000}).expect(409);
    expect(await db('bookings').where({hold_id: holdId})).toHaveLength(0);
    const currentPrice = (await seatMap()).body.seats[1].price;
    const booking = (await checkout(owner, holdId, {combos, expectedAmount: currentPrice + 84000, amount: 1}).expect(201)).body;
    expect(booking.amount).toBe(212500);
    await db('showtimes').where({id: showtime.id}).update({base_price: 100000});
    const retry = (await checkout(owner, holdId, {combos, expectedAmount: 222500}).expect(201)).body;
    expect(retry).toEqual(booking);
  });

  it('associates authenticated checkout and history with the customer', async () => {
    const userId = randomUUID();
    const email = userId + '@cinema.test';
    await db('users').insert({
      id: userId, email, name: 'Khách tài khoản', role: 'customer', verified: true,
      password_hash: await bcrypt.hash('Cinema test password', 4),
    });
    const login = await api.post('/auth/login').set('origin', process.env.WEB_ORIGIN)
      .send({email, password: 'Cinema test password'}).expect(200);
    const headers = {authorization: 'Bearer ' + login.body.accessToken};
    const holdId = (await hold(headers).expect(201)).body.id;
    const booking = (await checkout(headers, holdId).expect(201)).body;
    const history = (await api.get('/me/bookings').set(headers).expect(200)).body;
    expect(history.map(item => item.id)).toEqual([booking.id]);
    expect((await db('bookings').where({id: booking.id}).first()).user_id).toBe(userId);
  });

  it('documents the new hold endpoints and status codes in OpenAPI', async () => {
    const {paths} = (await api.get('/openapi.json').expect(200)).body;
    expect(paths['/holds'].post.responses).toHaveProperty('201');
    expect(paths['/holds'].post.responses).toHaveProperty('429');
    expect(paths['/holds/{id}'].delete.responses).toHaveProperty('409');
    expect(paths['/bookings'].post.requestBody.content['application/json'].schema.properties)
      .toHaveProperty('expectedAmount');
  });
});
