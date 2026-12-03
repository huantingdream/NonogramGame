import * as THREE from 'three';
import { ATTACK_COLORS, COLORS, SOUND_COLORS } from './palette.js';
import { box, diamond, flat, groundDisc, mesh, thinRing } from './primitives.js';

export function interpolatePoint(from, to, fraction) {
  return { x: THREE.MathUtils.lerp(from.x, to.x, fraction), y: THREE.MathUtils.lerp(from.y, to.y, fraction) };
}

const atHeight = ({ x, y }, height) => ({ x, y, height });
const ground = point => atHeight(point, .072);
const spot = (shape, point, radius, color, opacity) => ({ shape, point, radius, color, opacity });
const stroke = (from, to, width, color, opacity) => ({ from, to, width, color, opacity });
const fade = (age, duration) => Math.max(0, 1 - age / duration);

function projectileTrace(event, age, lines, marks) {
  const from = atHeight(event.from, event.fromHeight ?? .59);
  const to = atHeight(event.to, event.toHeight ?? .59);
  const length = Math.hypot(to.x - from.x, to.y - from.y, to.height - from.height);
  const travel = THREE.MathUtils.clamp(length * .019, .055, .15);
  const along = fraction => ({
    ...interpolatePoint(from, to, fraction),
    height: THREE.MathUtils.lerp(from.height, to.height, fraction),
  });
  if (length > .001 && age < travel + .10) {
    const head = Math.min(age / travel, 1);
    const tail = Math.min(Math.max(0, age - .09) / travel, head);
    if (head > tail) lines.push(stroke(along(tail), along(head), .045, ATTACK_COLORS.tracer, .95));
  }
  if (event.muzzle !== false && age < .12) {
    marks.push(spot('spark', from, .12 + age * .65, ATTACK_COLORS.flash, fade(age, .12)));
  }
  const impact = event.impact ?? Boolean(event.blocked || event.targetId);
  if (impact && age >= travel && age < travel + .18) {
    marks.push(spot('spark', to, .12 + (age - travel) * .5, ATTACK_COLORS.strike, fade(age - travel, .18)));
  }
}

function attackVisuals(preview, events) {
  const lines = [];
  const marks = [];
  const fan = [];
  if (preview?.type === 'firearm' && preview.from && preview.to) {
    const origin = ground(preview.from);
    const rays = preview.rays ?? [];
    lines.push(stroke(origin, ground(preview.to), .042, ATTACK_COLORS.aim, .95));
    if (rays.length > 1) {
      lines.push(stroke(origin, ground(rays[0]), .027, ATTACK_COLORS.aim, .6),
        stroke(origin, ground(rays.at(-1)), .027, ATTACK_COLORS.aim, .6));
    }
    for (let index = 1; index < rays.length; index += 1) {
      const a = rays[index - 1];
      const b = rays[index];
      const lengthA = Math.hypot(a.x - origin.x, a.y - origin.y);
      const lengthB = Math.hypot(b.x - origin.x, b.y - origin.y);
      const reach = Math.min(lengthA, lengthB);
      if (reach < .001) continue;
      // Keep each triangle within both nearby sampled paths.
      fan.push(origin, ground(interpolatePoint(origin, a, reach / lengthA)), ground(interpolatePoint(origin, b, reach / lengthB)));
    }
  } else if (preview?.type === 'throw' && preview.to) {
    const arc = preview.arc ?? [];
    for (let index = 1; index < arc.length; index += 1) {
      lines.push(stroke(arc[index - 1], arc[index], .038, ATTACK_COLORS.throwPreview, .9));
    }
    marks.push(spot('ring', ground(preview.to), .23, ATTACK_COLORS.throwPreview, .94));
    if (preview.radius > 0) {
      marks.push(spot('area', ground(preview.to), preview.radius, ATTACK_COLORS.throwPreview, .13),
        spot('ring', ground(preview.to), preview.radius, ATTACK_COLORS.throwPreview, .48));
    }
  }

  for (const event of events) {
    if (!event.to) continue;
    const age = Math.max(0, event.age ?? 0);
    if (event.type === 'attack' && event.from && event.weapon !== 'melee') {
      projectileTrace(event, age, lines, marks);
    } else if (event.type === 'projectile') {
      const pulse = .78 + .22 * Math.sin(age * 14);
      marks.push(spot('spark', atHeight(event.to, event.height ?? .13), event.landed ? .13 : .105, ATTACK_COLORS.projectile, 1));
      if (event.landed) marks.push(spot('ring', ground(event.to), .23, ATTACK_COLORS.projectile, pulse));
    } else if (event.type === 'burst' && age < .78) {
      const radius = event.radius ?? 1.68;
      const spread = radius * Math.min(1, .12 + age / .38);
      marks.push(spot('area', ground(event.to), spread, ATTACK_COLORS.blast, .24 * fade(age, .78)),
        spot('ring', ground(event.to), spread, ATTACK_COLORS.blast, .95 * fade(age, .78)));
      if (age < .28) marks.push(spot('spark', atHeight(event.to, .22), .22 + age * .65, ATTACK_COLORS.flash, fade(age, .28)));
    } else if (event.impact !== false && (event.type === 'hit' || event.type === 'down') && age < .38) {
      const color = event.type === 'down' ? COLORS.blocked : ATTACK_COLORS.strike;
      marks.push(spot('spark', atHeight(event.to, .42), .13 + age * .22, color, fade(age, .38)));
      if (event.type === 'down') marks.push(spot('ring', ground(event.to), .22 + age, color, fade(age, .38)));
    }
  }
  return { lines, marks, fan };
}

