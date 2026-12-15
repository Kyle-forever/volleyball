import type { SportId } from './sports';

/** 六项运动的固定主视觉顺序：开场六色环和运动母页面共用，避免两处颜色或顺序走样。 */
export const SPORT_ORDER: readonly SportId[] = [
  'volleyball',
  'football',
  'basketball',
  'tableTennis',
  'tennis',
  'badminton',
];

export const SPORT_COLORS: Record<SportId, string> = {
  volleyball: '#e5b63d',
  football: '#5aad78',
  basketball: '#e58b3c',
  tableTennis: '#e05d5d',
  tennis: '#b8d13f',
  badminton: '#8c6fc7',
};
