import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { listRoadmaps } from '../data/db';
import { Dashboard } from './Dashboard';
import { RoadmapView } from './RoadmapView';
import { ThemeToggle } from './ThemeToggle';

export function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const data = useLiveQuery(() => listRoadmaps().then((d) => ({ ...d, error: '' }), (e) => ({ valid: [], damaged: [], error: String(e) })));

  if (!data) return <main>Loading…</main>;
  if (data.error) return <main role="alert">Browser storage is unavailable: {data.error}</main>;
  const open = data.valid.find((r) => `#/r/${encodeURIComponent(r.id)}` === hash);
  return <main><ThemeToggle />{open ? <RoadmapView key={open.id} roadmap={open} /> : <Dashboard {...data} />}</main>;
}
