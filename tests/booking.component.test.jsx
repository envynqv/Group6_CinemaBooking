// @vitest-environment jsdom
import React, {useReducer} from 'react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {cleanup, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter, Route, Routes} from 'react-router-dom';
import {bookingReducer} from '@cinema/shared';
import {Book, CheckoutContact, SeatMap} from '../apps/web/src/checkout.jsx';
import {api} from '../apps/web/src/api.js';
import {useAuth, useBooking} from '../apps/web/src/context.jsx';

vi.mock('../apps/web/src/api.js', () => ({api: vi.fn()}));
vi.mock('../apps/web/src/context.jsx', () => ({useAuth: vi.fn(), useBooking: vi.fn()}));

afterEach(() => { cleanup(); vi.resetAllMocks(); });

const seats = ['available', 'held', 'sold'].map((status, index) => ({
  id: String(index + 1), row_label: 'A', number: index + 1, type: 'regular', price: 75000, status,
}));

describe('SeatMap', () => {
  it('supports keyboard toggling and identifies unavailable seats by status', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(<SeatMap seats={seats} selected={['1']} onToggle={onToggle}/>);
    const available = screen.getByRole('button', {name: /Ghế A1.*Đang chọn/});
    expect(available.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', {name: /Ghế A2.*Đang được giữ/}).disabled).toBe(true);
    expect(screen.getByRole('button', {name: /Ghế A3.*Đã bán/}).disabled).toBe(true);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('region', {name: 'Sơ đồ ghế'}));
    await user.tab();
    await user.keyboard(' ');
    expect(onToggle).toHaveBeenCalledWith('1');
  });
});

describe('CheckoutContact', () => {
  it('prefills a customer, reports an accessible form error, and submits corrected data', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<CheckoutContact user={{name: 'Test Customer', email: 'USER@CINEMA.TEST'}} total={75000} onSubmit={onSubmit}/>);
    expect(screen.getByLabelText('Họ tên').value).toBe('Test Customer');
    expect(screen.getByLabelText('Email').value).toBe('USER@CINEMA.TEST');
    const phone = screen.getByLabelText('Số điện thoại');
    await user.click(screen.getByRole('button', {name: 'Tiếp tục thanh toán'}));
    expect((await screen.findByRole('alert')).textContent).toMatch(/số điện thoại/);
    expect(phone.getAttribute('aria-describedby')).toBe('checkout-phone-error');
    expect(onSubmit).not.toHaveBeenCalled();
    await user.type(phone, '0901234567');
    await user.click(screen.getByRole('button', {name: 'Tiếp tục thanh toán'}));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(
      {name: 'Test Customer', email: 'user@cinema.test', phone: '0901234567'}, expect.anything(),
    ));
  });
});

