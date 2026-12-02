// lastReport is already part of the save. Keep at most four earlier reports,
// leaving room for the rest of the hero in a 32 KiB guest import.
const priorLimit = 4;
const priorBytes = 16 * 1024;
const byteLength = value => new TextEncoder().encode(JSON.stringify(value)).length;
const kinds = new Set(['choice', 'combat', 'clue', 'story', 'reward']);

export function rememberReports(state, nextTripId) {
  const history = [];
  for (const report of [state.lastReport, ...(state.priorReports || [])]) {
    if (!report || report.tripId === nextTripId) continue;
    if (history.length === priorLimit || byteLength([...history, report]) > priorBytes) break;
    history.push(report);
  }
  return history;
}

export function validPriorReports(state, validReport) {
  if (!Object.hasOwn(state, 'priorReports')) return true;
  const reports = state.priorReports;
  if (!Array.isArray(reports) || reports.length > priorLimit || !reports.every(validReport)) return false;
  if ((!state.lastReport && reports.length) || byteLength(reports) > priorBytes) return false;
  const ids = reports.map(r => r.tripId);
  return new Set(ids).size === ids.length && !ids.includes(state.lastReport?.tripId);
}

// Each caption labels one existing log line. Text and numbers in the timeline
// and the full report therefore describe the same acknowledged action.
export function recordLine(scene, kind, title, text) {
  scene.lines.push(text);
  scene.captions.push([kind, title]);
}

export function validCaptions(report) {
  if (!Object.hasOwn(report, 'captions')) return true;
  return Array.isArray(report.captions) && report.captions.length === report.lines.length &&
    report.captions.every(c => Array.isArray(c) && c.length === 2 && kinds.has(c[0]) &&
      typeof c[1] === 'string' && c[1].length > 0 && c[1].length <= 80);
}

function oldCaption(report, index, encounter, clue, gear) {
  const text = report.lines[index];
  // A v1 report records its encounter verbatim in the first line, before combat.
  if (!Object.hasOwn(report, 'spent') && index === 0) return ['encounter', '路上奇遇'];
  const choice = encounter.choices.find(c => c.outcome === text);
  if (choice) return ['choice', choice.label];
  if (clue && (clue.choices.some(c => c.outcome === text) || text === clue.description)) return ['clue', clue.name];
  if (gear && (text === `「${gear.name}」已放进行囊。` || text === `已有「${gear.name}」，折作 ${gear.tier * 5} 铜钱。`)) return ['reward', gear.name];
  const round = /^第 (\d+) 回合，你使「([^」]+)」/.exec(text);
  if (round) return ['combat', '第 ' + round[1] + ' 回合 · ' + round[2]];
  return ['story', '沿途记事 ' + (index + 1)];
}

export function historyGroup({ tripId, route, encounter, clue, gear, time, lines, captions, fought, report }) {
  const entries = [{ id: 'depart', kind: 'depart', title: '从客栈启程', text: '前往' + route.name + '。' }];
  // Older reports carry the original prose, which can differ from today's
  // episodes. Keep those words without inventing choices from a later visit.
  if (captions) entries.push({ id: 'encounter', kind: 'encounter', title: report?.opening?.[0] ?? encounter.name,
    text: report?.opening?.[1] ?? encounter.description });
  lines.forEach((text, i) => {
    const [kind, title] = captions ? captions[i] : oldCaption(report, i, encounter, clue, gear);
    const round = kind === 'combat' && /^第 (\d+) 回合，你使「([^」]+)」，/.exec(text);
    const detail = captions && round && title === '第 ' + round[1] + ' 回合 · ' + round[2] ? text.slice(round[0].length) : text;
    entries.push({ id: 'line-' + i, kind, title, text: detail });
    if (i === 0 && fought) {
      entries.push({ id: 'duel', kind: 'combat', title: '迎战' + route.enemy, text: '' });
    }
  });
  if (report) {
    const expenses = report.spent ? '，另付盘缠 ' + report.spent + ' 文' : '';
    entries.push({ id: 'return', kind: 'return', title: report.won ? '回到客栈' : '提前折返',
      text: '得铜钱 ' + report.coins + ' 文、阅历 ' + report.xp + ' 点' + expenses + '。' });
  }
  return { tripId, routeId: route.id, routeName: route.name, active: !report, time, entries: entries.reverse() };
}
