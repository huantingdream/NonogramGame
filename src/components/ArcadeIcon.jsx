const outlines = {
  library: <><rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/></>,
  book: <><path d="M12 5.5c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1v-14c-3-1-6-1-9 1Zm0 0v14"/></>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  settings: <><path d="M3 7h5m6 0h7M3 17h10m6 0h2"/><circle cx="11" cy="7" r="3"/><circle cx="16" cy="17" r="3"/></>,
  time: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></>,
  player: <><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></>,
};

export function ArcadeIcon({ name }) {
  return <svg className="arcade-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{outlines[name]}</svg>;
}
