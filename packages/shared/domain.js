export const MAX_SEATS_PER_BOOKING = 8;

const defaultPricing = {
  seatSurcharges: {regular: 0, vip: 25000, couple: 80000},
  formatSurcharges: {'2D': 0, '3D': 30000, IMAX: 60000},
  timeSurcharges: [{fromHour: 18, toHour: 24, amount: 10000}],
};

export function containsHour({fromHour, toHour}, hour) {
  if (fromHour < toHour) return hour >= fromHour && hour < toHour;
  return hour >= fromHour || hour < toHour;
}

export function seatPrice(base, type, format, hour, pricing = defaultPricing) {
  const time = pricing.timeSurcharges.find(rule => containsHour(rule, hour));
  return base + (pricing.seatSurcharges[type] ?? 0)
    + (pricing.formatSurcharges[format] ?? 0) + (time?.amount ?? 0);
}

export function bookingReducer(state, action) {
  switch (action.type) {
    case 'SHOW':
      if (state.showtimeId === action.id) return state;
      return {showtimeId: action.id, seats: [], hold: null, combos: []};
    case 'SEAT':
      if (state.hold) return state;
      if (state.seats.includes(action.id)) {
        return {...state, seats: state.seats.filter(seat => seat !== action.id)};
      }
      return state.seats.length < MAX_SEATS_PER_BOOKING ? {...state, seats: [...state.seats, action.id]} : state;
    case 'HOLD':
      if (action.showtimeId && action.showtimeId !== state.showtimeId) return state;
      return {...state, hold: action.hold};
    case 'RELEASE_HOLD':
      if (state.hold?.id !== action.id) return state;
      return {...state, hold: null};
    case 'UNAVAILABLE_SEATS':
      if (state.hold) return state;
      return {...state, seats: state.seats.filter(seat => !action.ids.includes(seat))};
    case 'COMBOS':
      return {...state, combos: action.combos};
    case 'RESET':
      return {seats: [], combos: [], hold: null};
    default:
      return state;
  }
}
