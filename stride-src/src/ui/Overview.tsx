import { useMemo, useRef, useState, useLayoutEffect } from 'preact/hooks';
import type { Activity, ImportSummary } from '../types';
import type { FileProgress } from '../app';
import { ON_FOOT } from '../types';
import { duration, km, localDate, localTime, pace } from '../format';

const PAGE = 60;
const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const shortMonth = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });
const typeClass = (t: string) => (t === 'Run' || t === 'Trail Run' || t === 'Virtual Run' ? 'Run' : t === 'Walk' ? 'Walk' : t === 'Hike' ? 'Hike' : 'other');
const n0 = new Intl.NumberFormat();

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState({ left: 4, width: 0 });
  useLayoutEffect(() => {
    const b = ref.current?.querySelector<HTMLElement>(`button[data-v="${value}"]`);
    if (b) setThumb({ left: b.offsetLeft, width: b.offsetWidth });
  }, [value]);
  return (
    <div class="seg" ref={ref} role="group" aria-label="Show">
      <span class="thumb" style={{ left: `${thumb.left}px`, width: `${thumb.width}px` }} />
      {options.map(([v, label]) => (
        <button data-v={v} aria-pressed={v === value} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

export function Overview({ activities, summary, animate, files, onDelete, onImport }: {
  activities: Activity[]; summary: ImportSummary | null; animate: boolean; files: FileProgress | null; onDelete: () => void; onImport: (f: File) => void;
}) {
  const [filter, setFilter] = useState<'foot' | 'all'>('foot');
  const [shown, setShown] = useState(PAGE);
  const [confirming, setConfirming] = useState(false);

  const stats = useMemo(() => {
    const sum = (t: string) => activities.filter((a) => typeClass(a.type) === t).reduce((s, a) => s + (a.distanceM ?? 0), 0);
    const first = activities[activities.length - 1];
    return { run: sum('Run'), walk: sum('Walk'), hike: sum('Hike'), first: first ? new Date(first.startUtc) : null };
  }, [activities]);

  const years = useMemo(() => {
    const by = new Map<number, Activity[]>();
    for (const a of activities) {
      const y = new Date(a.startUtc).getFullYear();
      by.set(y, [...(by.get(y) ?? []), a]);
    }
    return [...by.entries()].sort((a, b) => b[0] - a[0]);
  }, [activities]);

  const list = useMemo(() => (filter === 'foot' ? activities.filter((a) => ON_FOOT.has(a.type)) : activities), [activities, filter]);
  const months = useMemo(() => {
    const groups: { key: string; label: string; items: Activity[]; meters: number }[] = [];
    for (const a of list.slice(0, shown)) {
      const d = new Date(a.startUtc);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      let g = groups[groups.length - 1];
      if (!g || g.key !== key) { g = { key, label: monthFmt.format(d), items: [], meters: 0 }; groups.push(g); }
      g.items.push(a); g.meters += a.distanceM ?? 0;
    }
    return groups;
  }, [list, shown]);

  const onFootCount = activities.filter((a) => ON_FOOT.has(a.type)).length;

  return (
    <main class="enter">
      <section class="hero">
        <div class="display count">{n0.format(activities.length)}</div>
        <div class="sub">activities since {stats.first ? shortMonth.format(stats.first) : '—'}, {n0.format(onFootCount)} of them on foot</div>
      </section>

      {files && files.total > 0 && (
        <div class="reading" aria-live="polite">
          <span>Reading heart rate and pace from activity files, {n0.format(files.read)} of {n0.format(files.total)}</span>
          <div class="bar"><i style={{ width: `${(files.read / files.total) * 100}%` }} /></div>
        </div>
      )}

      <div class="figs">
        <div class="fig walk"><b class="display">{n0.format(Math.round(stats.walk / 1000))}</b><span>km walked</span></div>
        <div class="fig run"><b class="display">{n0.format(Math.round(stats.run / 1000))}</b><span>km run</span></div>
        <div class="fig hike"><b class="display">{n0.format(Math.round(stats.hike / 1000))}</b><span>km hiked</span></div>
      </div>

      <div class={`ribbon${animate ? ' draw' : ''}`} aria-label="Activities across each year">
        {years.map(([y, items], i) => (
          <div class="yr">
            <span>{y}</span>
            <div class="track" style={{ animationDelay: `${i * 90}ms` }}>
              {items.map((a) => {
                const d = new Date(a.startUtc);
                const start = new Date(y, 0, 1).getTime();
                const pos = ((d.getTime() - start) / (new Date(y + 1, 0, 1).getTime() - start)) * 100;
                return <i class={typeClass(a.type)} style={{ left: `${pos}%` }} />;
              })}
            </div>
            <span>{items.length}</span>
          </div>
        ))}
      </div>

      <div class="listhead">
        <h2>Activities</h2>
        <Segmented value={filter} onChange={(v) => { setFilter(v); setShown(PAGE); }}
          options={[['foot', `Walks and runs`], ['all', 'Everything']]} />
      </div>

      {months.map((m) => (
        <section class="month">
          <h3>{m.label}<span>{km(m.meters)} km</span></h3>
          {m.items.map((a) => (
            <a class="row" href={`#activity-${encodeURIComponent(a.id)}`}>
              <span class={`stripe ${typeClass(a.type)}`} />
              <div>
                <div class="name">{a.name || a.type}</div>
                <div class="meta">{localDate(a.startUtc)}, {localTime(a.startUtc)}, {a.type}{a.avgHr ? `, ${Math.round(a.avgHr)} bpm` : ''}</div>
              </div>
              <div class="dist">
                {a.distanceM && a.distanceM > 50
                  ? <><b class="display">{km(a.distanceM)}</b><small>km</small></>
                  : <b class="display">{duration(a.movingS)}</b>}
                <div>{a.distanceM && a.distanceM > 50 ? `${duration(a.movingS)}${ON_FOOT.has(a.type) && pace(a.distanceM, a.movingS) ? `, ${pace(a.distanceM, a.movingS)} /km` : ''}` : ''}</div>
              </div>
            </a>
          ))}
        </section>
      ))}
      {shown < list.length && <button class="more" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</button>}

      <footer class="datafoot">
        <span>
          {summary ? `Imported ${summary.zipName} on ${localDate(summary.importedAt)}. ${summary.filesRead ? `${n0.format(summary.filesRead)} activity files read` : `${n0.format(Object.values(summary.filesByType).reduce((s, n) => s + n, 0))} activity files found`}${summary.filesFailed ? `, ${n0.format(summary.filesFailed)} couldn't be read` : ''}. ` : ''}
          Stored only in this browser.
        </span>
        <label class="ghost importbtn">
          Import a newer export
          <input type="file" accept=".zip,application/zip" hidden onChange={(e) => {
            const f = (e.currentTarget as HTMLInputElement).files?.[0]; if (f) onImport(f);
          }} />
        </label>
        {confirming
          ? <span class="confirm">Delete all imported data from this device? <button class="danger" onClick={onDelete}>Delete everything</button><button class="ghost" onClick={() => setConfirming(false)}>Keep it</button></span>
          : <button class="danger" onClick={() => setConfirming(true)}>Delete everything</button>}
      </footer>
    </main>
  );
}
