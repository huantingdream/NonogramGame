import { useState } from 'react';
import { skillBudget } from '../../../shared/jianghu/index.js';
import { TALENTS } from '../../../shared/jianghu/talents.js';
import { Icon, Portrait } from '../Art.jsx';

export const regionIcon = id => ({
  'theatre-stage': 'seal', 'theatre-backstage': 'book', 'theatre-alley': 'road',
})[id] || id || 'map';

export function ProofScene({ view, choose, busy }) {
  const { proof } = view;
  const witness = proof.evidence.length;
  const correction = witness + 1;
  const suggested = view.choices.find(choice => choice.id !== 'proof-help' && choice.hint);
  const isHint = suggested && suggested.hint === proof.feedback;
  const [selection, select] = useState({ step: view.step, index: proof.feedback ? correction : 0 });
  const sources = [...proof.evidence, { name: '证人口供', text: proof.witness }];
  if (proof.feedback) sources.push({ name: isHint ? '同伴的提示' : '证人的指正', text: proof.feedback });
  const inspected = selection.step === view.step ? selection.index : proof.feedback ? correction : 0;
  const answer = sources[inspected];
  const setInspected = index => select({ step: view.step, index });
  return <article className="jh-scene-card jh-proof" aria-label="当场举证" data-journey-phase="proof" data-step={view.step} tabIndex={-1}>
    <div className="jh-proof-art">
      <img src={proof.image} width="1120" height="420" alt={proof.evidence.map(item => item.name).join('与') + '的证物近景'}/>
      <div className="jh-proof-points" role="group" aria-label="观察现场证物">
        {proof.evidence.map((entry, index) => <button key={entry.name} data-evidence={index} aria-pressed={inspected === index}
          onClick={() => setInspected(index)}><Icon name="clue" size={17}/>{entry.name}</button>)}
      </div>
    </div>
    <div className="jh-proof-notes">
      <header><button type="button" data-compare-evidence aria-pressed={inspected === -1} onClick={() => setInspected(-1)}>
        <Icon name="clue" size={17}/>并排对照</button><button type="button" data-witness aria-pressed={inspected === witness}
        onClick={() => setInspected(witness)}><Icon name="book" size={17}/>重听口供</button>
        {proof.feedback && <button type="button" aria-pressed={inspected === correction} onClick={() => setInspected(correction)}>{isHint ? '看提示' : '看指正'}</button>}</header>
      <div className={inspected === -1 ? 'jh-evidence-pair' : 'jh-evidence-note'} aria-live="polite"
        role="region" aria-label="证物与证词" tabIndex={0}>
        {(answer ? [answer] : proof.evidence).map(source => <div key={source.name}><h3>{source.name}</h3><p>{source.text}</p></div>)}</div>
    </div>
    <section className="jh-proof-question">
      <span className="jh-kicker">{proof.name}</span><h2 className="jh-story-heading" tabIndex={-1}>{view.text}</h2>
      <div className="jh-choices" role="group" aria-label="选择推断">{view.choices.map(choice =>
        <button type="button" key={choice.id} data-choice={choice.id} disabled={busy || choice.disabled}
          aria-label={choice.label} aria-describedby={choice === suggested ? 'jh-proof-advice' : undefined}
          data-suggested={choice === suggested || undefined} onClick={() => choose(choice.id)}>
          <strong>{choice.label}</strong>{choice === suggested ? <small id="jh-proof-advice">同伴建议</small> : <span aria-hidden="true">→</span>}
        </button>)}</div>
    </section>
  </article>;
}

export function Training({ save, sect, act, busy, close }) {
  const rows = TALENTS.filter(talent => talent.sectId === sect.id);
  const branches = [...new Set(rows.map(node => node.branch))];
  const original = save.talents || [];
  const [draft, setDraft] = useState(original);
  const [selectedId, select] = useState(original.at(-1) || rows[0].id);
  const selected = rows.find(node => node.id === selectedId);
  const points = skillBudget(save);
  const learned = draft.includes(selectedId);
  const path = rows.filter(node => node.branch === selected.branch && node.rank <= selected.rank);
  const missing = path.filter(node => !draft.includes(node.id));
  const canLearn = draft.length + missing.length <= points;
  const changed = draft.length !== original.length || draft.some(id => !original.includes(id));
  const locked = Boolean(save.trip);
  function toggle() {
    if (locked) return;
    if (learned) {
      const removed = rows.filter(node => node.branch === selected.branch && node.rank >= selected.rank).map(node => node.id);
      setDraft(ids => ids.filter(id => !removed.includes(id)));
    } else if (canLearn) {
      setDraft(ids => [...ids, ...missing.map(node => node.id)]);
    }
  }
  async function confirm() {
    if (!changed || (await act({ type: 'train', talents: draft }))) close();
  }
  return <article className="jh-scene-card jh-training" aria-label="门派练功" data-training>
    <header className="jh-training-title">
      <span className="jh-portrait"><Portrait school={sect.id}/></span>
      <div><span className="jh-kicker">{sect.name}</span><h2>门派练功</h2></div>
      <button type="button" className="jh-plain" onClick={close} disabled={busy}>回客栈 →</button>
    </header>
    <div className="jh-training-ledger"><strong>可用修习点 <b>{points - draft.length}</b> / {points}</strong>
      <span>{points === 0 ? '首趟查案归来得 1 点' : points < 4 ? '达到 ' + [4,7,10][points - 1] + ' 级再得 1 点' : '已领全四点'}</span></div>
    <div className="jh-training-paths">{branches.map((branch, index) =>
      <section key={branch} aria-label={branch}>
        <h3><Icon name={index ? 'guard' : sect.id} size={21}/>{branch}</h3>
        <ol>{rows.filter(node => node.branch === branch).map(node =>
          <li key={node.id} data-learned={draft.includes(node.id)}>
            <button type="button" data-talent={node.id} aria-pressed={selectedId === node.id}
              aria-label={node.name + (draft.includes(node.id) ? ' · 已修习' : '')} onClick={() => select(node.id)}>
              <span className="jh-rank-mark" aria-hidden="true">{draft.includes(node.id) ? '✓' : ['一','二','三'][node.rank - 1]}</span>
              <strong>{node.name}</strong>
            </button>
          </li>)}</ol>
      </section>)}</div>
    <section className="jh-training-detail" aria-live="polite"><div><h3>{selected.name}</h3><p>{selected.description}</p></div>
      <button type="button" className="jh-practice-action" data-talent-toggle disabled={locked || busy || (!learned && !canLearn)}
        onClick={toggle}>{learned ? '退还此阶及后续' : '修习 · ' + missing.length + ' 点'}</button>
    </section>
    <footer><p>同支按阶修习，回客栈可免费重配。</p>
      <button type="button" data-training-save className="jh-primary" disabled={busy || locked} onClick={confirm}>
        {changed ? '保存修习' : '收功回客栈'}<span aria-hidden="true">→</span>
      </button></footer>
  </article>;
}
