import * as THREE from 'three';

const stone = [0x586879, 0x526475, 0x5e6b79, 0x56616f, 0x646d76, 0x4e5f72];

function surface(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: .88, ...options });
}

function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

function placeBlocks(parent, material, blocks) {
  const object = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, blocks.length);
  const transform = new THREE.Object3D();
  blocks.forEach(({ x, y, z, width, height, depth, color }, index) => {
    transform.position.set(x, y, z);
    transform.scale.set(width, height, depth);
    transform.updateMatrix();
    object.setMatrixAt(index, transform.matrix);
    if (color !== undefined) object.setColorAt(index, new THREE.Color(color));
  });
  parent.add(object);
  return object;
}

function slab(x, y, z, width, height, depth, color) {
  return { x, y, z, width, height, depth, color };
}

function groundLine(parent, material, inner, outer, x, z, points = 64) {
  const ring = mesh(parent, new THREE.RingGeometry(inner, outer, points), material, x, .008, z);
  ring.rotation.x = -Math.PI / 2;
  return ring;
}

function stoneSurface() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  let grain = 617;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      grain = (Math.imul(grain, 1664525) + 1013904223) >>> 0;
      const grainTone = (grain >>> 27) * .52;
      const mottle = Math.sin(x * .17 - y * .11) * Math.sin(x * .27 + y * .41) * 7;
      const vein = Math.sin(x * .18 + y * .29 + Math.cos(x * .22) * 1.25) * 4;
      const shade = 234 + mottle + vein + grainTone;
      const offset = (x + y * size) * 4;
      pixels.set([shade, shade, shade, 255], offset);
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return surface(0xffffff, { map });
}

function buildTerrain(world) {
  const geometry = new THREE.PlaneGeometry(190, 140, 46, 40).rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position;
  for (let index = 0; index < positions.count; index++) {
    const x = positions.getX(index);
    const z = positions.getZ(index) - 10;
    const distance = Math.max(Math.abs(x), Math.abs(z));
    const relief = THREE.MathUtils.smoothstep(distance, 9, 25);
    const hills = Math.sin(x * .15 + z * .13) * .75 + Math.sin(x * .28 - z * .1) * .38;
    positions.setXYZ(index, x, -.66 + relief * hills, z);
  }
  geometry.computeVertexNormals();
  mesh(world, geometry, surface(0x313b4b));
}

function buildPlatform(world) {
  placeBlocks(world, surface(0x313b4b), [
    slab(0, -.46, 0, 15.1, .32, 7),
    slab(0, -.25, 0, 14.75, .15, 6.68),
    slab(0, -.102, 0, 14.58, .17, 6.45),
    slab(0, -.52, 3.81, 5.65, .25, .51),
    slab(0, -.39, 3.63, 5.48, .26, .5),
    slab(0, -.26, 3.43, 5.32, .25, .48)
  ]);
  placeBlocks(world, surface(0x667684), [
    slab(0, -.17, 3.25, 14.63, .06, .17),
    slab(0, -.17, -3.25, 14.63, .06, .17),
    slab(-7.29, -.17, 0, .17, .06, 6.54),
    slab(7.29, -.17, 0, .17, .06, 6.54)
  ]);

  const tiles = [];
  const width = 14.5 / 14;
  const depth = 6.42 / 7;
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 14; col++) {
      const x = (col - 6.5) * width;
      const z = (row - 3) * depth;
      const color = stone[(row * row + row * 11 + col * 7 + col * row * 5) % stone.length];
      tiles.push(slab(x, -.018, z, width - .021, .036, depth - .021, color));
    }
  }
  for (let row = 0; row < 6; row++) {
    const z = -3.55 - row * .68;
    for (let col = -2; col <= 2; col++) {
      tiles.push(slab(col * .73, -.64, z, .71, .075, .65, stone[(row + col + 2) % stone.length]));
    }
  }
  placeBlocks(world, stoneSurface(), tiles);

  const brass = new THREE.MeshBasicMaterial({
    color: 0xbca278, transparent: true, opacity: .38, depthWrite: false
  });
  const compass = new THREE.MeshBasicMaterial({
    color: 0xb8c8ca, transparent: true, opacity: .3, depthWrite: false
  });
  groundLine(world, brass, 2.17, 2.199, 0, 0);
  groundLine(world, brass, 2.3, 2.36, 0, 0);
  groundLine(world, compass, 1.8, 1.825, 0, 0, 8);
  groundLine(world, compass, .39, .43, 0, 0, 4);
  const tick = new THREE.PlaneGeometry(.047, .21).rotateX(-Math.PI / 2);
  const marks = new THREE.InstancedMesh(tick, new THREE.MeshBasicMaterial({
    transparent: true, opacity: .34, depthWrite: false
  }), 16);
  const transform = new THREE.Object3D();
  for (let index = 0; index < marks.count; index++) {
    const angle = index * Math.PI / 8;
    transform.position.set(Math.sin(angle) * 1.98, .01, Math.cos(angle) * 1.98);
    transform.rotation.y = angle;
    transform.updateMatrix();
    marks.setMatrixAt(index, transform.matrix);
    marks.setColorAt(index, index % 4 === 0 ? brass.color : compass.color);
  }
  world.add(marks);

  const edges = [];
  for (const side of [-1, 1]) {
    edges.push(slab(0, .005, side * 3.02, 14.18, .01, .035));
    edges.push(slab(side * 7.04, .005, 0, .036, .01, 6.02));
    for (let col = 1; col < 7; col++) {
      edges.push(slab(side * col * 1.01, .004, 2.9, .31, .01, .035));
      edges.push(slab(side * col * 1.01, .004, -2.9, .31, .01, .035));
    }
  }
  placeBlocks(world, surface(0x77664f), edges);
}

