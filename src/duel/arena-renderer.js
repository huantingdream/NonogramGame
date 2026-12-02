import { MathUtils, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { isDuelAttack } from '../../shared/duel.js';
import { buildArenaEffects } from './arena-effects.js';
import { buildArenaFighters, deckX } from './arena-fighters.js';
import { buildArenaWorld } from './arena-world.js';

const strikePhases = new Set(['commit', 'releaseStrike']);
const chasePhases = new Map([['lift', .38], ['approach', .76], ['commit', 1], ['releaseStrike', 1]]);
const contactPhases = new Set(['contact', 'parry', 'impact']);
const contactCameraPhases = new Map([['contact', .72], ['parry', .86], ['impact', 1], ['follow', .88], ['recoil', .48]]);
const contactTypes = new Set(['hit', 'interrupt', 'guard', 'dodge', 'clash', 'counter']);

function attackCues({ actors, effect, phase, turn }) {
  if (!turn) return [];
  return actors.flatMap((actor, index) => {
    const move = turn.moves[actor.id];
    const counter = effect?.type === 'counter' && effect.actorId === actor.id;
    const release = phase === 'releaseStrike';
    const special = move === 'special';
    const attacks = release ? counter || (special && actor.role === 'blade' && effect?.type !== 'counter')
      : isDuelAttack(move, actor.role) && !counter;
    if (!attacks || !actor.role) return [];
    const heavy = move === 'heavy';
    const power = special ? actor.role === 'blade' ? 1 : .78 : heavy ? .72 : .48;
    return [{ index, direction: index === 0 ? 1 : -1, actor, heavy, special, release, power }];
  });
}

function playBeat(frame, effects) {
  if (frame.reduced || !frame.turn) return 0;
  const { actors, attacks, bladeContact, effect, phase } = frame;
  if (strikePhases.has(phase)) {
    for (const { actor, direction, heavy, special, release } of attacks) {
      effects.swing({ x: deckX(actor.x), y: 1.45 - actor.y * .026, direction, role: actor.role, heavy, special, release });
    }
  }
  if (!contactPhases.has(phase) || !contactTypes.has(effect?.type) || !effect.targetId) return 0;
  if (phase === 'contact' && !['clash', 'guard'].includes(effect.type)) return 0;
  const bladeClash = effect.type === 'clash' ? attacks.find(({ actor, special }) => special && actor.role === 'blade') : undefined;
  const sourceId = ['guard', 'dodge'].includes(effect.type) ? effect.targetId : bladeClash?.actor.id ?? effect.actorId;
  const index = actors.findIndex(actor => actor.id === sourceId);
  const type = phase === 'parry' ? 'parry' : effect.type;
  const heavy = effect.move === 'heavy' || effect.move === 'special' || type === 'clash' || type === 'counter';
  effects.hit({ x: deckX(frame.parryX ?? frame.impactX), y: 1.5, type, role: actors[index]?.role,
    direction: index === 1 ? -1 : 1, heavy, special: bladeContact && phase === 'impact' });
  if (type === 'dodge') return 0;
  if (phase === 'contact' || phase === 'parry') return .14;
  return bladeContact ? .43 : heavy ? .33 : .23;
}

function cameraPose(frame, aspect, fighters) {
  const { actors, attacks, bladeContact, phase, impactX, parryX, effect, reduced, closeup, cinematic } = frame;
  const chase = !reduced && attacks.length ? chasePhases.get(phase) ?? 0 : 0;
  const contact = !reduced && Boolean(effect?.targetId) && contactTypes.has(effect.type) ? contactCameraPhases.get(phase) ?? 0 : 0;
  const narrow = aspect < 1.05;
  const spanAtUnitDistance = Math.tan(18.5 * Math.PI / 180) * aspect;
  const distance = Math.max(cinematic ? 12.2 : 11.6, 4.65 / spanAtUnitDistance);
  if (!chase && !contact) return { x: 0, y: 4.8 + (distance - 11.6) * .1, z: distance, lookX: 0, lookY: narrow ? 1.52 : 1.34 };

  const left = MathUtils.lerp(fighters.position(0).x, deckX(actors[0]?.x ?? 25), .36);
  const right = MathUtils.lerp(fighters.position(1).x, deckX(actors[1]?.x ?? 75), .36);
  const middle = (left + right) / 2;
  const focus = MathUtils.clamp(deckX(parryX ?? impactX), -3.4, 3.4);
  const lead = attacks.length === 1 ? (attacks[0].index === 0 ? left : right) : middle;
  const direction = attacks.length === 1 ? attacks[0].direction : 0;
  const power = attacks.reduce((strongest, attack) => Math.max(strongest, attack.power), .48);
  const chaseFocus = MathUtils.lerp(lead, focus, .35 + chase * .17);
  const lookX = contact ? MathUtils.lerp(middle, focus, narrow ? .36 : .68)
    : MathUtils.lerp(middle, chaseFocus, narrow ? .42 : .7);
  const contactZoom = bladeContact ? .33 : effect?.type === 'dodge' ? .15 : closeup ? .26 : .21;
  const zoom = 1 - (contact ? contact * contactZoom : chase * (.08 + power * .17));
  const clearance = (Math.max(Math.abs(left - lookX), Math.abs(right - lookX)) + 1.12) / spanAtUnitDistance;
  const z = Math.max(distance * zoom, clearance);
  return {
    x: lookX - direction * (contact ? .42 * contact : .32 * chase),
    y: 4.8 - (contact ? 1.02 * contact : .72 * chase) + (z - 11.6) * .1,
    z,
    lookX,
    lookY: 1.45 + (contact ? .13 * contact : .06 * chase)
  };
}

function releaseScene(scene) {
  const resources = new Set();
  scene.traverse(object => {
    if (object.isInstancedMesh) object.dispose();
    if (object.geometry) resources.add(object.geometry);
    if (object.material) {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        resources.add(material);
        if (material.map) resources.add(material.map);
      }
    }
  });
  resources.forEach(resource => resource.dispose());
}

