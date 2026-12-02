import { useEffect, useMemo, useRef, useState } from 'react';
import { ACESFilmicToneMapping, WebGLRenderer } from 'three';
import { cellKey, drawFallback, makeTacticalCamera, makeTacticalScene } from './tactical-world.js';
import './tactical-map.css';

const BASE_ANGLE = Math.PI * .32;
const ROTATION = Math.PI / 4;
const ZOOM_LEVELS = [1, 1.19, 1.42, 1.68];
const ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
const TERRAIN_NAME = { floor: '通行', wall: '墙体', full: '全掩体', half: '半掩体' };

const coordinateText = ({ x, y }) => `${String.fromCharCode(65 + x)}${String(y + 1).padStart(2, '0')}`;

function useTacticalDisplay(map, snapshot, angle, zoom, host) {
  const controller = useRef(null);
  const latest = useRef({ snapshot, angle, zoom });
  const [mode, setMode] = useState('loading');
  latest.current = { snapshot, angle, zoom };

  useEffect(() => {
    const surface = host.current;
    if (!surface) return undefined;
    const webgl = document.createElement('canvas');
    const fallback = document.createElement('canvas');
    for (const canvas of [webgl, fallback]) {
      canvas.className = 'cqb-map__canvas';
      canvas.setAttribute('aria-hidden', 'true');
    }
    surface.append(webgl, fallback);
    const rig = makeTacticalCamera(map);
    let gl;
    let renderer;
    let world;
    let context;
    let width = 1;
    let height = 1;
    let ratio = 1;
    let frameId = 0;
    let useGL = false;
    try {
      gl = webgl.getContext('webgl2', { antialias: true, alpha: true });
      if (gl) {
        renderer = new WebGLRenderer({ canvas: webgl, context: gl, alpha: true });
        renderer.setClearColor(0x10191e, 0);
        renderer.toneMapping = ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.02;
        world = makeTacticalScene(map);
        useGL = true;
      }
    } catch {
      useGL = false;
    }

    function updateMode() {
      webgl.hidden = !useGL;
      fallback.hidden = useGL;
      setMode(useGL ? 'webgl' : 'canvas');
    }

    updateMode();

    function draw() {
      frameId = 0;
      const { snapshot: details, angle: orbit, zoom: magnification } = latest.current;
      rig.frame(width, height, orbit, magnification);
      if (useGL) {
        world.update(details, rig.camera);
        renderer.render(world.scene, rig.camera);
        return;
      }
      context ||= fallback.getContext('2d');
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawFallback(context, rig, map, details, width, height);
    }

    function requestDraw() {
      if (!frameId) frameId = requestAnimationFrame(draw);
    }

    function resize() {
      const nextWidth = Math.max(1, surface.clientWidth);
      const nextHeight = Math.max(1, surface.clientHeight);
      const nextRatio = Math.min(window.devicePixelRatio || 1, 1.75);
      if (nextWidth !== width || nextHeight !== height || nextRatio !== ratio) {
        width = nextWidth;
        height = nextHeight;
        ratio = nextRatio;
        if (useGL) {
          renderer.setPixelRatio(ratio);
          renderer.setSize(width, height, false);
        }
        fallback.width = Math.round(width * ratio);
        fallback.height = Math.round(height * ratio);
      }
      requestDraw();
    }

    function onContextLost(event) {
      event.preventDefault();
      useGL = false;
      updateMode();
      requestDraw();
    }

    function onContextRestored() {
      if (!renderer || !world) return;
      useGL = true;
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      updateMode();
      requestDraw();
    }

    const observer = new ResizeObserver(resize);
    observer.observe(surface);
    webgl.addEventListener('webglcontextlost', onContextLost);
    webgl.addEventListener('webglcontextrestored', onContextRestored);
    controller.current = { rig, requestDraw };
    resize();

    return () => {
      observer.disconnect();
      webgl.removeEventListener('webglcontextlost', onContextLost);
      webgl.removeEventListener('webglcontextrestored', onContextRestored);
      cancelAnimationFrame(frameId);
      world?.dispose();
      renderer?.dispose();
      if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
      webgl.remove();
      fallback.remove();
      controller.current = null;
    };
  }, [map, host]);

  useEffect(() => {
    controller.current?.requestDraw();
  }, [snapshot, angle, zoom]);

  return { controller, mode };
}

