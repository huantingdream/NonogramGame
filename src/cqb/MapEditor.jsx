import { useMemo, useRef, useState } from 'react';
import TacticalMap from './TacticalMap.jsx';
import {
  createCustomMap, MAX_MAP_NAME, paintCustomTile, rectBetween, setDeploymentZone, tilesInZone, validateCustomMap,
} from './map-editor.js';
import { tileAt } from './maps.js';
import './map-editor.css';

const TERRAINS = [
  { value: 'floor', name: '地板' },
  { value: 'wall', name: '墙体' },
  { value: 'full', name: '全掩体' },
  { value: 'half', name: '半掩体' },
];
const REGIONS = [
  { value: 'outdoor', name: '室外' },
  { value: 'indoor', name: '室内' },
];
const ZONE_COLORS = ['#5de4d2', '#ffac68', '#cc9cf6', '#f2d86f', '#7db5fa', '#ec859e'];
const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const coordinates = ({ x, y }) => String.fromCharCode(65 + x) + String(y + 1).padStart(2, '0');
const titleAt = tile => `${coordinates(tile)} ${TERRAINS.find(item => item.value === tile.type)?.name} ${REGIONS.find(item => item.value === tile.zone)?.name}`;
const tileKey = ({ x, y }) => `${x},${y}`;

function Tool({ active, children, ...props }) {
  return <button type="button" className="cqb-choice" aria-pressed={active} {...props}>{children}</button>;
}

function PlanGrid({ map, selected, overlays, onSelect }) {
  const grid = useRef(null);
  const [focus, setFocus] = useState(selected?.y * map.width + selected?.x || 0);
  const zoneColors = useMemo(() => new Map(overlays.map(tile => [tileKey(tile), tile.color])), [overlays]);

  function keyboard(event, tile) {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const x = Math.min(map.width - 1, Math.max(0, tile.x + step[0]));
    const y = Math.min(map.height - 1, Math.max(0, tile.y + step[1]));
    grid.current.children[y * map.width + x]?.focus();
  }

  return <div className="cqb-editor-grid-scroll">
    <div ref={grid} className="cqb-editor-grid" role="group" aria-label="平面地图"
      style={{ '--grid-columns': map.width, '--grid-rows': map.height }}>
      {map.tiles.map((tile, index) => <button key={tileKey(tile)} type="button" data-terrain={tile.type} data-zone={tile.zone}
        data-selected={tile.x === selected?.x && tile.y === selected?.y} aria-label={titleAt(tile)} title={titleAt(tile)}
        tabIndex={index === focus ? 0 : -1} style={{ '--deployment-color': zoneColors.get(tileKey(tile)) }}
        onFocus={() => setFocus(index)} onClick={() => onSelect(tile)} onKeyDown={event => keyboard(event, tile)}/>)}
    </div>
  </div>;
}

