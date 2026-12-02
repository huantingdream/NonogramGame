import { useEffect, useRef, useState } from 'react';
import { AccountButton } from '../components/Account.jsx';
import { Icon } from './Art.jsx';

export function useBell() {
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem('gejian:jianghu:bell') === 'on'; } catch { return false; }
  });
  const audio = useRef(null);
  useEffect(() => () => { audio.current?.close().catch(() => {}); }, []);
  function ring() {
    if (document.visibilityState !== 'visible') return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      const ctx = audio.current || (audio.current = new Audio());
      void ctx.resume().catch(() => {});
      const osc = ctx.createOscillator(), gain = ctx.createGain(), start = ctx.currentTime;
      osc.type = 'sine'; osc.frequency.setValueAtTime(740, start); gain.gain.setValueAtTime(.035, start);
      gain.gain.exponentialRampToValueAtTime(.0001, start + .22);
      osc.connect(gain).connect(ctx.destination); osc.start(start); osc.stop(start + .24);
    } catch { /* The whole journey also works in silence. */ }
  }
  function toggle() {
    const next = !on;
    setOn(next);
    try { localStorage.setItem('gejian:jianghu:bell', next ? 'on' : 'off'); } catch {}
    if (next) ring();
  }
  return { on, toggle, ring };
}

export function Header({ bell, saveLabel, largeType, onToggleType, openManual, canRead }) {
  return <header className="site-bar jh-header"><div className="topbar">
    <a href="/" className="brand" aria-label="格间游戏大厅"><img src="/assets/icons/logo.svg" width="40" height="40" alt=""/>
      <span><strong>格间</strong><small>游戏大厅</small></span></a>
    <div className="topbar-actions">{saveLabel && <span className="jh-save-lane"><span><span className="jh-save-prefix">{saveLabel[0]}</span>{saveLabel[1]}</span></span>}
      <button type="button" className="topbar-button jh-manual-trigger" data-first-manual-open aria-label="玩法手册"
        aria-haspopup="dialog" disabled={!canRead} onClick={openManual}><Icon name="book" size={18}/>玩法</button>
      <button type="button" className="topbar-button jh-type-button" aria-label="大字模式" aria-pressed={largeType}
        title={largeType ? '恢复标准字号' : '放大江湖文字'} onClick={onToggleType}>大字</button>
      <button className="topbar-button icon-only" onClick={bell.toggle} aria-label={bell.on ? '关闭江湖音效' : '开启江湖音效'} aria-pressed={bell.on} title={bell.on ? '关闭江湖音效' : '开启江湖音效'}><span className={'icon ' + (bell.on ? 'icon-sound' : 'icon-sound-off')} aria-hidden="true"/></button>
      <button className="topbar-button icon-only" id="themeButton" aria-label="切换主题"><span className="icon icon-moon" aria-hidden="true"/></button>
      <AccountButton/></div>
  </div></header>;
}
