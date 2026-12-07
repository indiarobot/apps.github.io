const DARK = '(prefers-color-scheme: dark)';
/** Manu's StridePulse logo. The dark versions lift the navy so it reads on a dark background. */
export const Logo = () => (
  <span class="lockup">
    <picture><source srcset="./brand/mark-dark.png" media={DARK} /><img class="mark" src="./brand/mark.png" alt="" width={77} height={31} /></picture>
    <picture><source srcset="./brand/word-dark.png" media={DARK} /><img class="word" src="./brand/word.png" alt="StridePulse" width={122} height={18} /></picture>
  </span>
);
export const BigLogo = () => (
  <picture><source srcset="./brand/logo-dark.png" media={DARK} /><img class="biglogo" src="./brand/logo.png" alt="StridePulse" width={260} height={120} /></picture>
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