function buildRailings(world) {
  const posts = [];
  const rails = [];
  for (const side of [-1, 1]) {
    for (let index = 0; index < 5; index++) {
      const x = side * (2 + 1.24 * index);
      const z = -3.19;
      posts.push(slab(x, .08, z, .28, .16, .29));
      posts.push(slab(x, .4, z, .17, .62, .19));
      posts.push(slab(x, .715, z, .25, .095, .27));
      if (index < 4) {
        rails.push(slab(x + side * .62, .21, z, 1.24, .085, .11));
        rails.push(slab(x + side * .62, .56, z, 1.24, .1, .16));
        for (const offset of [.31, .62, .93]) rails.push(slab(x + side * offset, .39, z, .065, .33, .065));
      }
    }
  }
  placeBlocks(world, surface(0x4d5866), posts);
  placeBlocks(world, surface(0x3b4756), rails);
}

function buildRoof(parent, { x, y, z, width, depth, rise, color, trim }) {
  const profile = [[-.5, 0], [-.33, .11], [-.17, .44], [0, 1], [.17, .44], [.33, .11], [.5, 0]];
  const divisions = 20;
  const roofPoint = (u, [offset, height], lift = 0) => {
    const curve = Math.abs(2 * u) ** 4;
    return new THREE.Vector3(
      x + u * width,
      y + height * rise + curve * (.28 - height * .14) + lift,
      z + offset * depth * (1 + curve * .18)
    );
  };
  const positions = [];
  const indices = [];
  const seams = [];
  for (let col = 0; col <= divisions; col++) {
    const u = col / divisions - .5;
    profile.forEach((section, index) => {
      const point = roofPoint(u, section);
      positions.push(point.x, point.y, point.z);
      if (index > 0) seams.push(roofPoint(u, section, .009), roofPoint(u, profile[index - 1], .009));
      if (col === divisions || index === profile.length - 1) return;
      const first = col * profile.length + index;
      indices.push(first, first + 1, first + profile.length, first + 1, first + profile.length + 1, first + profile.length);
    });
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roof.setIndex(indices);
  roof.computeVertexNormals();
  mesh(parent, roof, surface(color, { side: THREE.DoubleSide }));

  parent.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seams),
    new THREE.LineBasicMaterial({ color: 0x101723, transparent: true, opacity: .72 })));
  const metal = surface(trim, { roughness: .65, metalness: .17 });
  for (const index of [0, 3, 6]) {
    const eave = Array.from({ length: 9 }, (_, part) => roofPoint(part / 8 - .5, profile[index], .008));
    mesh(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(eave), 20, index === 3 ? .055 : .037, 5), metal);
  }
}

