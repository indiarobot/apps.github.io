import { useRef, useState } from 'preact/hooks';
import { BigLogo, Lock, ZipIcon } from './icons';

export function ImportScreen({ onFile, error }: { onFile: (f: File) => void; error?: string }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  return (
    <main class="enter">
      <BigLogo />
      <h1>Your walks and runs, read properly.</h1>
      <p class="lead">Drop in your Strava export to see your whole history, and next week, what it means.</p>

      <div
        class={`drop${over ? ' over' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer?.files[0]; if (f) onFile(f); }}
      >
        <div>
          <ZipIcon />
          <div><strong>Drop your export_….zip here</strong></div>
          <span>or click to choose it. Don't unzip it first.</span>
        </div>
        <input ref={input} type="file" accept=".zip,application/zip" hidden
          onChange={(e) => { const f = (e.currentTarget as HTMLInputElement).files?.[0]; if (f) onFile(f); }} />
      </div>
      <p class="private"><Lock />Read on this device only. Nothing is uploaded, and the app opens just your activity list and activity files, never your messages, followers or photos.</p>

      {error && <div class="error" role="alert"><b>That file couldn't be imported</b>{error}</div>}

      <ol class="steps">
        <h2>No export yet? It takes four steps on strava.com</h2>
        <li><div><p>Sign in at strava.com on a computer and open Settings from your photo at the top right.</p><small>The Strava phone app can't export.</small></div></li>
        <li><div><p>Choose My account, then Get started under "Download your account".</p></div></li>
        <li><div><p>Click Request download.</p><small>Strava emails a link, usually within a few hours.</small></div></li>
        <li><div><p>Download the zip from that email and drop it above.</p></div></li>
      </ol>
    </main>
  );
}
