import {randomUUID, randomBytes} from 'node:crypto';
import {z} from 'zod';
import {id, seatSelection, bookingInput, seatPrice, showtimePricing} from '@cinema/shared';
import {fail} from '@cinema/shared/server';

const params = z.object({id});
const dated = z.iso.datetime();
const holdResponse = z.object({id, expiresAt: dated});
const showtimeResponse = z.object({
  id, movie_id: id, room_id: id, starts_at: dated, ends_at: dated,
  format: z.string(), status: z.string(), base_price: z.number().int(),
});
const seatResponse = z.object({
  id, room_id: id, row_label: z.string(), number: z.number().int(), type: z.string(),
  status: z.enum(['available', 'held', 'sold']), price: z.number().int(),
});
const bookingResponse = z.object({
  id, code: z.string(), status: z.enum(['pending_payment', 'confirmed', 'expired', 'cancelled']),
  amount: z.number().int(), expiresAt: dated, checkedInAt: dated.nullable(),
  items: z.array(z.object({
    kind: z.enum(['seat', 'combo']), id, name: z.string(),
    quantity: z.number().int(), price: z.number().int(),
  })),
});
const success = (description, schema) => ({
  description, content: {'application/json': {schema}},
});

function isOnSale(showtime, now) {
  return showtime?.status === 'on_sale' && +new Date(showtime.starts_at) > +now;
}

function priceForShowtime(showtime) {
  const hour = (new Date(showtime.starts_at).getUTCHours() + 7) % 24;
  let pricing;
  if (showtime.pricing != null) {
    const parsed = showtimePricing.safeParse(showtime.pricing);
    if (!parsed.success) throw new Error('Invalid showtime pricing configuration');
    pricing = parsed.data;
  }
  return seat => seatPrice(showtime.base_price, seat.type, showtime.format, hour, pricing);
}

