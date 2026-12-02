import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  Group, Mesh, PlaneGeometry, ShaderMaterial
} from 'three';

const steel = 0x70dcff;
const gold = 0xffc366;
const ember = 0xff7755;
const weaponColors = { swordsman: steel, staff: gold, blade: ember };
const weaponSweeps = {
  swordsman: { shape: 0, start: 2.45, sweep: 3.44, radiusX: 1.48, radiusY: .86, width: .29, drop: 0, curl: .43, tilt: -.22 },
  staff: { shape: 1, start: 2.39, sweep: 2.98, radiusX: 1.82, radiusY: .59, width: .19, drop: .26, curl: .39, tilt: -.13 },
  blade: { shape: 2, start: 2.62, sweep: 3.74, radiusX: 1.64, radiusY: .98, width: .34, drop: .11, curl: .49, tilt: -.29 }
};

const uvVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const swingVertex = `
  uniform float uShape;
  attribute vec3 aStaffPosition;
  attribute vec3 aBladePosition;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 arc = mix(position, aStaffPosition, step(.5, uShape));
    arc = mix(arc, aBladePosition, step(1.5, uShape));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(arc, 1.0);
  }
`;

const swingFragment = `
  uniform vec3 uTint;
  uniform float uAge;
  uniform float uPower;
  varying vec2 vUv;
  float streak(float distance) {
    return exp(-distance * distance);
  }
  void main() {
    float head = min(1.18, .20 + uAge * 6.9);
    float tail = uAge * 1.26 - .33;
    float sweep = smoothstep(tail - .21, tail + .22, vUv.x)
      * (1.0 - smoothstep(head - .20, head, vUv.x));
    float along = pow(max(0.0, sin(vUv.x * 3.141593)), .25);
    float bloom = smoothstep(0.0, .23, vUv.y) * (1.0 - smoothstep(.72, 1.0, vUv.y));
    float edge = streak((vUv.y - .78) * 11.0);
    float filament = streak((vUv.y - (.39 + .07 * sin(vUv.x * 6.0))) * 24.0);
    float leading = streak((vUv.x - head + .12) * 7.5);
    float taper = sweep * along * pow(1.0 - uAge, .86) * uPower;
    vec3 color = mix(uTint, vec3(1.0, .96, .83), clamp(edge * .84 + leading * .16, 0.0, 1.0));
    gl_FragColor = vec4(color, min(taper * (bloom * .46 + edge * .56 + filament * .22), .96));
    #include <colorspace_fragment>
  }
`;

const contactFragment = `
  uniform vec3 uTint;
  uniform float uAge;
  uniform float uPower;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - .5) * 2.0;
    float radius = length(p);
    float pulse = pow(1.0 - uAge, 1.9);
    float ringRadius = .13 + uAge * .72;
    float ringDistance = (radius - ringRadius) * (23.0 + uAge * 13.0);
    float ring = exp(-ringDistance * ringDistance);
    float scatter = exp(-radius * 9.2);
    float crossRay = exp(-abs(p.y + .37 * p.x) * 37.0 - radius * 3.9)
      + exp(-abs(p.x - .42 * p.y) * 34.0 - radius * 5.7);
    float light = (scatter * .92 + crossRay * .30) * pulse;
    float ripple = ring * pow(1.0 - uAge, 1.5) * .31;
    gl_FragColor = vec4(mix(uTint, vec3(1.0, .97, .84), min(light, .85)),
      min((light + ripple) * uPower, .94));
    #include <colorspace_fragment>
  }
`;

const sparkVertex = `
  uniform float uAge;
  attribute vec3 aVelocity;
  attribute float aLife;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    vUv = uv;
    float time = max(0.0, (uAge - (1.0 - aLife) * .15) * .48);
    vec3 travel = aVelocity * time + vec3(0.0, -4.9 * time * time, 0.0);
    vec3 velocity = aVelocity + vec3(0.0, -9.8 * time, 0.0);
    vec2 across = normalize(vec2(-velocity.y, velocity.x) + vec2(.0001));
    float streak = mix(.089, .026, uAge) * min(1.0, time * 45.0);
    vec3 p = position + travel - (1.0 - uv.x) * velocity * streak;
    p.xy += across * (uv.y - .5) * aLife * .058;
    vFade = (1.0 - smoothstep(aLife * .2, aLife, uAge)) * min(1.0, time * 58.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const sparkFragment = `
  uniform vec3 uTint;
  uniform float uPower;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    float edge = 1.0 - abs(vUv.y - .5) * 2.0;
    float intensity = vUv.x * vUv.x;
    gl_FragColor = vec4(mix(uTint, vec3(1.0, .96, .77), intensity * .9),
      min(vFade * edge * intensity * uPower, .95));
    #include <colorspace_fragment>
  }
