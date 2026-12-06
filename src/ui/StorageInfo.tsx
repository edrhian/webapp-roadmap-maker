import { useEffect, useState } from 'react';

export function StorageInfo({ onWipe }: { onWipe: () => void }) {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => { navigator.storage?.persisted?.().then(setPersisted); }, []);
  return (
    <details className="card">
      <summary>Storage and privacy</summary>
      <ul>
        <li>Data stays in this browser profile and is <strong>not encrypted</strong>. Never put passwords, tokens or private information in notes.</li>
        <li>Clearing site data deletes your roadmaps. Use <em>Export all</em> regularly. Exported files are plain text.</li>
        <li>Anyone using this browser profile, and extensions with access to this page, can read the data.</li>
        <li>Eviction protection: <strong>{persisted ? 'granted' : 'not granted'}</strong>{' '}
          {!persisted && <button onClick={() => navigator.storage?.persist?.().then(setPersisted)}>Request</button>}</li>
      </ul>
      <button className="danger" onClick={onWipe}>Erase all data</button>
    </details>
  );
}
