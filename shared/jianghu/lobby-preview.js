import { availableLeads, getCase, journeyView, nextClue, roadView, upgradeSave } from './index.js';

// Sent beside the save so the lobby can name a scene without loading game rules or artwork.
export function describeJourney(input) {
  const save = upgradeSave(input);
  if (!save) return null;
  if (save.version === 4) {
    const view = roadView(save);
    const status = { draft: 'draft', event: 'travel', combat: 'travel', result: 'report', ending: 'ending' }[view.phase];
    if (status === 'draft') return { status, caseName: '春渡送粮', title: '命盘已定', detail: '身世已经抽好，确认后与阿禾在芦渡会合。' };
    if (status === 'ending') return { status, caseName: '春渡送粮', title: view.ending.title, detail: view.ending.text };
    return { status, caseName: '春渡送粮', title: view.event.title, detail: view.chapter.place + ' · ' + (view.result ? view.result.text : view.chapter.goal) };
  }
  const story = getCase(save);
  if (save.trip) {
    const scene = journeyView(save);
    const route = story.routes.find(row => row.id === save.trip.routeId);
    return {
      status: 'travel', caseName: story.name, title: scene.proof?.name || scene.title,
      detail: [route?.name, scene.combat ? '交手第 ' + scene.combat.round + ' 回合' : '接着上一手往下查'].filter(Boolean).join(' · ')
    };
  }
  if (save.unread && save.lastReport) {
    return { status: 'report', caseName: story.name, title: save.lastReport.headline, detail: '这趟已经归来，战报和收获都在客栈。' };
  }
  const next = nextClue(save);
  const appointment = !next && availableLeads(save).find(lead => lead.kind !== 'review');
  return { status: 'inn', caseName: story.name, title: next ? story.routes.find(row => row.id === next.routeId)?.name : appointment?.name || '结案归来',
    detail: next?.hint || appointment?.description || '回客栈赴一场旧约，或翻开另一桩案子。' };
}
