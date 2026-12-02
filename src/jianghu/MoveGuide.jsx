import { useEffect } from 'react';
import { Modal } from '../components/Modal.jsx';
import { Icon } from './Art.jsx';
import './move-guide.css';

export const moveKeys = { strike: '1', guard: '2', skill: '3' };

export function useMoveKeys(sceneRef, enabled) {
  useEffect(() => {
    if (!enabled) return;
    function onKey(event) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.altKey ||
          event.metaKey || event.shiftKey || document.hidden || document.querySelector('dialog[open]')) return;
      const target = event.target;
      const scene = sceneRef.current;
      if (!scene || !(target instanceof HTMLElement) || (target !== document.body && !scene.contains(target)) ||
          target.isContentEditable || target.closest('input, select, textarea')) return;
      const move = Object.keys(moveKeys).find(id => moveKeys[id] === event.key);
      const button = move && scene.querySelector('[data-choice="' + move + '"]:enabled');
      if (button) {
        event.preventDefault();
        button.click();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sceneRef, enabled]);
}

export function harmSummary({ harm, taken }) {
  return '伤敌 ' + harm + ' · ' + (taken ? '受伤 ' + taken : '自身无伤');
}

export function MoveGuide({ open, close, combat, choices }) {
  return <Modal open={open} onClose={close} className="jh-move-guide" data-move-guide aria-labelledby="jh-guide-title">
    <header className="jh-guide-header"><Icon name="book" size={36}/>
      <div><h2 id="jh-guide-title">本回合拆招</h2><p>第 {combat.round} 回合 · 对手<span className="jh-guide-intent">「{combat.intent}」</span></p></div>
      <button type="button" className="jh-guide-close" onClick={close} aria-label="关闭拆招">×</button></header>
    <ul className="jh-guide-list">{choices.filter(choice => moveKeys[choice.id]).map(({ id, label, hint, forecast }) =>
      <li key={id} data-guide-move={id}><div className="jh-guide-name"><strong>{label}</strong><kbd>{moveKeys[id]}</kbd></div>
        {forecast ? <><p>{harmSummary(forecast)}<span>出招后劲力 {forecast.focus}/{combat.maxFocus}</span></p>
          {(forecast.objective || forecast.finish || forecast.talents.length > 0) && <div className="jh-guide-effects">
            {forecast.objective && <b data-tone={forecast.objective}>{combat.objective.label} · {forecast.objective === 'saved' ? '可保全' : '会失守'}</b>}
            {forecast.finish && <b data-tone={forecast.finish}>{forecast.finish === 'victory' ? '此招取胜' : '此招落败'}</b>}
            {forecast.talents.map(name => <b key={name}>{name}</b>)}</div>}
          <small>{hint}</small></> : <small>{hint}</small>}
      </li>)}</ul>
    <p className="jh-guide-keys">手动交手时，可按 <kbd>1</kbd>、<kbd>2</kbd>、<kbd>3</kbd> 出招。</p>
  </Modal>;
}
