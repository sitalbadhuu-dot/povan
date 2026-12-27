// The site-wide colour theme, stored in its own settings record so saving other settings can never overwrite it.
import { db } from '../db';
import { DEFAULT_THEME, isThemeId, type ThemeId } from '../../../shared/theme';

const THEME_DOC = 'theme';

export async function getTheme(): Promise<ThemeId> {
  const doc = await db().get<{ id: string; theme?: string }>('themeSettings', THEME_DOC);
  return isThemeId(doc?.theme) ? doc.theme : DEFAULT_THEME;
}
export const saveTheme = (theme: ThemeId, by: string, at: string) => db().set('themeSettings', { id: THEME_DOC, theme, updatedAt: at, updatedBy: by });

/** Writes the theme into the page itself, so visitors never see another theme's colours first. */
export const withTheme = (html: string, theme: ThemeId) => html.replace(/data-theme="[a-z]*"/, `data-theme="${theme}"`);
