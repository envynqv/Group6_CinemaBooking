export const CANCELLATION_WINDOW=2*60*60*1000;
export const CHECKIN_WINDOW=30*60*1000;

export function cancellationAllowed(booking,showtime,now=Date.now()){
  return booking?.status==='confirmed'&&!booking.checked_in_at&&
    +new Date(showtime?.starts_at)-now>=CANCELLATION_WINDOW;
}
export function checkinAllowed(booking,showtime,now=Date.now()){
  return booking?.status==='confirmed'&&!booking.checked_in_at&&
    now>=+new Date(showtime?.starts_at)-CHECKIN_WINDOW&&now<=+new Date(showtime?.ends_at);
}
export function sameCinema(user,cinemaId){
  return user?.role==='admin'||(['manager','staff'].includes(user?.role)&&user.cinema_id===cinemaId);
}
export function seatCount(items){
  return (items||[]).filter(item=>item.kind==='seat').reduce((sum,item)=>sum+item.quantity,0);
}
export function occupancy(tickets,capacity){
  return capacity>0?Math.round(tickets/capacity*10000)/100:0;
}