function buildGate(world) {
  const z = -7.4;
  placeBlocks(world, surface(0x464f61), [
    slab(0, -.56, z, 6.05, .3, 2.5),
    slab(0, -.49, z + 1.24, 5.6, .12, .63),
    slab(0, -.57, z + 1.56, 5.8, .12, .47)
  ]);
  const plinths = [];
  const posts = [];
  const wall = [];
  for (const side of [-1, 1]) {
    for (const x of [side * 2.95, side * 1.52]) {
      plinths.push(slab(x, -.26, z + .49, .44, .43, .5));
      posts.push(slab(x, 1.18, z + .49, .25, 2.84, .26));
      posts.push(slab(x, 2.15, z + .49, .53, .11, .44));
    }
    wall.push(slab(side * 2.27, .68, z - .48, 1.25, 2.07, .12));
    wall.push(slab(side * 4.76, .16, z -.32, 3.38, 1.08, .22));
    wall.push(slab(side * 4.76, .73, z -.32, 3.48, .095, .32));
  }
  placeBlocks(world, surface(0x586475), plinths);
  placeBlocks(world, surface(0x392833), posts);
  placeBlocks(world, surface(0x3d4458), wall);
  placeBlocks(world, surface(0x352c3a), [
    slab(0, 2.48, z + .42, 6.05, .22, .45),
    slab(0, 2.69, z, 6.65, .23, 1.53),
    slab(0, 3.03, z, 4.63, .55, 1.31)
  ]);
  const lattice = [];
  for (const side of [-1, 1]) {
    for (let index = 0; index < 6; index++) lattice.push(slab(side * (1.74 + index * .21), 1.16, z - .39, .044, 1, .052));
    for (let index = 0; index < 5; index++) lattice.push(slab(side * 2.26, .72 + index * .21, z - .374, 1.14, .038, .03));
  }
  placeBlocks(world, surface(0x8c5e45), lattice);
  buildRoof(world, { x: 0, y: 2.71, z, width: 7.08, depth: 2.34, rise: .77, color: 0x293347, trim: 0x77564c });
  buildRoof(world, { x: 0, y: 3.3, z, width: 5.24, depth: 1.74, rise: .72, color: 0x323c50, trim: 0x9a6b50 });
}

function buildPavilions(world) {
  const walls = [];
  const windows = [];
  for (const side of [-1, 1]) {
    const x = side * 7.5;
    const z = -13 + (side + 1) * 1.2;
    walls.push(slab(x, .16, z, 5.4, 2.52, 1.45));
    walls.push(slab(x, 1.61, z, 5.8, .3, 1.7));
    for (let index = 0; index < 7; index++) {
      windows.push(slab(x + (index - 3) * .56, .61, z + .735, .27, .54, .038));
    }
    buildRoof(world, { x, y: 1.75, z, width: 6.2, depth: 2.4, rise: .88, color: 0x252c3e, trim: 0x584657 });
  }
  placeBlocks(world, surface(0x303444), walls);
  placeBlocks(world, surface(0x744d41, { emissive: 0xaa5434, emissiveIntensity: .29 }), windows);
}

