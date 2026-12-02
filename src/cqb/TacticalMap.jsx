import { useEffect, useMemo, useRef, useState } from 'react';
import { ACESFilmicToneMapping, WebGLRenderer } from 'three';
import { clamp } from './rules.js';
import { DEFAULT_TILT, cellKey, drawFallback, makeTacticalCamera, makeTacticalScene } from './tactical-world.js';
import './tactical-map.css';

const BASE_ANGLE = Math.PI * .32;
const ORBIT_STEP = Math.PI / 4;
const PAN_LIMIT = 7;
const PAN_SPEED = 5;
const PAN_KEYS = { w: [0, 1], a: [-1, 0], s: [0, -1], d: [1, 0] };
const ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
const TERRAIN_NAME = { floor: '通行', wall: '墙体', full: '全掩体', half: '半掩体' };
const ZOOM_MIN = .85;
const ZOOM_MAX = 3;
const HOLD_MS = 440;

const coordinateText = ({ x, y }) => `${String.fromCharCode(65 + x)}${String(y + 1).padStart(2, '0')}`;
const mapCenter = map => ({ x: (map.width - 1) / 2, y: (map.height - 1) / 2 });
const initialView = following => ({ angle: BASE_ANGLE, tilt: DEFAULT_TILT, zoom: following ? 1.56 : 1, center: null });
const sameTile = (a, b) => a?.x === b?.x && a?.y === b?.y;

function boundedFocus(center, anchor, map, following) {
  if (!center) return anchor;
  let x = center.x - anchor.x;
  let y = center.y - anchor.y;
  const distance = Math.hypot(x, y);
  if (following && distance > PAN_LIMIT) {
    x = x / distance * PAN_LIMIT;
    y = y / distance * PAN_LIMIT;
  }
  return { x: clamp(anchor.x + x, -2, map.width + 1), y: clamp(anchor.y + y, -2, map.height + 1) };
}

function offsetCamera(view, right, up, anchor, map, following) {
  const current = boundedFocus(view.center, anchor, map, following);
  const sine = Math.sin(view.angle);
  const cosine = Math.cos(view.angle);
  const center = boundedFocus({
    x: current.x + right * sine - up * cosine,
    y: current.y - right * cosine - up * sine,
  }, anchor, map, following);
  return sameTile(center, current) ? view : { ...view, center };
}

function useCameraKeys(enabled, panel, controls, setView, clearHover) {
  useEffect(() => {
    if (!enabled) return undefined;
    const pressed = new Set();
    let frame = 0;
    let previous = 0;

    function pan(right, up, distance) {
      const length = Math.hypot(right, up);
      if (!length) return;
      const { anchor, map, following } = controls.current;
      setView(view => offsetCamera(view, right * distance / length, up * distance / length, anchor, map, following));
    }

    function tick(time) {
      let right = 0;
      let up = 0;
      for (const key of pressed) {
        right += PAN_KEYS[key][0];
        up += PAN_KEYS[key][1];
      }
      const elapsed = previous ? Math.min((time - previous) / 1000, .05) : 0;
      previous = time;
      if (elapsed) pan(right, up, elapsed * PAN_SPEED);
      frame = pressed.size ? requestAnimationFrame(tick) : 0;
    }

    function keyDown(event) {
      const key = event.key.toLowerCase();
      if (!Object.hasOwn(PAN_KEYS, key) || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], dialog[open], [role="menu"]')) return;
      if (!panel.current?.isConnected) return;
      event.preventDefault();
      if (pressed.has(key)) return;
      pressed.add(key);
      if (!frame) {
        previous = 0;
        clearHover(null);
        frame = requestAnimationFrame(tick);
        pan(...PAN_KEYS[key], .52);
      }
    }

    function keyUp(event) {
      pressed.delete(event.key.toLowerCase());
    }

    function reset() {
      pressed.clear();
      cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
    }

    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', reset);
    return () => {
      reset();
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', reset);
    };
  }, [enabled, panel, controls, setView, clearHover]);
}