export default function MapEditor({ initialMap, onSave, onCancel, onDelete }) {
  const [history, setHistory] = useState(() => ({ draft: createCustomMap(initialMap), undo: [] }));
  const [name, setName] = useState(history.draft.name);
  const [mode, setMode] = useState('type');
  const [terrain, setTerrain] = useState('wall');
  const [region, setRegion] = useState('indoor');
  const [deploymentMode, setDeploymentMode] = useState('team');
  const [deploymentIndex, setDeploymentIndex] = useState(0);
  const [corner, setCorner] = useState(null);
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState('3d');
  const [saveError, setSaveError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { draft, undo } = history;
  const namedMap = useMemo(() => ({ ...draft, name: name.trim() }), [draft, name]);
  const issues = useMemo(() => validateCustomMap(namedMap), [namedMap]);
  const selectedTile = selected && tileAt(draft, selected.x, selected.y);
  const deploymentZones = draft.deployment[deploymentMode];
  const overlays = useMemo(() => {
    if (mode !== 'deployment') return [];
    const result = deploymentZones.flatMap((zone, index) => tilesInZone(draft, zone)
      .filter(tile => tile.type === 'floor')
      .map(tile => ({ x: tile.x, y: tile.y, color: ZONE_COLORS[index] })));
    return corner ? [...result, { ...corner, color: '#ffffff' }] : result;
  }, [mode, deploymentZones, draft, corner]);
  const deploymentFloorCount = tilesInZone(draft, deploymentZones[deploymentIndex]).filter(tile => tile.type === 'floor').length;

  function update(edit) {
    setHistory(current => {
      const next = edit(current.draft);
      return next === current.draft ? current : { draft: next, undo: [...current.undo.slice(-39), current.draft] };
    });
    setSaveError('');
  }

  function select(tile) {
    const point = { x: tile.x, y: tile.y };
    setSelected(point);
    if (mode === 'type' || mode === 'zone') {
      update(current => paintCustomTile(current, point, mode, mode === 'type' ? terrain : region));
    } else if (!corner) {
      setCorner(point);
    } else {
      update(current => setDeploymentZone(current, deploymentMode, deploymentIndex, rectBetween(corner, point)));
      setCorner(null);
    }
  }

  function selectMode(next) {
    setMode(next);
    setCorner(null);
  }

  function save(event) {
    event.preventDefault();
    if (corner) return;
    const submitted = { ...draft, name: event.currentTarget.elements.mapName.value.trim() };
    if (validateCustomMap(submitted).length) return;
    if (onSave(submitted) === false) setSaveError('地图未能保存。请检查浏览器存储或释放空间后重试。');
  }

  function remove() {
    if (onDelete(draft.id) === false) {
      setSaveError('地图未能删除。请检查浏览器存储。');
      setConfirmDelete(false);
    }
  }

  return <main className="cqb-editor cqb-wrap">
    <form className="cqb-editor-shell" onSubmit={save}>
      <header className="cqb-editor-header">
        <h1>地图编辑器</h1>
        <div className="cqb-editor-header-actions">
          <button className="cqb-choice" type="button" onClick={onCancel}>返回设置</button>
          <button className="cqb-primary" type="submit" disabled={issues.length > 0 || corner !== null} data-testid="cqb-save-map">保存地图</button>
        </div>
      </header>
      <div className="cqb-editor-board">
        <div className="cqb-editor-boardbar">
          <div className="cqb-editor-view-switch" role="group" aria-label="编辑视图">
            <Tool active={view === '3d'} onClick={() => setView('3d')}>3D</Tool>
            <Tool active={view === 'grid'} onClick={() => setView('grid')}>平面</Tool>
          </div>
          <span>{selectedTile ? titleAt(selectedTile) : `${draft.width} × ${draft.height} 格`}</span>
        </div>
        {view === '3d' ? <TacticalMap map={draft} editMode editorTiles={overlays} onTileSelect={select}/>
          : <PlanGrid map={draft} selected={selected} overlays={overlays} onSelect={select}/>}
      </div>
      <section className="cqb-editor-tools" aria-label="地图工具">
        <label className="cqb-editor-name">地图名称
          <input name="mapName" value={name} maxLength={MAX_MAP_NAME} onChange={event => setName(event.target.value)} required/>
        </label>
        <div className="cqb-editor-palette">
          <div className="cqb-choice-row" role="group" aria-label="编辑图层">
            <Tool active={mode === 'type'} onClick={() => selectMode('type')}>地形</Tool>
            <Tool active={mode === 'zone'} onClick={() => selectMode('zone')}>室内外</Tool>
            <Tool active={mode === 'deployment'} onClick={() => selectMode('deployment')}>部署区</Tool>
          </div>
          {mode === 'type' && <div className="cqb-choice-row" role="group" aria-label="地形笔刷">
            {TERRAINS.map(item => <Tool key={item.value} active={terrain === item.value} onClick={() => setTerrain(item.value)}>
              <i className="cqb-editor-swatch" data-terrain={item.value} aria-hidden="true"/>{item.name}
            </Tool>)}
          </div>}
          {mode === 'zone' && <div className="cqb-choice-row" role="group" aria-label="区域笔刷">
            {REGIONS.map(item => <Tool key={item.value} active={region === item.value} onClick={() => setRegion(item.value)}>
              <i className="cqb-editor-swatch" data-zone={item.value} aria-hidden="true"/>{item.name}
            </Tool>)}
          </div>}
          {mode === 'deployment' && <div className="cqb-editor-deployment">
            <div className="cqb-choice-row" role="group" aria-label="部署模式">
              {[['team', '分组'], ['ffa', '乱斗']].map(([key, label]) =>
                <Tool key={key} active={deploymentMode === key} onClick={() => {
                  setDeploymentMode(key); setDeploymentIndex(0); setCorner(null);
                }}>{label}</Tool>)}
            </div>
            <div className="cqb-choice-row" role="group" aria-label="选择部署区">
              {deploymentZones.map((_, index) => <Tool key={index} active={deploymentIndex === index}
                onClick={() => { setDeploymentIndex(index); setCorner(null); }}>
                <i className="cqb-editor-swatch" style={{ '--tile-color': ZONE_COLORS[index] }} aria-hidden="true"/>{index + 1} 区
              </Tool>)}
            </div>
            <div className="cqb-editor-instructions">
              <p role="status">{corner ? `${coordinates(corner)} 已选，点击部署区对角。`
                : `部署区 ${deploymentIndex + 1} 有 ${deploymentFloorCount} 格通行地板。点击两个对角可重画。`}</p>
              {corner && <button type="button" className="cqb-choice" onClick={() => setCorner(null)}>取消选区</button>}
            </div>
          </div>}
        </div>
        <div className="cqb-editor-commands cqb-choice-row">
          <button type="button" className="cqb-choice" disabled={undo.length === 0} onClick={() => {
            setHistory({ draft: undo.at(-1), undo: undo.slice(0, -1) }); setCorner(null);
          }}>撤销</button>
          {onDelete && !confirmDelete && <button type="button" className="cqb-choice" onClick={() => setConfirmDelete(true)}>删除地图</button>}
        </div>
        {confirmDelete && <div className="cqb-editor-delete" role="group" aria-label="确认删除地图">
          <p>删除本机保存的地图？</p>
          <div className="cqb-choice-row">
            <button type="button" className="cqb-choice" onClick={() => setConfirmDelete(false)}>保留</button>
            <button type="button" className="cqb-choice" onClick={remove}>确认删除</button>
          </div>
        </div>}
        {!!issues.length && <ul className="cqb-editor-errors" aria-live="polite">{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
        {saveError && <p className="cqb-editor-errors" role="alert">{saveError}</p>}
      </section>
    </form>
  </main>;
}