function buildLanterns(world) {
  const lanterns = [
    { x: -5.72, y: 1.61, z: -2.99 },
    { x: 5.72, y: 1.61, z: -2.99 },
    { x: -2.28, y: 1.87, z: -6.73 },
    { x: 2.28, y: 1.87, z: -6.73 }
  ];
  const wood = surface(0x3a2b34);
  const caps = [];
  const stems = [];
  const paper = surface(0xe7a461, { emissive: 0xf89236, emissiveIntensity: .76, roughness: .52 });
  const body = new THREE.CylinderGeometry(.185, .171, .39, 6);
  const cap = new THREE.CylinderGeometry(.225, .2, .09, 6);
  const glow = new THREE.ShaderMaterial({
    uniforms: {
      tint: { value: new THREE.Color(0xf9a752) },
      intensity: { value: .62 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 tint;
      uniform float intensity;
      void main() {
        float light = pow(max(1.0 - length(vUv * 2.0 - 1.0), 0.0), 2.35);
        gl_FragColor = vec4(tint, light * intensity);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const halo = new THREE.PlaneGeometry(2.6, 2.6);
  for (const { x, y, z } of lanterns) {
    mesh(world, body, paper, x, y, z);
    mesh(world, cap, wood, x, y + .227, z);
    mesh(world, cap, wood, x, y - .224, z);
    mesh(world, halo, glow, x, y, z + .21);
    for (let edge = 0; edge < 6; edge++) {
      const angle = edge * Math.PI / 3;
      caps.push(slab(x + Math.sin(angle) * .175, y, z + Math.cos(angle) * .175, .021, .39, .021));
    }
    if (z > -4) {
      const side = Math.sign(x);
      stems.push(slab(x + side * .37, 1.05, z - .1, .09, 2.08, .09));
      stems.push(slab(x + side * .17, y + .32, z - .055, .52, .079, .083));
    }
    stems.push(slab(x, y + .29, z, .023, .14, .024));
  }
  placeBlocks(world, wood, caps.concat(stems));
  return { paper, glow };
}

function buildSky(world) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      top: { value: new THREE.Color(0x152434) },
      horizon: { value: new THREE.Color(0x5d6578) },
      moon: { value: new THREE.Color(0xe3cead) }
    },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = position.xy + vec2(0.0, 9.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 p;
      uniform vec3 top;
      uniform vec3 horizon;
      uniform vec3 moon;
      void main() {
        float height = smoothstep(-11.0, 12.0, p.y);
        vec2 lunarPosition = vec2(12.6, 6.4);
        float distanceToMoon = length(p - lunarPosition);
        vec3 color = mix(horizon, top, height);
        color = mix(color, moon, 0.24 * exp(-distanceToMoon * 0.25));
        color = mix(color, moon, 0.88 * (1.0 - smoothstep(0.82, 0.91, distanceToMoon)));
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `
  });
  mesh(world, new THREE.PlaneGeometry(170, 90), material, 0, 9, -50);
}

function mountainRange(world, z, baseline, amplitude, phase, color) {
  const positions = [];
  const colors = [];
  const indices = [];
  const segments = 96;
  const edge = new THREE.Color(color);
  const foot = edge.clone().multiplyScalar(.74);
  for (let index = 0; index <= segments; index++) {
    const x = index * 1.12 - segments * .56;
    const rise = Math.abs(Math.sin(x * .12 + phase)) ** 1.48;
    const fold = .44 * Math.sin(x * .63 + phase) + .25 * Math.cos(x * 1.18 + phase);
    const y = baseline + amplitude * (rise + fold * .28);
    positions.push(x, -16, z, x, y, z);
    colors.push(foot.r, foot.g, foot.b, edge.r, edge.g, edge.b);
    if (index < segments) {
      const vertex = index * 2;
      indices.push(vertex, vertex + 2, vertex + 1, vertex + 1, vertex + 2, vertex + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  mesh(world, geometry, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
}

export function buildArenaWorld(scene) {
  const world = new THREE.Group();
  scene.add(world);
  scene.background = new THREE.Color(0x27364a);
  scene.fog = new THREE.FogExp2(0x4c5668, .024);

  buildSky(world);
  mountainRange(world, -39, -1.5, 6.1, .4, 0x424a60);
  mountainRange(world, -31, -.65, 4.4, 1.8, 0x343f55);
  mountainRange(world, -23, -1.3, 3.8, 3.1, 0x28364b);
  buildTerrain(world);
  buildPavilions(world);
  buildGate(world);
  buildPlatform(world);
  buildRailings(world);
  const lanterns = buildLanterns(world);

  world.add(new THREE.HemisphereLight(0xd9e5ff, 0x67617a, 1.65));
  const moonlight = new THREE.DirectionalLight(0xbdc9ff, 1.5);
  moonlight.position.set(3, 7, -7);
  world.add(moonlight);
  const key = new THREE.DirectionalLight(0xffe5c9, 1.18);
  key.position.set(-4, 5, 6);
  world.add(key);
  for (const side of [-1, 1]) {
    const lamp = new THREE.PointLight(0xffa250, 9, 6, 2);
    lamp.position.set(side * 5.55, 1.63, -2.78);
    world.add(lamp);
  }

  return {
    animate(timeSeconds) {
      const flicker = Math.sin(timeSeconds * 3.2) * .018 + Math.sin(timeSeconds * 6.7) * .01;
      lanterns.paper.emissiveIntensity = .76 + flicker;
      lanterns.glow.uniforms.intensity.value = .62 + flicker;
    }
  };
}