const markerGeometry = { spark: diamond, ring: thinRing, area: groundDisc };

export function makeEffects(scene) {
  const group = new THREE.Group();
  const beams = [];
  const markers = [];
  const direction = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1, 0, 0);
  const effectMaterial = () => flat(0xffffff, { depthWrite: false, transparent: true });
  const fan = mesh(group, new THREE.BufferGeometry(), flat(ATTACK_COLORS.aim, {
    depthWrite: false, transparent: true, opacity: .16, side: THREE.DoubleSide,
  }), 0, 0, 0, 1, 1, 1);
  fan.frustumCulled = false;
  scene.add(group);

  function updateFan(points) {
    fan.visible = points.length > 0;
    if (!fan.visible) return;
    let position = fan.geometry.getAttribute('position');
    if (!position || position.count < points.length) {
      fan.geometry.dispose();
      fan.geometry = new THREE.BufferGeometry();
      position = new THREE.BufferAttribute(new Float32Array(points.length * 3), 3);
      position.setUsage(THREE.DynamicDrawUsage);
      fan.geometry.setAttribute('position', position);
    }
    points.forEach((point, index) => position.setXYZ(index, point.x, point.height, point.y));
    position.needsUpdate = true;
    fan.geometry.setDrawRange(0, points.length);
  }

  return function update(events = [], preview) {
    const visuals = attackVisuals(preview, events);
    updateFan(visuals.fan);
    for (let index = 0; index < Math.max(beams.length, visuals.lines.length); index += 1) {
      const line = visuals.lines[index];
      const beam = beams[index] ?? (beams[index] = mesh(group, box, effectMaterial(), 0, 0, 0, 1, 1, 1));
      beam.visible = Boolean(line);
      if (!line) continue;
      const { from, to, width, color, opacity } = line;
      direction.set(to.x - from.x, to.height - from.height, to.y - from.y);
      beam.position.set((from.x + to.x) / 2, (from.height + to.height) / 2, (from.y + to.y) / 2);
      beam.scale.set(direction.length(), width, width);
      beam.quaternion.setFromUnitVectors(xAxis, direction.normalize());
      beam.material.color.setHex(color);
      beam.material.opacity = opacity;
    }
    for (let index = 0; index < Math.max(markers.length, visuals.marks.length); index += 1) {
      const mark = visuals.marks[index];
      const marker = markers[index] ?? (markers[index] = mesh(group, diamond, effectMaterial(), 0, 0, 0, 1, 1, 1));
      marker.visible = Boolean(mark);
      if (!mark) continue;
      const { point, radius, shape, color, opacity } = mark;
      marker.geometry = markerGeometry[shape];
      marker.position.set(point.x, point.height, point.y);
      marker.scale.set(radius, shape === 'spark' ? radius : 1, radius);
      marker.material.color.setHex(color);
      marker.material.opacity = opacity;
    }
  };
}

function pathThrough(context, points) {
  points.forEach((point, index) => {
    if (index) context.lineTo(point.x, point.y);
    else context.moveTo(point.x, point.y);
  });
}

export function drawAttackEffects(context, project, events, preview) {
  const { lines, marks, fan } = attackVisuals(preview, events);
  const screen = ({ x, y, height }) => project(x, y, height);
  const css = color => '#' + color.toString(16).padStart(6, '0');
  context.save();
  if (fan.length) {
    context.globalAlpha = .16;
    context.fillStyle = css(ATTACK_COLORS.aim);
    context.beginPath();
    for (let index = 0; index < fan.length; index += 3) {
      pathThrough(context, fan.slice(index, index + 3).map(screen));
      context.closePath();
    }
    context.fill();
  }
  for (const line of lines) {
    const a = screen(line.from);
    const b = screen(line.to);
    const near = project(line.from.x + line.width, line.from.y, line.from.height);
    context.globalAlpha = line.opacity;
    context.strokeStyle = css(line.color);
    context.lineWidth = Math.max(1, Math.hypot(a.x - near.x, a.y - near.y));
    context.beginPath();
    pathThrough(context, [a, b]);
    context.stroke();
  }
  for (const { point, radius, shape, color, opacity } of marks) {
    context.globalAlpha = opacity;
    context.beginPath();
    if (shape === 'spark') {
      const center = screen(point);
      const edge = project(point.x + radius, point.y, point.height);
      const size = Math.max(2.5, Math.hypot(center.x - edge.x, center.y - edge.y));
      pathThrough(context, [
        { x: center.x, y: center.y - size },
        { x: center.x + size, y: center.y },
        { x: center.x, y: center.y + size },
        { x: center.x - size, y: center.y },
      ]);
    } else {
      const points = Array.from({ length: 32 }, (_, index) => {
        const angle = index * Math.PI / 16;
        return project(point.x + Math.cos(angle) * radius, point.y + Math.sin(angle) * radius, point.height);
      });
      pathThrough(context, points);
    }
    context.closePath();
    if (shape === 'ring') {
      context.lineWidth = 2;
      context.strokeStyle = css(color);
      context.stroke();
    } else {
      context.fillStyle = css(color);
      context.fill();
    }
  }
  context.restore();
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
