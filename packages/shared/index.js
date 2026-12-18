import { z } from 'zod';
import { containsHour, MAX_SEATS_PER_BOOKING } from './domain.js';
export const id = z.string().uuid();
export const email = z.string().trim().email().max(254).transform(v=>v.toLowerCase());
export const credentials = z.object({email,password:z.string().min(8).max(72)});
export const registration = credentials.extend({name:z.string().trim().min(2).max(100)});
export const contact = z.object({
  name: z.string().trim().min(2, 'Họ tên phải có ít nhất 2 ký tự').max(100, 'Họ tên tối đa 100 ký tự'),
  email: z.string().trim().email('Email không hợp lệ').max(254, 'Email tối đa 254 ký tự').transform(value => value.toLowerCase()),
  phone: z.string().trim().regex(/^\+?[0-9]{9,15}$/, 'Nhập số điện thoại từ 9 đến 15 chữ số'),
});
export const seatSelection = z.object({showtimeId:id,seatIds:z.array(id).min(1).max(MAX_SEATS_PER_BOOKING).refine(a=>new Set(a).size===a.length,'Ghế trùng')});
const vnd = z.number().int().min(0).max(2147483647);
export const bookingInput = z.object({holdId:id,contact,combos:z.array(z.object({id,quantity:z.number().int().min(1).max(10)})).max(10).default([]),expectedAmount:vnd.optional()});
export const showtimePricing = z.object({
  seatSurcharges: z.object({regular:vnd, vip:vnd, couple:vnd}),
  formatSurcharges: z.object({'2D':vnd, '3D':vnd, IMAX:vnd}),
  timeSurcharges: z.array(z.object({
    fromHour:z.number().int().min(0).max(23),
    toHour:z.number().int().min(0).max(24),
    amount:vnd,
  }).refine(rule => rule.fromHour !== rule.toHour, 'Khung giờ phải có độ dài dương')).max(24)
    .refine(rules => Array.from({length:24}, (_, hour) => hour)
      .every(hour => rules.filter(rule => containsHour(rule, hour)).length <= 1), 'Khung giờ bị trùng'),
});
export const paymentInput = z.object({outcome:z.enum(['success','failure'])});
export const pageInput = z.object({page:z.coerce.number().int().min(1).default(1),pageSize:z.coerce.number().int().min(1).max(100).default(20)});
export {seatPrice,bookingReducer,MAX_SEATS_PER_BOOKING} from './domain.js';
export const money=v=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'}).format(v);
export const dateTime=v=>new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(v));
