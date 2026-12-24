const SEASON_BY_MONTH = [
  'Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer',
  'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter',
];

const TROPICS = 23.5;

/**
 * The season at a latitude, or undefined in the tropics, where "winter" means nothing.
 * Without a latitude, assumes the northern half of the world.
 */
export function seasonNow(latitude?: number): string | undefined {
  if (latitude !== undefined && Math.abs(latitude) < TROPICS) return undefined;
  return SEASON_BY_MONTH[(new Date().getMonth() + ((latitude ?? 0) < 0 ? 6 : 0)) % 12];
}
