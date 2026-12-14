// Shared fare logic (single source of truth for the ride-creation page).

export const VEHICLE_RATES = {
  // base fare + per-km rate, per seat (student-friendly pricing)
  motorcycle: { base: 30, perKm: 0 },
  car:        { base: 15, perKm: 3 },
  suv:        { base: 20, perKm: 4 },
  xuv:        { base: 25, perKm: 5 },
};

export const MIN_FARE = 30;

const toRad = (deg) => (deg * Math.PI) / 180;

// Great-circle distance in kilometres (Haversine).
export function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Suggested price per seat in rupees. Returns 0 until all coordinates are known.
export function calculateCostPerSeat(pickupLat, pickupLng, dropLat, dropLng, vehicleType = 'car') {
  const nums = [pickupLat, pickupLng, dropLat, dropLng].map(Number);
  if (nums.some((n) => !Number.isFinite(n) || n === 0)) return 0;
  const [pLat, pLng, dLat, dLng] = nums;
  const rate = VEHICLE_RATES[vehicleType] || VEHICLE_RATES.car;
  const cost = Math.round(rate.base + distanceKm(pLat, pLng, dLat, dLng) * rate.perKm);
  return Math.max(cost, MIN_FARE);
}
