import React, {useEffect, useState} from 'react';
import {useNavigate, useParams} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {contact, dateTime, money, MAX_SEATS_PER_BOOKING} from '@cinema/shared';
import {useAuth, useBooking} from './context';
import {api} from './api';
import {Button, Card, ErrorText, Field} from './ui';
import './checkout.css';

const seatTypes = {regular: 'Thường', vip: 'VIP', couple: 'Ghế đôi'};
const seatStatuses = {available: 'Còn trống', held: 'Đang được giữ', sold: 'Đã bán'};
const emptySelection = {seats: [], combos: [], hold: null};

export function SeatMap({seats, selected, onToggle, disabled}) {
  const limitReached = selected.length >= MAX_SEATS_PER_BOOKING;
  const rows = new Map();
  for (const seat of seats) {
    if (!rows.has(seat.row_label)) rows.set(seat.row_label, []);
    rows.get(seat.row_label).push(seat);
  }
  return (
    <div className="seat-area">
      <div className="screen">MÀN HÌNH</div>
      <div className="seat-scroll" role="region" aria-label="Sơ đồ ghế" tabIndex={0}>
        {[...rows].map(([row, rowSeats]) => (
          <div className="seat-row" key={row}>
            <span aria-hidden="true">{row}</span>
            {rowSeats.map(seat => {
              const isSelected = selected.includes(seat.id);
              const limited = limitReached && !isSelected && seat.status === 'available';
              const status = isSelected ? 'Đang chọn' : seatStatuses[seat.status];
              return (
                <button
                  key={seat.id}
                  type="button"
                  aria-label={`Ghế ${row}${seat.number}, ${seatTypes[seat.type]}, ${money(seat.price)}, ${status}${limited ? ', đã đạt giới hạn chọn ghế' : ''}`}
                  aria-pressed={isSelected}
                  className={`seat ${seat.type} ${isSelected ? 'selected' : seat.status}${limited ? ' seat-limit-disabled' : ''}`}
                  disabled={disabled || limited || (seat.status !== 'available' && !isSelected)}
                  onClick={() => onToggle(seat.id)}
                >
                  {seat.number}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="legend">
        <span>□ Thường</span>
        <span className="vip-label">□ VIP</span>
        <span className="couple-label">□ Đôi</span>
        <span>■ Đã giữ/bán</span>
        <span className="selected-label">■ Đang chọn</span>
      </div>
      <p className={limitReached ? 'seat-count seat-count-limit' : 'seat-count'} role="status">
        Đã chọn {selected.length}/{MAX_SEATS_PER_BOOKING} ghế.{limitReached && ' Bạn đã đạt giới hạn tối đa.'}
      </p>
    </div>
  );
}

export function CheckoutContact({user, disabled, onSubmit, total}) {
  const {register, handleSubmit, formState: {errors}} = useForm({
    resolver: zodResolver(contact),
    defaultValues: {name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? ''},
  });

  return (
    <form onSubmit={handleSubmit(onSubmit)} aria-label="Thông tin liên hệ" noValidate>
      {[
        {name: 'name', label: 'Họ tên', autoComplete: 'name', type: 'text'},
        {name: 'email', label: 'Email', autoComplete: 'email', type: 'email'},
        {name: 'phone', label: 'Số điện thoại', autoComplete: 'tel', type: 'tel'},
      ].map(({name, label, autoComplete, type}) => (
        <div className="checkout-contact-field" key={name}>
          <Field label={label}>
            <input
              {...register(name)}
              type={type}
              autoComplete={autoComplete}
              required
              aria-invalid={Boolean(errors[name])}
              aria-describedby={errors[name] ? `checkout-${name}-error` : undefined}
            />
          </Field>
          {errors[name] && <small className="error" id={`checkout-${name}-error`} role="alert">{errors[name].message}</small>}
        </div>
      ))}
      <div className="total"><span>Tạm tính</span><strong>{money(total)}</strong></div>
      <Button disabled={disabled}>Tiếp tục thanh toán</Button>
    </form>
  );
}

const secondsRemaining = hold => hold
  ? Math.max(0, Math.ceil((+new Date(hold.expiresAt) - Date.now()) / 1000))
  : 0;

export function Book() {
  const {id} = useParams();
  return <BookingPage key={id} showtimeId={id}/>;
}

function BookingPage({showtimeId}) {
  const navigate = useNavigate();
  const {state, dispatch} = useBooking();
  const {user, ready} = useAuth();
  const selection = state.showtimeId === showtimeId ? state : emptySelection;
  const {hold, seats: selected, combos: selectedCombos} = selection;
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(() => secondsRemaining(hold));
  const seatQuery = useQuery({
    queryKey: ['seats', showtimeId],
    queryFn: () => api('/showtimes/' + showtimeId + '/seats'),
    refetchInterval: 3000,
  });
  const comboQuery = useQuery({
    queryKey: ['combos'],
    queryFn: () => api('/combos?pageSize=100'),
  });

  useEffect(() => { dispatch({type: 'SHOW', id: showtimeId}); }, [showtimeId, dispatch]);
  useEffect(() => {
    setSeconds(secondsRemaining(hold));
    if (!hold) return;
    const timer = setInterval(() => setSeconds(secondsRemaining(hold)), 500);
    return () => clearInterval(timer);
  }, [hold]);
  useEffect(() => {
    if (!seatQuery.data || hold || busy || !selected.length) return;
    const available = new Set(seatQuery.data.seats.filter(seat => seat.status === 'available').map(seat => seat.id));
    const unavailable = selected.filter(id => !available.has(id));
    if (unavailable.length) {
      dispatch({type: 'UNAVAILABLE_SEATS', ids: unavailable});
      setNotice('Một số ghế vừa được giữ hoặc đã bán. Vui lòng kiểm tra lựa chọn.');
    }
  }, [seatQuery.data, selected, hold, busy, dispatch]);
  useEffect(() => {
    if (!comboQuery.data || busy || !selectedCombos.length) return;
    const current = selectedCombos.filter(combo => comboQuery.data.some(item => item.id === combo.id));
    if (current.length !== selectedCombos.length) {
      dispatch({type: 'COMBOS', combos: current});
      setNotice('Một số combo không còn phục vụ. Vui lòng kiểm tra lại tổng tiền.');
    }
  }, [comboQuery.data, selectedCombos, busy, dispatch]);

  const showtime = seatQuery.data?.showtime;
  const seats = seatQuery.data?.seats ?? [];
  const combos = comboQuery.data ?? [];
  const chosen = seats.filter(seat => selected.includes(seat.id));
  const total = chosen.reduce((sum, seat) => sum + seat.price, 0)
    + selectedCombos.reduce((sum, combo) => sum + combo.quantity * (combos.find(item => item.id === combo.id)?.price ?? 0), 0);
  const onSale = showtime?.status === 'on_sale' && +new Date(showtime.starts_at) > Date.now();

  async function createHold() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const newHold = await api('/holds', {method: 'POST', body: {showtimeId, seatIds: selected}});
      dispatch({type: 'HOLD', hold: newHold, showtimeId});
      setSeconds(secondsRemaining(newHold));
      await seatQuery.refetch();
    } catch (cause) {
      setError(cause);
      await seatQuery.refetch();
    } finally {
      setBusy(false);
    }
  }

  async function changeSeats() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (secondsRemaining(hold)) await api('/holds/' + hold.id, {method: 'DELETE'});
      await seatQuery.refetch();
      dispatch({type: 'RELEASE_HOLD', id: hold.id});
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function submit(details) {
    if (!secondsRemaining(hold)) {
      setError(new Error('Giữ ghế đã hết hạn. Vui lòng chọn lại ghế.'));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const booking = await api('/bookings', {
        method: 'POST',
        body: {holdId: hold.id, contact: details, combos: selectedCombos, expectedAmount: total},
      });
      dispatch({type: 'RESET'});
      navigate('/payment/' + booking.id);
    } catch (cause) {
      setError(cause);
      if ([409, 422].includes(cause.status)) {
        await Promise.all([seatQuery.refetch(), comboQuery.refetch()]);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Chọn ghế của bạn</h1>
      <ErrorText error={error || seatQuery.error || comboQuery.error}/>
      {notice && <p role="status">{notice}</p>}
      <div className="booking-grid checkout">
        <Card>
          {seatQuery.isPending && <p role="status">Đang tải sơ đồ ghế…</p>}
          {showtime && <p>{dateTime(showtime.starts_at)} · {showtime.format}</p>}
          {showtime && !onSale && <p>Suất chiếu đã ngừng mở bán.</p>}
          {seats.length > 0 && <SeatMap
            seats={seats}
            selected={selected}
            disabled={Boolean(hold) || busy || !onSale}
            onToggle={id => { setNotice(null); dispatch({type: 'SEAT', id}); }}
          />}
          {hold ? (
            <>
              {seconds > 0
                ? <p className="success">Ghế đã giữ · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</p>
                : <p role="status">Lượt giữ ghế đã hết hạn.</p>}
              <Button className="secondary" disabled={busy} onClick={changeSeats}>
                {seconds > 0 ? 'Trả ghế để đổi lựa chọn' : 'Chọn lại ghế'}
              </Button>
            </>
          ) : (
            <Button disabled={!selected.length || busy || !ready || !onSale} onClick={createHold}>
              Giữ {selected.length} ghế
            </Button>
          )}
        </Card>
        <Card>
          <h2>Thông tin đặt vé</h2>
          <p>Ghế: {chosen.map(seat => seat.row_label + seat.number).join(', ') || 'Chưa chọn'}</p>
          <h3>Bắp nước</h3>
          {comboQuery.isPending && <p role="status">Đang tải combo…</p>}
          {combos.map(combo => (
            <Field key={combo.id} label={`${combo.name} · ${money(combo.price)}`}>
              <select
                disabled={busy}
                value={selectedCombos.find(item => item.id === combo.id)?.quantity ?? 0}
                onChange={event => {
                  const quantity = Number(event.target.value);
                  const next = selectedCombos.filter(item => item.id !== combo.id);
                  if (quantity) next.push({id: combo.id, quantity});
                  dispatch({type: 'COMBOS', combos: next});
                }}
              >
                {Array.from({length: 6}, (_, quantity) => <option key={quantity}>{quantity}</option>)}
              </select>
            </Field>
          ))}
          {ready ? <CheckoutContact
            user={user}
            total={total}
            disabled={!hold || !seconds || busy || !onSale || comboQuery.isPending}
            onSubmit={submit}
          /> : <p role="status">Đang kiểm tra phiên đăng nhập…</p>}
        </Card>
      </div>
    </>
  );
}
