import * as THREE from 'three';
import { COLORS, SOUND_COLORS } from './palette.js';
import { box, diamond, flat, mesh, thinRing } from './primitives.js';

export function interpolatePoint(from, to, fraction) {
  return { x: THREE.MathUtils.lerp(from.x, to.x, fraction), y: THREE.MathUtils.lerp(from.y, to.y, fraction) };
}

export function makeEffects(scene) {
  const effects = [];
  const color = new THREE.Color();
  const direction = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1, 0, 0);
  return function update(events = []) {
    const relevant = events.filter(event => event.to && ['attack', 'hit', 'throw', 'burst', 'down'].includes(event.type));
    for (let i = 0; i < Math.max(relevant.length, effects.length); i++) {
      const event = relevant[i];
      let object = effects[i];
      if (!object) {
        const material = flat(COLORS.quick, { depthWrite: false, transparent: true });
        const group = new THREE.Group();
        object = { group, material,
          beam: mesh(group, box, material, 0, 0, 0, 1, .027, .035),
          ring: mesh(group, thinRing, material, 0, 0, 0, 1, 1, 1),
          flash: mesh(group, diamond, material, 0, 0, 0, .15, .23, .15) };
        effects.push(object);
        scene.add(group);
      }
      object.group.visible = Boolean(event);
      if (!event) continue;
      const age = Math.max(0, event.age ?? 0);
      const burst = event.type === 'burst';
      const arc = event.type === 'throw';
      const shot = event.type === 'attack' && event.from && event.weapon !== 'melee';
      const flash = event.type === 'hit' || event.type === 'down' || shot;
      object.beam.visible = Boolean(shot);
      object.ring.visible = burst || event.type === 'down';
      object.flash.visible = flash || arc;
      const flight = Math.max(.1, event.flight ?? .65);
      const fuse = event.fuse ?? flight;
      object.material.opacity = Math.max(0, 1 - age / (burst ? .78 : .38));
      if (arc) object.material.opacity = age <= flight ? 1 : .58 + Math.sin(age * 10) * .20;
      if (arc && age > fuse) object.group.visible = false;
      object.material.color.copy(color.setHex(burst || arc ? COLORS.quick : event.type === 'down' ? COLORS.blocked : COLORS.impact));
      if (shot) {
        const fromHeight = event.fromHeight ?? .59;
        const toHeight = event.toHeight ?? .42;
        direction.set(event.to.x - event.from.x, toHeight - fromHeight, event.to.y - event.from.y);
        object.beam.position.set((event.from.x + event.to.x) / 2, (fromHeight + toHeight) / 2, (event.from.y + event.to.y) / 2);
        object.beam.quaternion.setFromUnitVectors(xAxis, direction.clone().normalize());
        object.beam.scale.x = direction.length();
      }
      object.ring.position.set(event.to.x, .065, event.to.y);
      object.ring.scale.setScalar((burst ? .22 + age * 2.3 : .19 + age) || .2);
      if (arc && event.from) {
        const fraction = Math.min(1, age / flight);
        const x = THREE.MathUtils.lerp(event.from.x, event.to.x, fraction);
        const y = THREE.MathUtils.lerp(event.from.y, event.to.y, fraction);
        object.flash.position.set(x, .45 - fraction * .35 + Math.sin(Math.PI * fraction) * 1.45, y);
        object.flash.scale.set(.093, .093, .093);
      } else {
        object.flash.position.set(event.to.x, .42, event.to.y);
        object.flash.scale.set(.12 + age * .19, .20, .12 + age * .19);
      }
    }
  };
}

export function soundRing(cue) {
  const age = Math.max(0, cue.age ?? 0);
  const strength = THREE.MathUtils.clamp(cue.strength ?? 1, .5, 5);
  const uncertainty = THREE.MathUtils.clamp(cue.radius ?? .5, .5, 3);
  return {
    radius: uncertainty * .55 + age * (1 + .32 * strength),
    alpha: .82 * Math.max(0, 1 - age / 1.2),
    color: SOUND_COLORS[cue.kind] ?? COLORS.unknownSound,
  };
}

export function makeSoundCues(scene) {
  const rings = [];
  return function update(cues = []) {
    for (let i = 0; i < Math.max(cues.length, rings.length); i++) {
      const ring = rings[i] ?? (rings[i] = mesh(scene, thinRing,
        flat(SOUND_COLORS.step, { transparent: true, depthWrite: false, depthTest: false }), 0, .09, 0, 1, 1, 1));
      const cue = cues[i];
      ring.visible = Boolean(cue);
      if (!cue) continue;
      const { radius, alpha, color } = soundRing(cue);
      ring.visible = alpha > 0;
      ring.renderOrder = 10;
      ring.position.set(cue.x, .09, cue.y);
      ring.scale.set(radius, 1, radius);
      ring.material.color.setHex(color);
      ring.material.opacity = alpha;
    }
  };
}
