import { useState } from 'react';
import { CQB_ART, cqbArtUrl } from './catalog.js';

const icons = {
  walk: <><path d="M9 5 13 8l-1 6 3 2 1 4m-4-6-3 3-3 1m4-10-3 3m6-3 3 3 3 1"/><circle cx="12" cy="4" r="1.5"/></>,
  stand: <><circle cx="12" cy="4.5" r="2"/><path d="M12 7v8m-4-5 4-3 4 3m-4 5-3 5m3-5 3 5"/></>,
  crouch: <><circle cx="15" cy="5.5" r="2"/><path d="m13.5 8-4 5 6 1 1 4h3m-10-5-3 4h-3m10-8 4 2 2-.5"/></>,
  prone: <><circle cx="18.5" cy="9.5" r="2"/><path d="m16 11-5 2H7l-4 2m8-2 5 1h5M7 13l-3-2"/></>,
  primary: <path d="M3 10h15l3-2v5h-8l-2 5H8l1-5H3zM7 10V8h7v2"/>,
  sidearm: <path d="M5 8h14v4h-7l-2 5H7l1-5H5z"/>,
  throwable: <><path d="M10 7h5l3 4v6l-4 4H9l-3-4v-6zm1 0V4h5m-8 8h8m-8 4h8"/><path d="m16 4 2 2"/></>,
  melee: <path d="m4 18 3 3 6-6m-3-3 5 5m-3-3 6-9 3-2-1 5-6 8"/>,
  attack: <><circle cx="12" cy="12" r="6"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/><circle cx="12" cy="12" r="1"/></>,
  aim: <><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></>,
  quick: <path d="m13 2-8 12h6l-1 8 9-12h-6z"/>,
  equipment: <><rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V4h6v3M4 12h16m-9 0v3h2v-3"/></>,
  health: <path d="M12 20s-8-5.1-8-11a4.3 4.3 0 0 1 8-2 4.3 4.3 0 0 1 8 2c0 5.9-8 11-8 11z"/>,
  armor: <path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6zm0 5v8m-4-4h8"/>,
  cover: <path d="M3 19h18M5 19V8h14v11M9 8v11m6-11v11M5 13h14"/>,
  reload: <><path d="M19 9a7 7 0 1 0 0 6m0-11v5h-5"/><path d="M11 9v6m3-6v6"/></>,
  special: <><path d="M3 18h18m-17-4c5-7 11-7 16 0m-4-1 4 1v-4"/><path d="M8 18v-3h4v3"/></>,
  jump: <path d="M3 18h4m10 0h4M5 15c3-11 11-11 14 0m-4-2 4 2 2-4"/>,
  vault: <path d="M3 18h18M9 18v-6h6v6M4 12c3-9 11-9 15 0m-4-1 4 1 1-4"/>,
  slide: <path d="M4 18h16M3 14h7l3-4 4 4h4M3 10h4m-2-4h4"/>,
  wait: <><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  back: <path d="m14 6-6 6 6 6"/>,
  close: <path d="m6 6 12 12m0-12L6 18"/>,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13m-8 3v7m4-7v7"/>,
  edit: <path d="m4 16 11-11 4 4L8 20H4zm9-9 4 4"/>,
  pause: <path d="M9 5v14m6-14v14"/>,
  play: <path d="m8 5 11 7-11 7z"/>,
  skip: <path d="m5 5 11 7-11 7zm14 1v12"/>,
  sound: <><path d="M6 9H3v6h3l4 3V6zm7 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/></>,
  help: <><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-.8.4-1 1-1 2m0 3h.01"/></>,
  'camera-left': <><path d="M6.5 9.5a6.5 6.5 0 1 1-.5 7" /><path d="M6.5 4.7v5h5" /></>,
  'camera-right': <><path d="M17.5 9.5a6.5 6.5 0 1 0 .5 7" /><path d="M17.5 4.7v5h-5" /></>,
  'camera-minus': <path d="M6 12h12" />,
  'camera-plus': <path d="M6 12h12m-6-6v12" />,
  'camera-pan': <path d="M12 3v18m-3-15 3-3 3 3m-6 12 3 3 3-3M3 12h18m-15-3-3 3 3 3m12-6 3 3-3 3" />,
  'camera-reset': <><path d="M12 3.5v4m0 9v4m-8.5-8.5h4m9 0h4" /><circle cx="12" cy="12" r="6" /></>,
  'camera-action': <><circle cx="12" cy="12" r="7" /><path d="M12 5v7l6 3m-6-3-6 3" /></>,
};

function ReplacementGlyph({ src, fallback }) {
  const [status, setStatus] = useState('loading');
  return <>
    {status !== 'loaded' && fallback}
    {status !== 'failed' && <image href={src} width="24" height="24" visibility={status === 'loaded' ? undefined : 'hidden'}
      onLoad={() => setStatus('loaded')} onError={() => setStatus('failed')}/>}
  </>;
}

export default function CqbIcon({ name, className }) {
  const fallback = Object.hasOwn(icons, name) ? icons[name] : icons.edit;
  const src = Object.hasOwn(CQB_ART.icons, name) ? cqbArtUrl(CQB_ART.icons[name]) : null;
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {src ? <ReplacementGlyph key={src} src={src} fallback={fallback}/> : fallback}
  </svg>;
}
