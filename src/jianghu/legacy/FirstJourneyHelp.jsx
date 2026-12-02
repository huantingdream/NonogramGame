import { useState } from 'react';
import { Modal } from '../../components/Modal.jsx';
import { Icon } from '../Art.jsx';
import { FIRST_LESSONS } from './first-journey.js';
import '../first-journey.css';

export function FirstJourneyHint({ lesson, onSkip }) {
  if (!lesson) return null;
  return <aside className="jh-first-hint" data-first-hint={lesson.id} aria-label="随行指引">
    <button type="button" className="jh-first-skip" data-first-skip aria-label="跳过新手指引" onClick={onSkip}>跳过指引</button>
    <strong><Icon name={lesson.icon} size={19}/>{lesson.title}</strong>
    <span className="jh-first-prompt" id="jh-first-advice">{lesson.body}</span>
  </aside>;
}

function ManualPages({ lesson, onClose, onResume }) {
  const [index, setIndex] = useState(() => Math.max(0, FIRST_LESSONS.findIndex(row => row.id === lesson?.id)));
  const entry = FIRST_LESSONS[index];
  const page = lesson?.id === entry.id ? lesson : entry;
  const atInn = ['enroll', 'dispatch', 'report'].includes(entry.id);
  return <>
    <header className="jh-manual-head"><Icon name="book" size={25}/><h2 id="jh-manual-title">新手手册</h2>
      <button type="button" className="jh-manual-close" aria-label="关闭新手手册" onClick={onClose}>×</button>
    </header>
    <article className="jh-manual-leaf" data-first-page={entry.id} aria-live="polite" aria-atomic="true">
      <div className="jh-manual-scene">
        <img src={'/assets/jianghu/' + (atInn ? 'inn' : 'ferry') + '.webp'} width="1440" height="480" alt=""/>
        <div><span>第 {index + 1} 节 / 共 {FIRST_LESSONS.length} 节</span><h3>{page.title}</h3></div>
      </div>
      <p className="jh-manual-prompt"><Icon name={page.icon} size={24}/><span>{page.body}</span></p>
      {entry.detail && <p className="jh-manual-detail">{entry.detail}</p>}
    </article>
    <nav className="jh-manual-turn" aria-label="翻阅新手手册">
      <button type="button" data-first-prev disabled={!index} onClick={() => setIndex(index - 1)}>上一节</button>
      <label className="jh-manual-index">目录<span aria-hidden="true">⌄</span>
        <select aria-label="手册目录" value={index} onChange={event => setIndex(Number(event.target.value))}>
          {FIRST_LESSONS.map((row, i) => <option value={i} key={row.id}>{i + 1} · {row.title}</option>)}
        </select>
      </label>
      <button type="button" data-first-next disabled={index === FIRST_LESSONS.length - 1} onClick={() => setIndex(index + 1)}>下一节</button>
    </nav>
    <footer className="jh-manual-actions">
      {lesson && onResume && <button type="button" className="jh-manual-resume" data-first-resume
        onClick={() => { onResume(); onClose(); }}>开启随行指引</button>}
      <button type="button" className="jh-primary" data-first-back onClick={onClose}>回到游戏<span aria-hidden="true">→</span></button>
    </footer>
  </>;
}

export function FirstJourneyManual({ open, onClose, lesson, onResume }) {
  return <Modal open={open} onClose={onClose} className="jh-first-manual" data-first-manual aria-labelledby="jh-manual-title">
    {open && <ManualPages lesson={lesson} onClose={onClose} onResume={onResume}/>}
  </Modal>;
}
