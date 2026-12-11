import { useEffect, useState } from 'react';
import { THEMES, applyTheme, readTheme, saveTheme, type Theme } from './theme';

const LABEL: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' };

/** `persist={false}`: the choice lasts for this visit only and nothing is written to storage (snapshot pages). */
export function ThemeToggle({ persist = true }: { persist?: boolean }) {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    const query = matchMedia('(prefers-color-scheme: dark)');
    const follow = () => applyTheme('system');
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, [theme]);

  const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  return (
    <div className="topbar">
      <button onClick={() => { if (persist) saveTheme(next); setTheme(next); }} aria-label={`Theme: ${LABEL[theme]}. Switch to ${LABEL[next]}`}>
        <span aria-hidden>{theme === 'dark' ? '☾' : theme === 'light' ? '☀' : '◐'}</span> {LABEL[theme]}
      </button>
    </div>
  );
}
