import {
  CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, SRGBColorSpace, MathUtils
} from 'three';

const cellSize = 320;
const fighterSize = 3.85;
const baseAtlases = { swordsman: 'left', staff: 'right', blade: 'blade' };
const idleFrame = { atlas: 'base', column: 0, row: 0, columns: 4, rows: 3 };
const sideColors = [0xffbb73, 0x8bbbdc];

function imageCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas;
}

function shadowTexture() {
  const canvas = imageCanvas(64);
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32, 32, 4, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(5, 10, 19, .85)');
  gradient.addColorStop(.55, 'rgba(5, 10, 19, .5)');
  gradient.addColorStop(1, 'rgba(5, 10, 19, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function drawVeil(context, side) {
  const gradient = context.createLinearGradient(0, 72, 0, 270);
  gradient.addColorStop(0, 'rgba(15, 26, 43, .85)');
  gradient.addColorStop(1, 'rgba(11, 18, 31, 0)');
  context.fillStyle = gradient;
  context.strokeStyle = side === 0 ? '#c7945f' : '#7c9cba';
  context.lineWidth = 2;
  context.setLineDash([4, 7]);
  context.beginPath();
  context.ellipse(160, 168, 60, 96, 0, Math.PI, Math.PI * 2);
  context.lineTo(220, 264);
  context.lineTo(100, 264);
  context.closePath();
  context.fill();
  context.stroke();
  context.setLineDash([]);
  context.fillStyle = '#f0d9ae';
  context.font = '26px Songti SC, serif';
  context.textAlign = 'center';
  context.fillText('待', 160, 206);
}

function fighter(scene, index, shadowMap) {
  const canvas = imageCanvas(cellSize);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const geometry = new PlaneGeometry(fighterSize, fighterSize);
  geometry.translate(0, fighterSize * .35, 0);
  const portrait = new Mesh(geometry, new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, alphaTest: .02 }));
  portrait.renderOrder = 2;

  const shadow = new Mesh(new PlaneGeometry(2.55, 1.1), new MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = .027;

  const aura = new Mesh(new RingGeometry(.72, .8, 48), new MeshBasicMaterial({ color: sideColors[index], transparent: true, depthWrite: false }));
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = .042;

  const group = new Group();
  group.add(portrait, shadow, aura);
  group.visible = false;
  scene.add(group);
  return { group, portrait, shadow, aura, texture, context: canvas.getContext('2d'), frameKey: null, target: null,
    fromX: 0, fromY: 0, fromTilt: 0, x: 0, y: 0, tilt: 0, start: 0, duration: 0 };
}

export function deckX(percent) {
  return (percent - 50) * .122;
}

export function buildArenaFighters(scene, invalidate) {
  const shadowMap = shadowTexture();
  const fighters = [fighter(scene, 0, shadowMap), fighter(scene, 1, shadowMap)];
  const images = new Map();

  function getAtlas(id) {
    if (!images.has(id)) {
      const image = new Image();
      const asset = { image, ready: false };
      images.set(id, asset);
      image.onload = () => { asset.ready = true; invalidate(); };
      image.src = `/assets/duel/${id}.webp`;
    }
    const asset = images.get(id);
    return asset.ready ? asset.image : null;
  }

  function drawPose(model, actor, index, idleAlternate) {
    const { context, texture } = model;
    if (!actor.role) {
      if (model.frameKey !== 'veiled') {
        context.clearRect(0, 0, cellSize, cellSize);
        drawVeil(context, index);
        texture.needsUpdate = true;
        model.frameKey = 'veiled';
      }
      return true;
    }

    const base = getAtlas(baseAtlases[actor.role]);
    let { frame, mirrored } = actor;
    const image = frame.atlas === 'base' ? base : getAtlas(`${frame.atlas}-${actor.role}`);
    if (!image) {
      if (!base) return false;
      frame = idleFrame;
      mirrored = actor.role === 'staff' ? index === 0 : index === 1;
    }
    const column = idleAlternate ? 1 : frame.column;
    const key = `${actor.role}/${frame.atlas}/${column}/${frame.row}/${mirrored}`;
    if (model.frameKey === key) return true;
    const source = image ?? base;
    const width = source.naturalWidth / frame.columns;
    const height = source.naturalHeight / frame.rows;
    context.clearRect(0, 0, cellSize, cellSize);
    context.save();
    if (mirrored) context.setTransform(-1, 0, 0, 1, cellSize, 0);
    context.drawImage(source, column * width, frame.row * height, width, height, 0, 0, cellSize, cellSize);
    context.restore();
    texture.needsUpdate = true;
    model.frameKey = key;
    return true;
  }

  return {
    update(actors, time, duration) {
      fighters.forEach((model, index) => {
        const target = actors[index];
        model.group.visible = Boolean(target);
        if (!target) { model.target = null; return; }
        const previous = model.target;
        if (previous?.x !== target.x || previous?.y !== target.y || previous?.tilt !== target.tilt) {
          const blend = previous?.id === target.id && duration > 0;
          model.fromX = blend ? model.x : deckX(target.x);
          model.fromY = blend ? model.y : -target.y * .026;
          model.fromTilt = blend ? model.tilt : -target.tilt * Math.PI / 180;
          model.duration = blend ? duration / 1000 : 0;
          model.start = time;
        }
        model.target = target;
      });
    },
    animate(time, camera, { reduced, mirrorMatch }) {
      let ready = true;
      fighters.forEach((model, index) => {
        const { target, group, portrait, shadow, aura } = model;
        if (!target) return;
        const progress = model.duration > 0 ? MathUtils.clamp((time - model.start) / model.duration, 0, 1) : 1;
        const ease = 1 - (1 - progress) ** 3;
        model.x = MathUtils.lerp(model.fromX, deckX(target.x), ease);
        model.y = MathUtils.lerp(model.fromY, -target.y * .026, ease);
        model.tilt = MathUtils.lerp(model.fromTilt, -target.tilt * Math.PI / 180, ease);
        group.position.x = model.x;
        portrait.position.y = model.y;
        portrait.position.z = index * .025;
        portrait.rotation.set(0, Math.atan2(camera.position.x - model.x, camera.position.z) * .65, model.tilt, 'YXZ');
        portrait.material.color.set(mirrorMatch && index === 1 ? 0xbbd5ff : 0xffffff);
        if (target.pose === 'down') portrait.material.color.multiplyScalar(.75);
        shadow.material.opacity = 1 - model.y * .75;
        aura.visible = target.aura;
        aura.material.opacity = reduced ? .4 : .45 + .19 * Math.sin(time * 8);
        aura.scale.setScalar(reduced ? 1 : 1 + .1 * Math.sin(time * 6));
        const alternate = !reduced && target.pose === 'idleA' && Math.floor((time + index * .55) / .8) % 2 === 1;
        portrait.visible = drawPose(model, target, index, alternate);
        ready = portrait.visible && ready;
      });
      return ready;
    },
    position(index) {
      return fighters[index];
    }
  };
}