function useTacticalDisplay(map, snapshot, view, host) {
  const controller = useRef(null);
  const latest = useRef({ map, snapshot, view });
  const [mode, setMode] = useState('loading');
  latest.current = { map, snapshot, view };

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
    let rig;
    let rigMap;
    let sceneMap;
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

    function applyCamera() {
      const { map: currentMap, view: cameraView } = latest.current;
      if (currentMap !== rigMap) {
        rig = makeTacticalCamera(currentMap);
        rigMap = currentMap;
      }
      rig.frame(width, height, cameraView.angle, cameraView.zoom, cameraView.focus, cameraView.tilt);
      return rig;
    }

    function draw() {
      frameId = 0;
      const { map: currentMap, snapshot: details } = latest.current;
      const camera = applyCamera();
      if (useGL) {
        if (sceneMap !== currentMap) {
          world?.dispose();
          world = makeTacticalScene(currentMap);
          sceneMap = currentMap;
        }
        world.update(details, camera.camera);
        renderer.render(world.scene, camera.camera);
        return;
      }
      context ||= fallback.getContext('2d');
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawFallback(context, camera, currentMap, details, width, height);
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
      if (!renderer) return;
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
    controller.current = { applyCamera, requestDraw };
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
  }, [host]);

  useEffect(() => {
    controller.current?.requestDraw();
  }, [map, snapshot, view]);

  return { controller, mode };
}

