import { useLayoutEffect, useRef, useState } from 'react';
import { FATE_POOLS, STAT_NAMES, roadView } from '../../shared/jianghu/road.js';
import { Icon } from './Art.jsx';
import { statIcons } from './RoadPanels.jsx';
import { useScreen } from './useScreen.js';
import './fate-wheel.css';

const wheels = [
  { key: 'origin', name: '出身', icon: 'inn' },
  { key: 'identity', name: '身份', icon: 'road' },
  { key: 'gift', name: '天赋', icon: 'jade' },
];
const sectorColors = ['#d7c59a', '#c0cbae', '#decda7', '#b9c9b8'];

function angleFor(pool, row) {
  const index = pool.findIndex(entry => entry.id === row?.id);
  return index === -1 ? 180 / pool.length : -360 * index / pool.length;
}

function Dial({ kind, selected }) {
  const pool = FATE_POOLS[kind.key];
  const slice = 360 / pool.length;
  const stops = pool.map((_, i) => {
    const edge = slice * (i + 1);
    return `${sectorColors[i % sectorColors.length]} ${slice * i}deg ${edge - 1}deg, #aa986e ${edge - 1}deg ${edge}deg`;
  });
  return <div className="jh-fate-dial" data-fate-dial={kind.key} aria-label={kind.name + '转盘'}>
    <div className="jh-fate-ring" aria-hidden="true">
      <div className="jh-fate-rotor" data-fate-rotor={kind.key} style={{
        '--landing': angleFor(pool, selected) + 'deg',
        backgroundImage: 'conic-gradient(from ' + (-slice / 2) + 'deg, ' + stops.join(', ') + ')',
      }}>
        {pool.map((row, index) => <div className="jh-fate-sector" key={row.id} style={{ '--sector': slice * index + 'deg' }}>
          <span className="jh-fate-glyph" data-fate-glyph={slice * index}><Icon name={row.icon} size="var(--fate-glyph-size)"/>
            <span className="jh-fate-sector-name">{row.name}</span></span>
        </div>)}
      </div>
      <span className="jh-fate-axle"/><span className="jh-fate-needle"/>
    </div>
    <strong>{kind.name}</strong>
  </div>;
}

function BirthStats({ view }) {
  return <div className="jh-fate-attributes">
    <div className="jh-fate-attr-head"><h4>起步属性</h4><span>含两点随机根骨与装备加成</span></div>
    <dl>{Object.entries(STAT_NAMES).map(([key, name]) =>
      <div key={key} title={'天生 ' + view.innateStats[key] + '，装备 +' + view.gearStats[key]}>
        <dt><Icon name={statIcons[key]} size={17}/>{name}</dt>
        <dd data-fate-stat={key}>{view.stats[key]}</dd>
      </div>)}</dl>
  </div>;
}

