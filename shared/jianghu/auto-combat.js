export function chooseAutoMove(view) {
  if (view?.phase !== 'combat' || !view.combat) return null;

  const { intentId, objective } = view.combat;
  let candidates = view.choices.filter(move => !move.disabled && move.id !== 'retreat');
  if (objective?.status === 'pending') {
    const protective = candidates.filter(move => move.forecast?.objective === 'saved');
    if (protective.length) candidates = protective;
  }
  const winning = candidates.filter(move => move.forecast?.finish === 'victory');
  const surviving = candidates.filter(move => move.forecast?.finish !== 'defeat');
  if (winning.length) candidates = winning;
  else if (surviving.length) candidates = surviving;
  const available = new Set(candidates.map(move => move.id));
  if (objective?.status === 'pending' && available.has(objective.move)) return objective.move;
  if (intentId === 'heavy' && available.has('guard')) return 'guard';
  if (available.has('skill')) return 'skill';
  if (intentId === 'brace' && available.has('guard')) return 'guard';
  if (available.has('strike')) return 'strike';
  return available.has('guard') ? 'guard' : null;
}