function MapIcon({ type }) {
  const paths = {
    left: <><path d="M6.5 9.5a6.5 6.5 0 1 1-.5 7" /><path d="M6.5 4.7v5h5" /></>,
    right: <><path d="M17.5 9.5a6.5 6.5 0 1 0 .5 7" /><path d="M17.5 4.7v5h-5" /></>,
    minus: <path d="M6 12h12" />,
    plus: <path d="M6 12h12m-6-6v12" />,
    pan: <path d="M12 3v18m-3-15 3-3 3 3m-6 12 3 3 3-3M3 12h18m-15-3-3 3 3 3m12-6 3 3-3 3" />,
    reset: <><path d="M12 3.5v4m0 9v4m-8.5-8.5h4m9 0h4" /><circle cx="12" cy="12" r="6" /></>,
    action: <><circle cx="12" cy="12" r="7" /><path d="M12 5v7l6 3m-6-3-6 3" /></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{paths[type]}</svg>;
}

function MapButton({ title, icon, onClick, disabled, pressed }) {
  return <button type="button" className="cqb-map__button" aria-label={title} title={title} onClick={onClick} disabled={disabled} aria-pressed={pressed}><MapIcon type={icon} /></button>;
}

export default function TacticalMap({
  map, units = [], selectedUnitId, visibleCells, memories = [], path = [], pathOrigin, pathAttacks = [], target,
  effects = [], soundCues = [], time = 0, onTileSelect, onTileContext, disabled = false,
  freeCamera = false, editMode = false, allowObstacles = false, editorTiles = [], targetTiles,
}) {
  const surface = useRef(null);
  const gesture = useRef(null);
  const hold = useRef(null);
  const suppressed = useRef(null);
  const following = freeCamera && Boolean(selectedUnitId);
  const canExplore = freeCamera || editMode;
  const [view, setView] = useState(() => initialView(following));
  const [dragging, setDragging] = useState(false);
  const [panMode, setPanMode] = useState(false);
  const [hover, setHover] = useState(null);
  const [hovering, setHovering] = useState(false);
  const [keyboardCell, setKeyboardCell] = useState(null);
  const selected = units.find(unit => unit.id === selectedUnitId);
  const anchor = following && selected ? selected : mapCenter(map);
  const start = selected ? { x: Math.round(selected.x), y: Math.round(selected.y) } : { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
  const cursor = hover || keyboardCell || start;
  const tileIndex = useMemo(() => new Map(map.tiles.map(tile => [cellKey(tile), tile])), [map]);

  function pickable(cell) {
    const terrain = cell && tileIndex.get(cellKey(cell));
    if (targetTiles && !targetTiles.some(candidate => sameTile(terrain, candidate))) return null;
    return terrain && (terrain.type === 'floor' || editMode || allowObstacles) ? terrain : null;
  }

  const hintTile = !disabled && !dragging && !panMode ? pickable(hovering ? hover : keyboardCell) : null;
  const focus = boundedFocus(view.center, anchor, map, following);
  const snapshot = { units, selectedUnitId, visibleCells, memories, path, pathOrigin, pathAttacks, target,
    effects, soundCues, editorTiles: targetTiles?.map(tile => ({ ...tileIndex.get(cellKey(tile)), color: '#8df3cb' })) ?? editorTiles,
    time, cursorCell: hintTile };
  const { controller, mode } = useTacticalDisplay(map, snapshot, { ...view, focus }, surface);
  const controls = useRef({ map, anchor, following });
  controls.current = { map, anchor, following };
  useCameraKeys(canExplore, surface, controls, setView, setHover);

  useEffect(() => {
    setView(initialView(following));
    setHover(null);
    setHovering(false);
    setKeyboardCell(null);
    setPanMode(false);
  }, [map.id, map.width, map.height, selectedUnitId, following]);

  useEffect(() => () => clearTimeout(hold.current?.timer), []);

  useEffect(() => {
    const node = surface.current;
    if (!node || !canExplore) return undefined;
    function wheel(event) {
      if (event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      setHover(null);
      setView(current => ({ ...current, zoom: clamp(current.zoom * Math.exp(-event.deltaY * .0025), ZOOM_MIN, ZOOM_MAX) }));
    }
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [canExplore]);

  function groundAt(clientX, clientY) {
    const node = surface.current;
    const camera = controller.current?.applyCamera();
    if (!node || !camera) return null;
    const bounds = node.getBoundingClientRect();
    return pickable(camera.tileAt(clientX, clientY, bounds, units));
  }

  function routeAt(clientX, clientY) {
    const bounds = surface.current.getBoundingClientRect();
    return controller.current?.applyCamera().routeAt(clientX, clientY, bounds, path, pathOrigin || selected);
  }

  function select(terrain, context, details) {
    if (!terrain || disabled) return;
    setKeyboardCell(terrain);
    if (context) {
      const routeStep = routeAt(details.clientX, details.clientY)
        ?? path.findLast(cell => sameTile(cell, terrain));
      onTileContext?.(terrain, { ...details, routeStep });
    } else {
      onTileSelect?.(terrain, details);
    }
  }

  function selectAt(event, context) {
    if (disabled) return;
    const terrain = groundAt(event.clientX, event.clientY);
    if (terrain) select(terrain, context, {
      shiftKey: Boolean(event.shiftKey), clientX: event.clientX, clientY: event.clientY,
    });
  }

  function selectCursor(context, shiftKey = false) {
    const terrain = pickable(cursor);
    const node = surface.current;
    if (!terrain || !node) return;
    const bounds = node.getBoundingClientRect();
    const screen = controller.current?.applyCamera().project(terrain.x, terrain.y, .05, bounds.width, bounds.height);
    select(terrain, context, {
      shiftKey, clientX: bounds.left + clamp(screen?.x ?? bounds.width / 2, 0, bounds.width),
      clientY: bounds.top + clamp(screen?.y ?? bounds.height / 2, 0, bounds.height),
    });
  }

  function clearHold() {
    clearTimeout(hold.current?.timer);
    hold.current = null;
  }

  function handlePointerDown(event) {
    if (event.button === 1 || (panMode && event.button === 0)) {
      event.preventDefault();
      if (!canExplore) return;
      clearHold();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, view, focus, panning: event.button !== 1 };
      setDragging(true);
      setHover(null);
      return;
    }
    if (event.pointerType !== 'touch' || disabled || !onTileContext) return;
    clearHold();
    const { pointerId, clientX, clientY } = event;
    hold.current = { id: pointerId, x: clientX, y: clientY, timer: setTimeout(() => {
      suppressed.current = { x: clientX, y: clientY, until: performance.now() + 800 };
      selectAt({ clientX, clientY }, true);
    }, HOLD_MS) };
  }

  function handlePointerMove(event) {
    const active = gesture.current;
    if (active?.id === event.pointerId) {
      const dx = event.clientX - active.x;
      const dy = event.clientY - active.y;
      if (active.panning) {
        const unit = Math.max(map.width, map.height) / (Math.max(surface.current.clientWidth, 1) * active.view.zoom);
        setView(current => offsetCamera({ ...current, center: active.focus }, -dx * unit, dy * unit, anchor, map, following));
      } else {
        setView(current => ({ ...current, angle: active.view.angle - dx * .009,
          tilt: clamp(active.view.tilt + dy * .006, .46, 1.30) }));
      }
      return;
    }
    if (hold.current && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > 10) clearHold();
    if (event.pointerType !== 'touch' && !disabled && !panMode) {
      const tile = groundAt(event.clientX, event.clientY);
      setHovering(true);
      setHover(current => sameTile(current, tile) ? current : tile);
    }
  }

  function handlePointerEnd(event) {
    if (hold.current?.id === event.pointerId) clearHold();
    if (gesture.current?.id !== event.pointerId) return;
    if (gesture.current.panning) suppressed.current = { x: event.clientX, y: event.clientY, until: performance.now() + 300 };
    gesture.current = null;
    setDragging(false);
  }

  function suppressClick(event) {
    const last = suppressed.current;
    return last?.until > performance.now() && Math.hypot(event.clientX - last.x, event.clientY - last.y) < 14;
  }

  function keyboard(event) {
    const direction = ARROWS[event.key];
    if (direction && !disabled) {
      const x = clamp(cursor.x + direction[0], 0, map.width - 1);
      const y = clamp(cursor.y + direction[1], 0, map.height - 1);
      event.preventDefault();
      setHover(null);
      setHovering(false);
      setKeyboardCell({ x, y });
    } else if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') {
      event.preventDefault();
      selectCursor(true, event.shiftKey);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectCursor(false, event.shiftKey);
    }
  }

  function changeZoom(factor) {
    setView(current => ({ ...current, zoom: clamp(current.zoom * factor, ZOOM_MIN, ZOOM_MAX) }));
  }

  const baseView = initialView(following);
  const atRest = view.angle === baseView.angle && view.tilt === baseView.tilt && view.zoom === baseView.zoom
    && !view.center && !panMode;

  return (
    <div className="cqb-map" data-cqb-renderer={mode} data-free-camera={freeCamera || undefined} data-edit-mode={editMode || undefined}
      data-cqb-camera-x={focus.x.toFixed(3)} data-cqb-camera-y={focus.y.toFixed(3)} data-cqb-camera-angle={view.angle.toFixed(3)}
      data-cqb-camera-tilt={view.tilt.toFixed(3)} data-cqb-sound-count={soundCues.length || undefined}
      data-cqb-camera-detached={Boolean(view.center) || undefined} data-cqb-waypoints={path.filter(cell => cell.waypoint).length || undefined}>
      <div ref={surface} className="cqb-map__surface" data-testid="cqb-map"
        data-cqb-cell={cellKey(cursor)} data-tile-ready={Boolean(hover) && !disabled && !panMode || undefined}
        data-camera-dragging={dragging || undefined} data-camera-pan={panMode || undefined}
        tabIndex={disabled && !canExplore ? -1 : 0} role="application"
        aria-label={canExplore ? '三维战术地图。WASD 平移视角，中键旋转。方向键选格，回车确认，Shift 加回车添加途经点，菜单键打开操作菜单。'
          : '三维战术地图。方向键选格，回车确认，菜单键打开操作菜单。'}
        onKeyDown={keyboard}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        onPointerLeave={() => { setHover(null); setHovering(false); }}
        onAuxClick={event => { if (event.button === 1) event.preventDefault(); }}
        onClick={event => {
          if (panMode || suppressClick(event)) return;
          selectAt(event, false);
        }}
        onContextMenu={event => {
          event.preventDefault();
          clearHold();
          if (panMode || suppressClick(event)) return;
          if (!event.clientX && !event.clientY) selectCursor(true);
          else selectAt(event, true);
        }}
      />
      <div className="cqb-map__compass" aria-hidden="true">
        <span>北</span>
        <div className="cqb-map__compass-rose" style={{ '--cqb-north-angle': `${Math.atan2(Math.cos(view.angle), Math.sin(view.angle) * Math.sin(view.tilt))}rad` }} />
      </div>
      <div className="cqb-map__footer">
        {hintTile && <div className="cqb-map__tile" aria-hidden="true">
          <strong>{coordinateText(hintTile)}</strong>
          <span>{hintTile.zone === 'indoor' ? '室内' : '室外'} · {TERRAIN_NAME[hintTile.type] || '通行'}</span>
        </div>}
        <div className="cqb-map__controls" aria-label="地图视角">
          <MapButton title="向左旋转地图" icon="left" onClick={() => setView(current => ({ ...current, angle: current.angle - ORBIT_STEP }))} />
          <MapButton title="向右旋转地图" icon="right" onClick={() => setView(current => ({ ...current, angle: current.angle + ORBIT_STEP }))} />
          <span className="cqb-map__separator" aria-hidden="true" />
          <MapButton title="缩小地图" icon="minus" disabled={view.zoom <= ZOOM_MIN} onClick={() => changeZoom(1 / 1.24)} />
          <MapButton title="放大地图" icon="plus" disabled={view.zoom >= ZOOM_MAX} onClick={() => changeZoom(1.24)} />
          {canExplore && <MapButton title="拖动平移视角" icon="pan" pressed={panMode} onClick={() => {
            setPanMode(current => !current); setHover(null);
          }} />}
          <MapButton title={following ? '回到主控角色' : '重置地图视角'} icon="reset" disabled={atRest} onClick={() => {
            setView(initialView(following)); setPanMode(false); setHover(null);
          }} />
          {onTileContext && <>
            <span className="cqb-map__separator" aria-hidden="true" />
            <MapButton title="打开路径操作菜单" icon="action" disabled={disabled || !pickable(cursor)} onClick={() => selectCursor(true)} />
          </>}
        </div>
      </div>
      <span className="cqb-map__sr" aria-live="polite">{hintTile && keyboardCell && !hover ? `坐标 ${coordinateText(hintTile)}` : ''}</span>
    </div>
  );
}
