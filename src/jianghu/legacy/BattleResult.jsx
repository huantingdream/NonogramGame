import { Modal } from '../../components/Modal.jsx';
import { Icon } from '../Art.jsx';
import './battle-result.css';

const outcomes = {
  victory: { title: '交手得胜', icon: 'sword', summary: result => '你以「' + result.moveLabel + '」收势，对手让开了去路。' },
  defeat: { title: '交手失利', icon: 'guard', summary: result => result.hp ? '回合已尽，对手仍有余力。你收招折返，随身装备都还在。' : '气血耗尽，你带着随身装备和沿途见闻折返。' },
  retreat: { title: '脱身撤回', icon: 'road', summary: () => '你主动退出交锋，保住了随身装备与见闻。' },
};

function RemainingHealth({ label, hp, maxHp }) {
  return <div>
    <dt>{label}</dt>
    <dd>{hp}<small> / {maxHp}</small></dd>
    <progress value={hp} max={maxHp} aria-hidden="true"/>
  </div>;
}

export function BattleResult({ result, continueLabel, onContinue, onDismiss = onContinue, busy = false }) {
  if (!result) return null;
  const { title, icon, summary } = outcomes[result.outcome];
  return <Modal open className="jh-battle-result" data-battle-result={result.outcome}
    aria-labelledby="jh-battle-title" aria-describedby="jh-battle-context jh-battle-summary" onClose={onDismiss}>
    <header className="jh-battle-heading">
      <span className="jh-battle-mark"><Icon name={icon} size={35}/></span>
      <div><h2 id="jh-battle-title">{title}</h2>
        <p id="jh-battle-context">对手 · {result.enemyName}　{result.rounds ? '共 ' + result.rounds + ' 回合' : '尚未出招'}</p>
      </div>
    </header>
    <p id="jh-battle-summary">{summary(result)}</p>
    {result.diagnosis && <p className="jh-defeat-detail"><strong>复盘</strong>　{result.diagnosis}</p>}
    {result.objective && result.objective.status !== 'pending' && <p className="jh-receipt-objective">
      <Icon name={result.objective.status === 'saved' ? 'seal' : 'clue'} size={20}/>
      {result.objective.label} · {result.objective.status === 'saved' ? '已保全' : '未能保全'}
    </p>}
    <dl className="jh-battle-health">
      <RemainingHealth label="你的气血" hp={result.hp} maxHp={result.maxHp}/>
      <RemainingHealth label="对手气血" hp={result.enemyHp} maxHp={result.enemyMaxHp}/>
    </dl>
    <button type="button" className="jh-primary" data-battle-continue disabled={busy} onClick={onContinue}>
      {continueLabel}<span aria-hidden="true">→</span>
    </button>
  </Modal>;
}
