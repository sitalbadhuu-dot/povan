// The site's colour themes. A super admin picks one and every visitor sees it. The colours live in web/src/themes.css.
export const THEME_IDS = ['navy', 'simrik', 'rara', 'pine', 'day'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = 'navy';
/** `main` and `accent` are only for the small swatches in the theme picker. */
export const THEMES: Record<ThemeId, { label: string; hint: string; main: string; accent: string }> = {
  navy: { label: 'Navy', hint: 'Deep navy with red buttons.', main: '#173b65', accent: '#cf3838' },
  simrik: { label: 'Simrik', hint: 'Crimson with marigold buttons.', main: '#7d1a2b', accent: '#f2ab27' },
  rara: { label: 'Rara', hint: 'Deep lake teal with warm coral buttons.', main: '#0c4b57', accent: '#cf432a' },
  pine: { label: 'Pine', hint: 'Forest green with marigold buttons.', main: '#174634', accent: '#f2b632' },
  day: { label: 'Daylight', hint: 'White header, daytime banner, brick red buttons.', main: '#ffffff', accent: '#c53a28' },
};
export const isThemeId = (v: unknown): v is ThemeId => THEME_IDS.includes(v as ThemeId);