export function bookingSeats(db, r, {optionalAuth, owner}, bookingDto) {
  r.add('get', '/showtimes/:id/seats', {
    params,
    responses: {200: success('Sơ đồ ghế và giá hiện tại', z.object({
      showtime: showtimeResponse, seats: z.array(seatResponse),
    }))},
  }, async (req, res) => {
    const row = await db('showtimes').where(req.params).first();
    if (!row) throw fail(404, 'Suất chiếu không tồn tại');
    const {pricing, ...showtime} = row;
    const price = priceForShowtime(row);
    const seats = await db('seats as s')
      .leftJoin('seat_claims as c', join => join.on('c.seat_id', '=', 's.id')
        .andOnVal('c.showtime_id', '=', showtime.id))
      .where('s.room_id', row.room_id)
      .select('s.*', db.raw("case when c.status = 'sold' then 'sold' when c.expires_at > ? then 'held' else 'available' end as status", [new Date()]))
      .orderBy(['s.row_label', 's.number']);
    res.json({showtime, seats: seats.map(seat => ({...seat, price: price(seat)}))});
  });

  r.add('post', '/holds', {
    body: seatSelection,
    responses: {
      200: null,
      201: success('Đã giữ ghế', holdResponse),
      429: {description: 'Quá số lượt giữ đang hoạt động hoặc quá giới hạn yêu cầu'},
    },
  }, optionalAuth, async (req, res) => {
    const currentOwner = owner(req);
    const {showtimeId, seatIds} = req.body;
    const result = await db.transaction(async trx => {
      // Quota applies across showtimes. Serialize check + insert for this owner first.
      await trx.raw('select pg_advisory_xact_lock(hashtextextended(?, 0))', [currentOwner]);
      const showtime = await trx('showtimes').where({id: showtimeId}).forUpdate().first();
      const now = new Date();
      if (!isOnSale(showtime, now)) throw fail(409, 'Suất chiếu không mở bán');

      const active = await trx('holds as h').where('h.owner', currentOwner)
        .where('h.expires_at', '>', now)
        .whereExists(trx('seat_claims as c').select(trx.raw('1'))
          .whereColumn('c.hold_id', 'h.id').where('c.status', 'held').where('c.expires_at', '>', now))
        .count('* as n').first();
      if (Number(active.n) >= 2) throw fail(429, 'Đã có quá nhiều lượt giữ ghế');

      const seats = await trx('seats').where({room_id: showtime.room_id}).whereIn('id', seatIds);
      if (seats.length !== seatIds.length) throw fail(422, 'Ghế không hợp lệ');
      await trx('seat_claims').where({showtime_id: showtime.id, status: 'held'})
        .where('expires_at', '<=', now).delete();
      const hold = {
        id: randomUUID(),
        showtime_id: showtime.id,
        owner: currentOwner,
        expires_at: new Date(Math.min(+now + 5 * 60000, +new Date(showtime.starts_at))),
      };
      await trx('holds').insert(hold);
      const claimed = await trx('seat_claims').insert(seats.map(seat => ({
        showtime_id: showtime.id, seat_id: seat.id, hold_id: hold.id,
        status: 'held', expires_at: hold.expires_at,
      }))).onConflict(['showtime_id', 'seat_id']).ignore().returning('seat_id');
      if (claimed.length !== seats.length) throw fail(409, 'Một hoặc nhiều ghế vừa được giữ hoặc đã bán');
      return {id: hold.id, expiresAt: hold.expires_at};
    });
    res.status(201).json(result);
  });

  r.add('delete', '/holds/:id', {
    params, responses: {200: success('Đã trả ghế giữ', z.object({ok: z.literal(true)}))},
  }, optionalAuth, async (req, res) => {
    const currentOwner = owner(req);
    await db.transaction(async trx => {
      const hold = await trx('holds').where({id: req.params.id, owner: currentOwner}).forUpdate().first();
      if (!hold) throw fail(404, 'Không tìm thấy giữ ghế');
      if (await trx('bookings').where({hold_id: hold.id}).first('id')) {
        throw fail(409, 'Lượt giữ ghế đã được chuyển thành đặt chỗ');
      }
      await trx('seat_claims').where({hold_id: hold.id, status: 'held'}).whereNull('booking_id').delete();
      await trx('holds').where({id: hold.id}).where('expires_at', '>', trx.fn.now())
        .update({expires_at: trx.fn.now()});
    });
    res.json({ok: true});
  });

  r.add('post', '/bookings', {
    body: bookingInput,
    responses: {200: null, 201: success('Đặt chỗ chờ thanh toán', bookingResponse)},
  }, optionalAuth, async (req, res) => {
    const currentOwner = owner(req);
    const {holdId, contact, combos, expectedAmount} = req.body;
    const booking = await db.transaction(async trx => {
      const hold = await trx('holds').where({id: holdId, owner: currentOwner}).forUpdate().first();
      if (!hold) throw fail(404, 'Không tìm thấy giữ ghế');
      const existing = await trx('bookings').where({hold_id: hold.id}).first();
      if (existing?.status === 'confirmed') return existing;
      const showtime = await trx('showtimes').where({id: hold.showtime_id}).forShare().first();
      const now = new Date();
      if (+new Date(hold.expires_at) <= +now) throw fail(409, 'Giữ ghế hết hạn');
      if (existing) return existing;
      if (!isOnSale(showtime, now)) throw fail(409, 'Suất chiếu đóng bán');

      const seats = await trx('seat_claims as c').join('seats as s', 's.id', 'c.seat_id')
        .where({'c.hold_id': hold.id, 'c.status': 'held'}).where('c.expires_at', '>', now).select('s.*');
      if (!seats.length) throw fail(409, 'Không còn ghế');
      const price = priceForShowtime(showtime);
      const items = seats.map(seat => ({
        kind: 'seat', id: seat.id, name: seat.row_label + seat.number, quantity: 1, price: price(seat),
      }));
      const quantities = new Map(combos.map(combo => [combo.id, combo.quantity]));
      if (quantities.size !== combos.length) throw fail(422, 'Combo trùng');
      const comboRows = await trx('combos').whereIn('id', [...quantities.keys()]);
      if (comboRows.length !== combos.length) throw fail(422, 'Combo không hợp lệ');
      for (const combo of comboRows) {
        items.push({
          kind: 'combo', id: combo.id, name: combo.name, quantity: quantities.get(combo.id), price: combo.price,
        });
      }
      const amount = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
      if (amount > 2147483647) throw fail(422, 'Tổng tiền vượt giới hạn');
      if (expectedAmount !== undefined && expectedAmount !== amount) {
        throw fail(409, 'Giá đã thay đổi. Vui lòng xem lại tổng tiền trước khi tiếp tục.');
      }

      const [saved] = await trx('bookings').insert({
        id: randomUUID(), code: randomBytes(8).toString('hex').toUpperCase(),
        showtime_id: showtime.id, hold_id: hold.id, user_id: req.user?.id ?? null,
        owner: currentOwner, contact: JSON.stringify(contact), items: JSON.stringify(items),
        amount, status: 'pending_payment', expires_at: hold.expires_at,
      }).returning('*');
      await trx('seat_claims').where({hold_id: hold.id, status: 'held'}).update({booking_id: saved.id});
      return saved;
    });
    res.status(201).json(bookingDto(booking));
  });
}