export function FateWheel({ save, busy, act }) {
  const view = roadView(save);
  const legacy = save?.version === 4 ? save.legacy : save;
  const reduced = useScreen('(prefers-reduced-motion: reduce)');
  const board = useRef(null);
  const locked = useRef(false);
  const previous = useRef(null);
  const [drawing, setDrawing] = useState(false);
  const [spin, setSpin] = useState(null);
  const reading = drawing ? previous.current : view;
  const ready = Boolean(reading?.fate);

  function release() {
    locked.current = false;
    setDrawing(false);
    setSpin(null);
  }

  // Only the client that pressed the button plays the turn. The final position
  // always comes from the acknowledged save, including after a refresh.
  useLayoutEffect(() => {
    if (!spin) return;
    const animations = [];
    if (!reduced && board.current?.animate && view?.fate) {
      const turn = (el, from, to, options) => animations.push(el.animate(
        [{ transform: 'rotate(' + from + 'deg)' }, { transform: 'rotate(' + to + 'deg)' }], options));
      wheels.forEach(({ key }, index) => {
        const rotor = board.current.querySelector('[data-fate-rotor="' + key + '"]');
        const start = spin[key];
        const target = angleFor(FATE_POOLS[key], view.fate[key]);
        const end = start + 720 + ((target - start + 360) % 360);
        const timing = { duration: 690 + index * 175, easing: 'cubic-bezier(.14,.72,.18,1)' };
        turn(rotor, start, end, timing);
        rotor.querySelectorAll('[data-fate-glyph]').forEach(glyph => {
          const offset = Number(glyph.dataset.fateGlyph);
          turn(glyph, -start - offset, -end - offset, timing);
        });
      });
    }
    let active = true;
    Promise.allSettled(animations.map(animation => animation.finished)).then(() => { if (active) release(); });
    return () => { active = false; animations.forEach(animation => animation.cancel()); };
  }, [spin, reduced, view?.seed]);

  async function draw() {
    if (locked.current || busy) return;
    locked.current = true;
    previous.current = view;
    setDrawing(true);
    let landed = false;
    try {
      landed = await act({ type: 'drawFate', step: view?.step ?? 0 });
      if (landed) setSpin(Object.fromEntries(wheels.map(({ key }) => [key, angleFor(FATE_POOLS[key], view?.fate?.[key])])));
    } finally {
      if (!landed) release();
    }
  }

  return <section className="jh-fate" data-fate-wheel aria-labelledby="jh-fate-title">
    <div className="jh-fate-board" ref={board}>
      <div className="jh-fate-intro"><h2 id="jh-fate-title">江湖命盘</h2>
        <p>{reading?.prologue || '春汛将至，船娘阿禾要把一船稻种送到上游石桥镇。你会以怎样的身世与她同行？'}</p></div>
      <div className="jh-fate-dials">{wheels.map(kind => <Dial key={kind.key} kind={kind} selected={view?.fate?.[kind.key]}/>)}</div>
    </div>
    <div className="jh-fate-paper">
      <div className="jh-fate-read-head"><Icon name="book" size={27}/><h3>{ready ? '你的身世' : '三签定身世'}</h3></div>
      {!ready && <p className="jh-fate-explain">三盘各抽一签。家乡与行当会带来不同的际遇，天赋会改变行动的胜算。</p>}
      <dl className="jh-fate-signs">{wheels.map(({ key, name, icon }) => {
        const row = reading?.fate?.[key];
        return <div key={key} data-fate-result={key} data-fate-id={row?.id}>
          <dt><Icon name={row?.icon || icon} size={24}/>{name}{row && <><strong>{row.name}</strong><small className="jh-fate-boost">
            {Object.entries(row.stats).map(([key, value]) => STAT_NAMES[key] + ' +' + value).join(' · ')}</small></>}</dt>
          <dd>{row ? row.description : FATE_POOLS[key].map(entry => entry.name).join('、')}</dd>
        </div>;
      })}</dl>
      {ready && <BirthStats view={reading}/>}
      {legacy && <p className="jh-fate-legacy">旧旅另存。沿用身上衣甲、信物，新身份自带兵器。</p>}
      <div className="jh-fate-foot">
        <button type="button" className={ready ? 'jh-fate-redraw' : 'jh-primary'} data-fate-draw
          disabled={busy || drawing} onClick={draw}>{drawing ? '命盘转动中…' : ready ? '重新转动' : '转动命盘'}{!ready && <span aria-hidden="true">↻</span>}</button>
        {ready && <button type="button" className="jh-primary" data-fate-accept disabled={busy || drawing}
          onClick={() => act({ type: 'acceptFate', step: reading.step })}>就此启程<span aria-hidden="true">→</span></button>}
      </div>
      {!ready && <small className="jh-fate-redraw-note">启程前可以重新转动。</small>}
      <span role="status" className="jh-fate-status">{drawing ? '三盘正在转动' : ready ? wheels.map(({key, name}) => name + '，' + reading.fate[key].name).join('。') : ''}</span>
    </div>
  </section>;
}
