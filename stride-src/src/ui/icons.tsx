export const Logo = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="11" fill="var(--ink)" />
    <path d="M6 15.5c2.5 0 3-7 6-7s3.5 7 6 7" fill="none" stroke="var(--bg)" stroke-width="2" stroke-linecap="round" />
  </svg>
);

export const Lock = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="7" width="11" height="7.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.4" /><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.4" /></svg>
);

export const ZipIcon = () => (
  <svg class="zipicon" viewBox="0 0 56 64" aria-hidden="true">
    <path d="M6 2h30l14 14v42a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2" />
    <path d="M36 2v10a4 4 0 0 0 4 4h10" fill="none" stroke="var(--ink)" stroke-width="2" />
    {[10, 18, 26, 34].map((y) => <rect x="22" y={y} width="6" height="4" rx="1" fill="var(--ink)" />)}
    <rect x="20" y="40" width="10" height="10" rx="2" fill="none" stroke="var(--ink)" stroke-width="2" />
  </svg>
);
