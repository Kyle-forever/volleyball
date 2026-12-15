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
  volleyball: '#f2c14e',
  football: '#6fcf97',
  basketball: '#f2994a',
  tableTennis: '#eb5757',
  tennis: '#d4e157',
  badminton: '#56c2e6',
};

export const SPORT_TAGLINES: Record<SportId, string> = {
  volleyball: '找人开一局',
  football: '约一场球',
  basketball: '凑个半场',
  tableTennis: '找球友',
  tennis: '约片场地',
  badminton: '组个局',
};
