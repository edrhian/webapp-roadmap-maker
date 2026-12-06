export type Theme = 'system' | 'light' | 'dark';

const KEY = 'theme';
export const THEMES: Theme[] = ['system', 'light', 'dark'];

/** The only thing stored outside the roadmap database. Failures (blocked storage) fall back to the system theme. */
export function readTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function saveTheme(t: Theme) {
  try {
    if (t === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch { /* the choice just won't persist */ }
}

export const prefersDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t === 'dark' || (t === 'system' && prefersDark()) ? 'dark' : 'light';
}