`;

function effectMaterial(fragmentShader, vertexShader = uvVertex, uniforms = {}) {
  return new ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: { uTint: { value: new Color() }, uAge: { value: 0 }, uPower: { value: 1 }, ...uniforms },
    transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
    forceSinglePass: true, toneMapped: false
  });
}

function ribbonPositions({ start, sweep, radiusX, radiusY, width, drop, curl }, segments) {
  const positions = [];
  for (let step = 0; step <= segments; step++) {
    const travel = step / segments;
    const angle = start - travel * sweep;
    const taper = Math.sin(Math.PI * travel) ** .72;
    for (const rim of [0, 1]) {
      const thickness = 1 - (1 - rim) * taper * width;
      positions.push(
        thickness * Math.cos(angle) * radiusX,
        thickness * Math.sin(angle) * radiusY + (.40 - travel) * drop,
        Math.sin(travel * Math.PI) * curl + (rim - .5) * taper * .16
      );
    }
  }
  return new Float32BufferAttribute(positions, 3);
}

function ribbonGeometry() {
  const uvs = [];
  const indices = [];
  const segments = 44;
  for (let step = 0; step <= segments; step++) {
    const travel = step / segments;
    uvs.push(travel, 0, travel, 1);
    const edge = step * 2;
    if (step < segments) indices.push(edge, edge + 1, edge + 2, edge + 1, edge + 3, edge + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', ribbonPositions(weaponSweeps.swordsman, segments));
  geometry.setAttribute('aStaffPosition', ribbonPositions(weaponSweeps.staff, segments));
  geometry.setAttribute('aBladePosition', ribbonPositions(weaponSweeps.blade, segments));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

function sparkGeometry() {
  const positions = [];
  const uvs = [];
  const velocities = [];
  const lives = [];
  const corners = [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]];
  for (let i = 0; i < 24; i++) {
    const angle = i * 2.39996;
    const speed = 2.2 + (i * 17 % 23) * .18;
    const velocity = [Math.cos(angle) * speed + .9, Math.sin(angle) * speed * .72 + .85, (i % 7 - 2) * .31];
    const life = .52 + (i * 13 % 19) * .026;
    for (const corner of corners) {
      positions.push(0, 0, 0);
      uvs.push(...corner);
      velocities.push(...velocity);
      lives.push(life);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aVelocity', new Float32BufferAttribute(velocities, 3));
  geometry.setAttribute('aLife', new Float32BufferAttribute(lives, 1));
  return geometry;
}

function effectMesh(geometry, material, renderOrder) {
  const mesh = new Mesh(geometry, material);
  mesh.renderOrder = renderOrder;
  return mesh;
}

function swingSlot(parent, ribbon) {
  const group = new Group();
  const main = swingMesh(ribbon, 11);
  const echo = swingMesh(ribbon, 10);
  const wake = swingMesh(ribbon, 9);
  group.add(wake, echo, main);
  parent.add(group);
  group.visible = false;
  return { group, main, echo, wake, start: null, duration: 0 };
}

function swingMesh(ribbon, renderOrder) {
  const mesh = effectMesh(ribbon, effectMaterial(swingFragment, swingVertex, { uShape: { value: 0 } }), renderOrder);
  mesh.frustumCulled = false;
  return mesh;
}

function hitSlot(parent, plane, particles) {
  const group = new Group();
  const glow = effectMesh(plane, effectMaterial(contactFragment), 12);
  const sparks = effectMesh(particles, effectMaterial(sparkFragment, sparkVertex), 13);
  sparks.frustumCulled = false;
  group.add(glow, sparks);
  parent.add(group);
  group.visible = false;
  return { group, glow, sparks, start: null, duration: 0 };
}

function styleEffect(mesh, color, power) {
  const { uTint, uPower, uAge } = mesh.material.uniforms;
  uTint.value.setHex(color);
  uPower.value = power;
  uAge.value = 0;
}

function progress(slot, seconds) {
  if (!slot.group.visible) return 1;
  slot.start ??= seconds;
  const age = Math.min((seconds - slot.start) / slot.duration, 1);
  if (age >= 1) slot.group.visible = false;
  return age;
}

export function buildArenaEffects(scene) {
  const group = new Group();
  const ribbon = ribbonGeometry();
  const plane = new PlaneGeometry(2, 2);
  const particles = sparkGeometry();
  const swings = Array.from({ length: 4 }, () => swingSlot(group, ribbon));
  const hits = Array.from({ length: 3 }, () => hitSlot(group, plane, particles));
  let nextSwing = 0;
  let nextHit = 0;
  scene.add(group);

  function swing({ x, y, direction, role, side, heavy, special, release }) {
    const slot = swings[nextSwing++ % swings.length];
    const facing = (direction ?? (side === 'right' ? -1 : 1)) < 0 ? -1 : 1;
    const color = weaponColors[role] ?? steel;
    const { shape, tilt } = weaponSweeps[role] ?? weaponSweeps.swordsman;
    const finisher = special && role === 'blade' && release !== false;
    const anticipation = special && role === 'blade' && !finisher;
    const size = finisher ? 1.37 : special ? 1.19 : heavy ? 1.13 : 1;
    const broad = heavy || special;
    slot.start = null;
    slot.duration = finisher ? .87 : anticipation ? .53 : special ? .72 : heavy ? .66 : .54;
    slot.group.visible = true;
    slot.group.position.set(x + facing * (finisher ? .54 : .41), y + .09, .30);
    slot.group.scale.set(facing * size, size, 1);
    for (const mesh of [slot.main, slot.echo, slot.wake]) mesh.material.uniforms.uShape.value = shape;
    slot.main.rotation.z = tilt;
    slot.echo.position.set(-.12, -.07, -.09);
    slot.echo.rotation.z = tilt + (broad ? .21 : .12);
    slot.echo.scale.set(1.04, .82, 1);
    slot.wake.position.set(-.31, .14, -.16);
    slot.wake.rotation.z = tilt + .30;
    slot.wake.scale.set(1.14, 1.09, 1);
    slot.wake.visible = Boolean(finisher);
    styleEffect(slot.main, finisher ? 0xffba74 : color, finisher ? 1.33 : broad ? 1.16 : 1.04);
    styleEffect(slot.echo, color, finisher ? .83 : broad ? .61 : .38);
    styleEffect(slot.wake, ember, .55);
  }

  function hit({ x, y, type, role, direction = 1, heavy, special }) {
    const slot = hits[nextHit++ % hits.length];
    const clash = type === 'clash';
    const evade = type === 'dodge';
    const cool = type === 'guard' || type === 'parry';
    const finisher = special && role === 'blade' && !evade;
    const color = finisher ? 0xffdc9a : clash ? 0xffe3a4 : cool || evade ? steel : weaponColors[role] ?? gold;
    const strength = evade ? .44 : finisher ? 1.35 : heavy || clash ? 1.23 : 1.06;
    slot.start = null;
    slot.duration = evade ? .36 : finisher ? .65 : heavy || clash ? .56 : .47;
    slot.group.visible = true;
    slot.group.position.set(x, y, .82);
    slot.group.scale.set(direction < 0 ? -1 : 1, 1, 1);
    slot.glow.scale.set(1.20 * strength, 1.09 * strength, 1);
    slot.sparks.visible = !evade;
    slot.sparks.scale.setScalar(finisher ? 1.26 : heavy || clash ? 1.14 : 1);
    styleEffect(slot.glow, color, strength);
    styleEffect(slot.sparks, color, strength);
  }

  function animate(seconds) {
    for (const slot of swings) {
      const age = progress(slot, seconds);
      if (age >= 1) continue;
      slot.main.material.uniforms.uAge.value = age;
      slot.echo.material.uniforms.uAge.value = Math.max(0, age - .08);
      slot.wake.material.uniforms.uAge.value = Math.max(0, age - .15);
    }
    for (const slot of hits) {
      const age = progress(slot, seconds);
      if (age >= 1) continue;
      slot.glow.material.uniforms.uAge.value = age;
      slot.sparks.material.uniforms.uAge.value = age;
    }
  }

  function clear() {
    for (const slot of [...swings, ...hits]) slot.group.visible = false;
  }

  return { swing, hit, animate, clear };
}