export function createDuelArena() {
  const canvas = document.createElement('canvas');
  canvas.className = 'duel-stage__canvas';
  const context = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!context) return null;

  const renderer = new WebGLRenderer({ canvas, context, antialias: true });
  const scene = new Scene();
  const camera = new PerspectiveCamera(37, 1, .1, 100);
  const look = new Vector3();
  const projected = new Vector3();
  const world = buildArenaWorld(scene);
  const effects = buildArenaEffects(scene);
  const fighters = buildArenaFighters(scene, requestFrame);
  let host, setReady, frame, view, resizeObserver, intersectionObserver;
  let frameId = 0;
  let width = 0, height = 0;
  let lastTime = 0;
  let motionTime = 0;
  let stopStart = 0, stopEnd = 0;
  let inView = true, ready = false, compiled = false, failed = false, lost = false;
  let damage = [];
  let shakeAt = 0, shake = 0;

  function requestFrame() {
    if (!frameId && host && frame && inView && !document.hidden && !lost && !failed) {
      frameId = requestAnimationFrame(draw);
    }
  }

  function reportReady(value) {
    if (ready === value) return;
    ready = value;
    setReady?.(value);
  }

  function resize() {
    if (!host) return;
    const nextWidth = host.clientWidth;
    const nextHeight = host.clientHeight;
    if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
    width = nextWidth;
    height = nextHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6, Math.sqrt(1_600_000 / (width * height))));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestFrame();
  }

  function render(time) {
    const target = cameraPose(frame, camera.aspect, fighters);
    if (!view || frame.reduced) view = target;
    const previousTime = lastTime || time;
    const held = Math.max(0, Math.min(time, stopEnd) - Math.max(previousTime, stopStart));
    const delta = Math.max(0, time - previousTime - held);
    motionTime += delta;
    const response = frame.hitStop ? 30 : chasePhases.has(frame.phase) ? 18 : 11;
    const easing = 1 - Math.exp(-response * delta);
    for (const key of Object.keys(target)) view[key] = MathUtils.lerp(view[key], target[key], easing);
    lastTime = time;

    const age = time - shakeAt;
    const tremor = frame.reduced || age < 0 ? 0 : shake * Math.exp(-age * 15) * Math.sin(age * 55);
    camera.position.set(view.x + tremor, view.y + tremor * .32, view.z);
    camera.lookAt(look.set(view.lookX + tremor * .3, view.lookY, 0));
    camera.updateMatrixWorld();

    const actorsReady = fighters.animate(time, camera, frame);
    world.animate(frame.reduced ? 0 : motionTime);
    effects.animate(motionTime);
    if (!compiled) {
      renderer.compile(scene, camera);
      compiled = true;
    }
    renderer.render(scene, camera);
    reportReady(actorsReady);
    for (const node of damage) {
      const actor = fighters.position(Number(node.dataset.arenaDamage));
      projected.set(actor.x, actor.y + 2.45, .1).project(camera);
      node.style.setProperty('--damage-x', `${(projected.x + 1) * 50}%`);
      node.style.setProperty('--damage-y', `${(1 - projected.y) * 50}%`);
    }
  }

  function draw(timestamp) {
    frameId = 0;
    if (!host || !frame || !width || !height || !inView || document.hidden || lost) return;
    const time = timestamp / 1000;
    if (!frame.reduced && ready && (frame.phase === 'idle' || frame.phase === 'done') && time - lastTime < .03) {
      requestFrame();
      return;
    }
    try {
      render(time);
    } catch {
      failed = true;
      reportReady(false);
      return;
    }
    if (!frame.reduced) requestFrame();
  }

  function contextLost(event) {
    event.preventDefault();
    lost = true;
    reportReady(false);
  }

  function contextRestored() {
    lost = false;
    compiled = false;
    requestFrame();
  }

  canvas.addEventListener('webglcontextlost', contextLost);
  canvas.addEventListener('webglcontextrestored', contextRestored);
  document.addEventListener('visibilitychange', requestFrame);

  function detach() {
    cancelAnimationFrame(frameId);
    frameId = 0;
    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    canvas.remove();
    host = setReady = view = null;
    damage = [];
    width = height = 0;
    ready = false;
  }

  return {
    attach(viewport, onReady) {
      host = viewport;
      setReady = onReady;
      setReady(false);
      inView = true;
      host.prepend(canvas);
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);
      intersectionObserver = new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting;
        requestFrame();
      });
      intersectionObserver.observe(host);
      resize();
      return detach;
    },
    update(next) {
      const time = performance.now() / 1000;
      const attacks = attackCues(next);
      const bladeContact = next.effect?.type === 'clash' ? attacks.some(attack => attack.power === 1)
        : next.effect?.move === 'special' && !['dodge', 'counter', 'special-miss'].includes(next.effect.type);
      if (frame?.sequence !== next.sequence || next.reduced || next.phase === 'done') {
        effects.clear();
        shake = 0;
      }
      const changedBeat = frame?.phase !== next.phase || frame?.sequence !== next.sequence;
      frame = { ...next, attacks, bladeContact };
      if (changedBeat) {
        stopStart = time + next.duration / 1000;
        stopEnd = stopStart + next.hitStop / 1000;
        const strength = playBeat(frame, effects);
        if (strength) { shake = strength; shakeAt = next.hitStop ? stopEnd : time; }
      }
      damage = host?.querySelectorAll('[data-arena-damage]') ?? [];
      fighters.update(next.actors, time, next.reduced || next.phase === 'done' ? 0 : next.duration);
      requestFrame();
    },
    dispose() {
      detach();
      document.removeEventListener('visibilitychange', requestFrame);
      canvas.removeEventListener('webglcontextlost', contextLost);
      canvas.removeEventListener('webglcontextrestored', contextRestored);
      releaseScene(scene);
      renderer.dispose();
      if (!lost) renderer.forceContextLoss();
    }
  };
}