describe('Book', () => {
  function renderBooking() {
    const queryClient = new QueryClient({defaultOptions: {queries: {retry: false, gcTime: 0}}});
    useBooking.mockImplementation(() => {
      const [state, dispatch] = useReducer(bookingReducer, {seats: [], hold: null, combos: []});
      return {state, dispatch};
    });
    useAuth.mockReturnValue({ready: true, user: null});
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/book/show']}>
          <Routes>
            <Route path="/book/:id" element={<Book/>}/>
            <Route path="/payment/:id" element={<h1>Trang thanh toán</h1>}/>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('disables only unselected available seats at the eight-seat limit and re-enables them after deselection', async () => {
    const shopper = userEvent.setup();
    const availableSeats = Array.from({length: 10}, (_, index) => ({
      ...seats[0], id: String(index + 1), number: index + 1,
    }));
    const showtime = {starts_at: new Date(Date.now() + 3600000).toISOString(), status: 'on_sale', format: '2D'};
    api.mockImplementation(async path => {
      if (path.endsWith('/seats')) return {showtime, seats: [
        ...availableSeats,
        {...seats[1], id: 'held-seat', row_label: 'B', number: 1},
        {...seats[2], id: 'sold-seat', row_label: 'B', number: 2},
      ]};
      if (path.startsWith('/combos')) return [];
      throw new Error('Unexpected API request');
    });
    renderBooking();
    await screen.findByRole('button', {name: /^Ghế A1,/});
    const seatButton = number => screen.getByRole('button', {name: new RegExp(`^Ghế A${number},`)});
    for (let number = 1; number <= 8; number++) {
      await shopper.click(seatButton(number));
    }

    expect(screen.getByText('Đã chọn 8/8 ghế. Bạn đã đạt giới hạn tối đa.')).toBeTruthy();
    for (let number = 1; number <= 8; number++) {
      expect(seatButton(number).disabled).toBe(false);
      expect(seatButton(number).classList.contains('selected')).toBe(true);
      expect(seatButton(number).classList.contains('seat-limit-disabled')).toBe(false);
    }
    for (const number of [9, 10]) {
      expect(seatButton(number).disabled).toBe(true);
      expect(seatButton(number).classList.contains('seat-limit-disabled')).toBe(true);
    }
    for (const label of [/Ghế B1.*Đang được giữ/, /Ghế B2.*Đã bán/]) {
      const unavailable = screen.getByRole('button', {name: label});
      expect(unavailable.disabled).toBe(true);
      expect(unavailable.classList.contains('seat-limit-disabled')).toBe(false);
    }
    await shopper.click(seatButton(9));
    expect(seatButton(9).getAttribute('aria-pressed')).toBe('false');

    await shopper.click(seatButton(1));
    expect(screen.getByText('Đã chọn 7/8 ghế.')).toBeTruthy();
    expect(screen.queryByText(/Bạn đã đạt giới hạn tối đa/)).toBeNull();
    for (const number of [1, 9, 10]) {
      expect(seatButton(number).disabled).toBe(false);
      expect(seatButton(number).classList.contains('seat-limit-disabled')).toBe(false);
    }

    await shopper.click(seatButton(9));
    expect(screen.getByText('Đã chọn 8/8 ghế. Bạn đã đạt giới hạn tối đa.')).toBeTruthy();
    expect(seatButton(9).getAttribute('aria-pressed')).toBe('true');
    expect(seatButton(1).disabled).toBe(true);
  });

  it('continues a guest checkout after a price conflict, preserving the form and combos', async () => {
    const shopper = userEvent.setup();
    let seatPrice = 75000;
    const showtime = {starts_at: new Date(Date.now() + 3600000).toISOString(), status: 'on_sale', format: '2D'};
    api.mockImplementation(async (path, options) => {
      if (path.endsWith('/seats')) return {showtime, seats: [{...seats[0], price: seatPrice}]};
      if (path.startsWith('/combos')) return [{id: 'combo', price: 20000, name: 'Bắp nước'}];
      if (path === '/holds') return {id: 'hold', expiresAt: new Date(Date.now() + 60000).toISOString()};
      if (path === '/bookings' && options.body.expectedAmount !== seatPrice + 20000) {
        throw Object.assign(new Error('Giá đã thay đổi'), {status: 409});
      }
      return {id: 'booking'};
    });
    renderBooking();
    await shopper.click(await screen.findByRole('button', {name: /Ghế A1/}));
    await shopper.click(screen.getByRole('button', {name: 'Giữ 1 ghế'}));
    await screen.findByText(/Ghế đã giữ/);
    await shopper.selectOptions(screen.getByRole('combobox', {name: /Bắp nước/}), '1');
    await shopper.type(screen.getByLabelText('Họ tên'), 'Khách xem phim');
    await shopper.type(screen.getByLabelText('Email'), 'guest@cinema.test');
    await shopper.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    seatPrice = 90000;
    await shopper.click(screen.getByRole('button', {name: 'Tiếp tục thanh toán'}));
    expect((await screen.findByRole('alert')).textContent).toContain('Giá đã thay đổi');
    await screen.findByText(/110\.000/);
    expect(screen.getByLabelText('Họ tên').value).toBe('Khách xem phim');
    expect(screen.getByRole('combobox', {name: /Bắp nước/}).value).toBe('1');
    await waitFor(() => expect(screen.getByRole('button', {name: 'Tiếp tục thanh toán'}).disabled).toBe(false));
    await shopper.click(screen.getByRole('button', {name: 'Tiếp tục thanh toán'}));
    expect(await screen.findByRole('heading', {name: 'Trang thanh toán'})).toBeTruthy();
    expect(api).toHaveBeenCalledWith('/bookings', expect.objectContaining({
      body: expect.objectContaining({holdId: 'hold', expectedAmount: 110000, combos: [{id: 'combo', quantity: 1}]}),
    }));
  });

  it('releases a held seat and preserves typed contact data while choosing another', async () => {
    const shopper = userEvent.setup();
    let held = false;
    const showtime = {starts_at: new Date(Date.now() + 3600000).toISOString(), status: 'on_sale', format: '2D'};
    api.mockImplementation(async path => {
      if (path.endsWith('/seats')) return {showtime, seats: [
        {...seats[0], status: held ? 'held' : 'available'}, {...seats[1], status: 'available'},
      ]};
      if (path.startsWith('/combos')) return [];
      if (path === '/holds') {
        held = true;
        return {id: 'hold', expiresAt: new Date(Date.now() + 60000).toISOString()};
      }
      if (path === '/holds/hold') held = false;
      return {ok: true};
    });
    renderBooking();
    await shopper.click(await screen.findByRole('button', {name: /Ghế A1/}));
    await shopper.click(screen.getByRole('button', {name: 'Giữ 1 ghế'}));
    await shopper.type(screen.getByLabelText('Họ tên'), 'Khách xem phim');
    const release = await screen.findByRole('button', {name: 'Trả ghế để đổi lựa chọn'});
    await waitFor(() => expect(release.disabled).toBe(false));
    await shopper.click(release);
    await waitFor(() => expect(screen.getByRole('button', {name: /Ghế A2/}).disabled).toBe(false));
    expect(api).toHaveBeenCalledWith('/holds/hold', {method: 'DELETE'});
    await shopper.click(screen.getByRole('button', {name: /Ghế A2/}));
    expect(screen.getByRole('button', {name: /Ghế A2/}).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Họ tên').value).toBe('Khách xem phim');
  });
});
