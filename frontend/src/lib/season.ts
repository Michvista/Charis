const SEASON_BY_MONTH = [
  'Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer',
  'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter',
];

/** Seasons are flipped south of the equator. Without a latitude, assumes north. */
export function seasonNow(latitude = 0): string {
  return SEASON_BY_MONTH[(new Date().getMonth() + (latitude < 0 ? 6 : 0)) % 12];
}