function MapIcon({ type }) {
  const paths = {
    left: <><path d="M6.5 9.5a6.5 6.5 0 1 1-.5 7" /><path d="M6.5 4.7v5h5" /></>,
    right: <><path d="M17.5 9.5a6.5 6.5 0 1 0 .5 7" /><path d="M17.5 4.7v5h-5" /></>,
    minus: <path d="M6 12h12" />,
    plus: <path d="M6 12h12m-6-6v12" />,
    reset: <><path d="M12 3.5v4m0 9v4m-8.5-8.5h4m9 0h4" /><circle cx="12" cy="12" r="6" /></>,
    action: <><path d="m13.8 3.5-7 9.7h5.6l-1.7 7.3 7-9.5h-5.6l1.7-7.5Z" /></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{paths[type]}</svg>;
}

function MapButton({ title, icon, onClick, disabled }) {
  return <button type="button" className="cqb-map__button" aria-label={title} title={title} onClick={onClick} disabled={disabled}><MapIcon type={icon} /></button>;
}

export default function TacticalMap({
  map, units = [], selectedUnitId, visibleCells, memories = [], path = [], pathOrigin, pathAttacks = [], target,
  effects = [], time = 0, onTileSelect, onTileContext, disabled = false,
}) {
  const surface = useRef(null);
  const [rotation, setRotation] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(0);
  const [hover, setHover] = useState(null);
  const [keyboardCell, setKeyboardCell] = useState(null);
  const selected = units.find(unit => unit.id === selectedUnitId);
  const start = selected ? { x: Math.round(selected.x), y: Math.round(selected.y) } : { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
  const cursor = hover || keyboardCell || start;
  const tileIndex = useMemo(() => new Map(map.tiles.map(tile => [cellKey(tile), tile])), [map]);
  const tile = tileIndex.get(cellKey(cursor));
  const angle = BASE_ANGLE + rotation * ROTATION;
  const snapshot = { units, selectedUnitId, visibleCells, memories, path, pathOrigin, pathAttacks, target, effects, time, cursorCell: hover || keyboardCell };
  const { controller, mode } = useTacticalDisplay(map, snapshot, angle, ZOOM_LEVELS[zoomLevel], surface);

  useEffect(() => {
    setHover(null);
    setKeyboardCell(null);
  }, [map, selectedUnitId]);

  function pointAt(event, preferRoute = false) {
    const node = surface.current;
    if (!node) return null;
    return controller.current?.rig.tileAt(event.clientX, event.clientY, node.getBoundingClientRect(), units, preferRoute ? path : undefined);
  }

  function handlePointerMove(event) {
    if (event.pointerType === 'touch') return;
    const cell = pointAt(event);
    setHover(current => current?.x === cell?.x && current?.y === cell?.y ? current : cell || null);
  }

  function select(cell, context) {
    if (!cell || disabled) return;
    const terrain = tileIndex.get(cellKey(cell));
    if (!terrain) return;
    setKeyboardCell(cell);
    if (context) onTileContext?.(terrain);
    else onTileSelect?.(terrain);
  }

  function keyboard(event) {
    const direction = ARROWS[event.key];
    if (direction) {
      const x = Math.max(0, Math.min(map.width - 1, cursor.x + direction[0]));
      const y = Math.max(0, Math.min(map.height - 1, cursor.y + direction[1]));
      event.preventDefault();
      setHover(null);
      setKeyboardCell({ x, y });
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select(cursor, event.shiftKey);
    }
  }

  return (
    <div className="cqb-map" data-cqb-renderer={mode}>
      <div
        ref={surface}
        className="cqb-map__surface"
        data-testid="cqb-map"
        data-cqb-cell={cellKey(cursor)}
        tabIndex={0}
        role="application"
        aria-label="三维战术地图，方向键选格，回车确认，Shift 加回车添加移动攻击"
        onKeyDown={keyboard}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHover(null)}
        onClick={event => select(pointAt(event), false)}
        onContextMenu={event => {
          event.preventDefault();
          select(pointAt(event, true), true);
        }}
      />
      <div className="cqb-map__compass" aria-hidden="true">
        <span>北</span>
        <div className="cqb-map__compass-rose" style={{ '--cqb-north-angle': `${Math.atan2(Math.cos(angle), Math.sin(angle) * .71)}rad` }} />
      </div>
      <div className="cqb-map__footer">
        <div className="cqb-map__tile" aria-hidden="true">
          <strong>{coordinateText(cursor)}</strong>
          <span>{tile?.zone === 'indoor' ? '室内' : '室外'} · {TERRAIN_NAME[tile?.type] || '通行'}</span>
        </div>
        <div className="cqb-map__controls" aria-label="地图视角">
          <MapButton title="向左旋转地图" icon="left" onClick={() => setRotation(current => (current + 7) % 8)} />
          <MapButton title="向右旋转地图" icon="right" onClick={() => setRotation(current => (current + 1) % 8)} />
          <span className="cqb-map__separator" aria-hidden="true" />
          <MapButton title="缩小地图" icon="minus" disabled={zoomLevel === 0} onClick={() => setZoomLevel(level => level - 1)} />
          <MapButton title="放大地图" icon="plus" disabled={zoomLevel === ZOOM_LEVELS.length - 1} onClick={() => setZoomLevel(level => level + 1)} />
          <MapButton title="重置地图视角" icon="reset" disabled={!rotation && !zoomLevel} onClick={() => { setRotation(0); setZoomLevel(0); }} />
          {onTileContext && <>
            <span className="cqb-map__separator" aria-hidden="true" />
            <MapButton title="在当前格添加移动攻击" icon="action" disabled={disabled} onClick={() => select(cursor, true)} />
          </>}
        </div>
      </div>
      <span className="cqb-map__sr" aria-live="polite">{`坐标 ${coordinateText(keyboardCell || start)}`}</span>
    </div>
  );
}
