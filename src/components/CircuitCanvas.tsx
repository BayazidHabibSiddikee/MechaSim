import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CircuitComponent,
  CircuitConnection,
  Point,
  SimulationSnapshot,
  ToolId,
  WorldPort,
} from '../types/circuit';
import {
  getComponentPorts,
  isActuatable,
  routeOrthogonalWire,
} from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';

const GRID = 20;
const snap = (v: number) => Math.round(v / GRID) * GRID;

interface CircuitCanvasProps {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  selectedCompId: string | null;
  selectedConnId: string | null;
  activeTool: ToolId;
  activeSymbolId: string | null;
  simSnapshot: SimulationSnapshot | null;
  simRunning: boolean;
  zoom: number;
  pan: Point;
  svgRef: React.RefObject<SVGSVGElement | null>;
  onZoomChange: (zoom: number, pan: Point) => void;
  onPanChange: (pan: Point) => void;
  onCursorMove: (pt: Point) => void;
  onSelectComp: (id: string | null) => void;
  onSelectConn: (id: string | null) => void;
  onPlaceSymbol: (symbolId: string, pt: Point) => void;
  onMoveCompLive: (id: string, x: number, y: number) => void;
  onCommitMove: (id: string, oldX: number, oldY: number, newX: number, newY: number) => void;
  onResizeCompLive: (id: string, x: number, y: number, w: number, h: number) => void;
  onCommitResize: (
    id: string,
    oldRect: { x: number; y: number; w: number; h: number },
    newRect: { x: number; y: number; w: number; h: number }
  ) => void;
  onCreateWire: (from: WorldPort, to: WorldPort) => void;
  onDeleteComp: (id: string) => void;
  onDeleteConn: (id: string) => void;
  onToggleActuation: (id: string) => void;
}

type HandleDir = 'nw' | 'ne' | 'sw' | 'se';

export const CircuitCanvas: React.FC<CircuitCanvasProps> = ({
  components,
  connections,
  selectedCompId,
  selectedConnId,
  activeTool,
  activeSymbolId,
  simSnapshot,
  simRunning,
  zoom,
  pan,
  svgRef,
  onZoomChange,
  onPanChange,
  onCursorMove,
  onSelectComp,
  onSelectConn,
  onPlaceSymbol,
  onMoveCompLive,
  onCommitMove,
  onResizeCompLive,
  onCommitResize,
  onCreateWire,
  onDeleteComp,
  onDeleteConn,
  onToggleActuation,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Wire drawing state
  const [wireStart, setWireStart] = useState<WorldPort | null>(null);
  const [hoverPort, setHoverPort] = useState<WorldPort | null>(null);
  const [wireCursor, setWireCursor] = useState<Point | null>(null);

  // Panning state (works with Middle Mouse, Right Mouse, or Space+Left Drag!)
  const panStateRef = useRef<{
    active: boolean;
    startClient: Point;
    startPan: Point;
  }>({ active: false, startClient: { x: 0, y: 0 }, startPan: { x: 0, y: 0 } });
  const [isPanning, setIsPanning] = useState(false);
  const spaceHeldRef = useRef(false);

  // Component drag state
  const dragStateRef = useRef<{
    active: boolean;
    compId: string;
    startScene: Point;
    origPos: Point;
    lastPos: Point;
  } | null>(null);

  // Resize drag state (anchored to original rect — zero compounding drift bug!)
  const resizeStateRef = useRef<{
    active: boolean;
    compId: string;
    dir: HandleDir;
    startScene: Point;
    orig: { x: number; y: number; w: number; h: number };
    last: { x: number; y: number; w: number; h: number };
  } | null>(null);

  // Clear pending wire when tool changes
  useEffect(() => {
    setWireStart(null);
    setWireCursor(null);
    setHoverPort(null);
  }, [activeTool]);

  // Track Spacebar for convenient pan mode (ignoring form inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const inFormField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.code === 'Space' && !inFormField) {
        e.preventDefault();
        spaceHeldRef.current = true;
      }
      if (e.key === 'Escape') {
        setWireStart(null);
        setWireCursor(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeldRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const clientToScene = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const sx = (clientX - rect.left - pan.x) / zoom;
      const sy = (clientY - rect.top - pan.y) / zoom;
      return { x: sx, y: sy };
    },
    [pan, zoom]
  );

  const findNearestPort = useCallback(
    (scenePt: Point, excludeCompId?: string): WorldPort | null => {
      const maxDist = 18 / zoom;
      let best: WorldPort | null = null;
      let bestDist = maxDist;
      for (const comp of components) {
        if (excludeCompId && comp.id === excludeCompId) continue;
        for (const port of getComponentPorts(comp)) {
          const d = Math.hypot(port.pos.x - scenePt.x, port.pos.y - scenePt.y);
          if (d < bestDist) {
            bestDist = d;
            best = port;
          }
        }
      }
      return best;
    },
    [components, zoom]
  );

  // Non-passive native wheel listener for smooth cursor-centered zoom without passive-listener warnings
  const viewportRef = useRef({ zoom, pan, onZoomChange });
  viewportRef.current = { zoom, pan, onZoomChange };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const { zoom: curZoom, pan: curPan, onZoomChange: notifyZoom } = viewportRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextZoom = Math.max(0.25, Math.min(3.5, curZoom * factor));
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const sceneX = (mx - curPan.x) / curZoom;
      const sceneY = (my - curPan.y) / curZoom;
      notifyZoom(nextZoom, {
        x: mx - sceneX * nextZoom,
        y: my - sceneY * nextZoom,
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleBackgroundPointerDown = (e: React.PointerEvent) => {
    // Middle mouse, right mouse, or Space+left mouse starts panning!
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceHeldRef.current)) {
      e.preventDefault();
      panStateRef.current = {
        active: true,
        startClient: { x: e.clientX, y: e.clientY },
        startPan: { ...pan },
      };
      setIsPanning(true);
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;
    const scenePt = clientToScene(e.clientX, e.clientY);

    if (activeTool === 'place' && activeSymbolId) {
      onPlaceSymbol(activeSymbolId, { x: snap(scenePt.x), y: snap(scenePt.y) });
      return;
    }

    if (activeTool === 'wire') {
      const nearest = findNearestPort(scenePt, wireStart?.compId);
      if (nearest) {
        if (!wireStart) {
          setWireStart(nearest);
          setWireCursor(nearest.pos);
        } else if (nearest.compId !== wireStart.compId) {
          onCreateWire(wireStart, nearest);
          setWireStart(null);
          setWireCursor(null);
        }
      } else {
        setWireStart(null);
        setWireCursor(null);
      }
      return;
    }

    // Clicked empty canvas -> deselect
    onSelectComp(null);
    onSelectConn(null);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const scenePt = clientToScene(e.clientX, e.clientY);
    onCursorMove({ x: Math.round(scenePt.x), y: Math.round(scenePt.y) });

    if (panStateRef.current.active) {
      const dx = e.clientX - panStateRef.current.startClient.x;
      const dy = e.clientY - panStateRef.current.startClient.y;
      onPanChange({
        x: panStateRef.current.startPan.x + dx,
        y: panStateRef.current.startPan.y + dy,
      });
      return;
    }

    if (dragStateRef.current?.active) {
      const st = dragStateRef.current;
      const nx = snap(st.origPos.x + (scenePt.x - st.startScene.x));
      const ny = snap(st.origPos.y + (scenePt.y - st.startScene.y));
      if (nx !== st.lastPos.x || ny !== st.lastPos.y) {
        st.lastPos = { x: nx, y: ny };
        onMoveCompLive(st.compId, nx, ny);
      }
      return;
    }

    if (resizeStateRef.current?.active) {
      const rs = resizeStateRef.current;
      const dx = scenePt.x - rs.startScene.x;
      const dy = scenePt.y - rs.startScene.y;
      const minSize = 40;
      let { x, y, w, h } = rs.orig;

      if (rs.dir.includes('e')) {
        w = Math.max(minSize, snap(rs.orig.w + dx));
      }
      if (rs.dir.includes('s')) {
        h = Math.max(minSize, snap(rs.orig.h + dy));
      }
      if (rs.dir.includes('w')) {
        const nextW = Math.max(minSize, snap(rs.orig.w - dx));
        x = rs.orig.x + (rs.orig.w - nextW);
        w = nextW;
      }
      if (rs.dir.includes('n')) {
        const nextH = Math.max(minSize, snap(rs.orig.h - dy));
        y = rs.orig.y + (rs.orig.h - nextH);
        h = nextH;
      }

      if (x !== rs.last.x || y !== rs.last.y || w !== rs.last.w || h !== rs.last.h) {
        rs.last = { x, y, w, h };
        onResizeCompLive(rs.compId, x, y, w, h);
      }
      return;
    }

    if (activeTool === 'wire') {
      const nearest = findNearestPort(scenePt, wireStart?.compId);
      setHoverPort(nearest);
      if (wireStart) {
        setWireCursor(nearest ? nearest.pos : scenePt);
      }
    }
  };

  const handlePointerUp = () => {
    if (panStateRef.current.active) {
      panStateRef.current.active = false;
      setIsPanning(false);
    }
    if (dragStateRef.current?.active) {
      const st = dragStateRef.current;
      dragStateRef.current = null;
      if (st.lastPos.x !== st.origPos.x || st.lastPos.y !== st.origPos.y) {
        onCommitMove(st.compId, st.origPos.x, st.origPos.y, st.lastPos.x, st.lastPos.y);
      }
    }
    if (resizeStateRef.current?.active) {
      const rs = resizeStateRef.current;
      resizeStateRef.current = null;
      if (
        rs.last.x !== rs.orig.x ||
        rs.last.y !== rs.orig.y ||
        rs.last.w !== rs.orig.w ||
        rs.last.h !== rs.orig.h
      ) {
        onCommitResize(rs.compId, rs.orig, rs.last);
      }
    }
  };

  const handleComponentPointerDown = (e: React.PointerEvent, comp: CircuitComponent) => {
    if (e.button === 1 || e.button === 2 || spaceHeldRef.current) return;
    e.stopPropagation();

    if (activeTool === 'delete') {
      onDeleteComp(comp.id);
      return;
    }

    if (activeTool === 'toggle') {
      if (isActuatable(comp.type)) {
        onToggleActuation(comp.id);
      }
      onSelectComp(comp.id);
      return;
    }

    if (activeTool === 'wire') {
      const scenePt = clientToScene(e.clientX, e.clientY);
      const nearest = findNearestPort(scenePt, wireStart?.compId);
      if (nearest) {
        if (!wireStart) {
          setWireStart(nearest);
          setWireCursor(nearest.pos);
        } else if (nearest.compId !== wireStart.compId) {
          onCreateWire(wireStart, nearest);
          setWireStart(null);
          setWireCursor(null);
        }
      }
      return;
    }

    if (activeTool === 'select') {
      onSelectComp(comp.id);
      const scenePt = clientToScene(e.clientX, e.clientY);
      dragStateRef.current = {
        active: true,
        compId: comp.id,
        startScene: scenePt,
        origPos: { x: comp.x, y: comp.y },
        lastPos: { x: comp.x, y: comp.y },
      };
    }
  };

  const handleComponentDoubleClick = (e: React.MouseEvent, comp: CircuitComponent) => {
    e.stopPropagation();
    // Convenient direct actuation on double-click of any valve or switch!
    if (isActuatable(comp.type)) {
      onToggleActuation(comp.id);
    }
  };

  const handlePortPointerDown = (e: React.PointerEvent, port: WorldPort) => {
    if (e.button !== 0 || spaceHeldRef.current) return;
    e.stopPropagation();

    if (activeTool === 'wire' || activeTool === 'select') {
      if (!wireStart) {
        setWireStart(port);
        setWireCursor(port.pos);
      } else if (port.compId !== wireStart.compId) {
        onCreateWire(wireStart, port);
        setWireStart(null);
        setWireCursor(null);
      } else {
        setWireStart(null);
        setWireCursor(null);
      }
    }
  };

  const handleResizePointerDown = (
    e: React.PointerEvent,
    comp: CircuitComponent,
    dir: HandleDir
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const scenePt = clientToScene(e.clientX, e.clientY);
    const orig = { x: comp.x, y: comp.y, w: comp.width, h: comp.height };
    resizeStateRef.current = {
      active: true,
      compId: comp.id,
      dir,
      startScene: scenePt,
      orig,
      last: { ...orig },
    };
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const symId =
      e.dataTransfer.getData('application/x-fluidsim-symbol') ||
      e.dataTransfer.getData('text/plain');
    if (!symId) return;
    const scenePt = clientToScene(e.clientX, e.clientY);
    onPlaceSymbol(symId, { x: snap(scenePt.x), y: snap(scenePt.y) });
  };

  const wirePreviewPoints =
    wireStart && wireCursor
      ? routeOrthogonalWire(wireStart.pos, wireCursor, wireStart.side, hoverPort?.side)
      : null;

  const cursorClass = isPanning
    ? 'cursor-grabbing'
    : activeTool === 'wire' || activeTool === 'place'
      ? 'cursor-crosshair'
      : activeTool === 'toggle'
        ? 'cursor-pointer'
        : 'cursor-default';

  const selectedComp = components.find((c) => c.id === selectedCompId) ?? null;

  return (
    <div
      ref={containerRef}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative flex-1 h-full overflow-hidden bg-[#F8FAFC] select-none ${cursorClass}`}
    >
      <svg
        ref={svgRef}
        className="w-full h-full block"
        onPointerDown={handleBackgroundPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <defs>
          <pattern
            id="fluidsim-minor-grid"
            width={GRID * zoom}
            height={GRID * zoom}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${pan.x % (GRID * zoom)}, ${pan.y % (GRID * zoom)})`}
          >
            <path
              d={`M ${GRID * zoom} 0 L 0 0 0 ${GRID * zoom}`}
              fill="none"
              stroke="#E2E8F0"
              strokeWidth={0.8}
            />
          </pattern>
          <pattern
            id="fluidsim-major-grid"
            width={GRID * 5 * zoom}
            height={GRID * 5 * zoom}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${pan.x % (GRID * 5 * zoom)}, ${pan.y % (GRID * 5 * zoom)})`}
          >
            <rect width={GRID * 5 * zoom} height={GRID * 5 * zoom} fill="url(#fluidsim-minor-grid)" />
            <path
              d={`M ${GRID * 5 * zoom} 0 L 0 0 0 ${GRID * 5 * zoom}`}
              fill="none"
              stroke="#CBD5E1"
              strokeWidth={1}
            />
          </pattern>
        </defs>

        {/* Infinite Drafting Paper Background Grid */}
        <rect width="100%" height="100%" fill="url(#fluidsim-major-grid)" />

        {/* World Transform Group */}
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* 1. Connections / Wires */}
          {connections.map((conn) => {
            if (conn.points.length < 2) return null;
            const d = conn.points
              .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
              .join(' ');
            const isSel = conn.id === selectedConnId;
            const cState = simSnapshot?.connectionStates[conn.id];
            const isPressurized = Boolean(cState?.domain === 'fluid' && cState.energized);
            const isElecLive = Boolean(cState?.domain === 'electrical' && cState.energized);
            const isDigLive = Boolean(cState?.domain === 'digital' && cState.energized);

            const baseStroke = isSel
              ? '#0284C7'
              : isPressurized
                ? '#0284C7'
                : isElecLive
                  ? '#D97706'
                  : isDigLive
                    ? '#059669'
                    : '#334155';

            return (
              <g key={conn.id}>
                {/* Wide invisible hit target */}
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={12}
                  className="cursor-pointer"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (activeTool === 'delete') {
                      onDeleteConn(conn.id);
                    } else if (activeTool === 'select') {
                      onSelectConn(conn.id);
                    }
                  }}
                />
                {/* Visible wire */}
                <path
                  d={d}
                  fill="none"
                  stroke={baseStroke}
                  strokeWidth={isSel || isPressurized || isElecLive || isDigLive ? 2.6 : 1.9}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  pointerEvents="none"
                />
                {/* Animated flow overlay only when pressurized fluid is actively flowing */}
                {simRunning && isPressurized && Boolean(cState?.flowing) && (
                  <path
                    d={d}
                    fill="none"
                    stroke="#7DD3FC"
                    strokeWidth={1.6}
                    strokeLinejoin="round"
                    className="wire-flow-active"
                    pointerEvents="none"
                  />
                )}
              </g>
            );
          })}

          {/* 2. Live Wire Preview */}
          {wirePreviewPoints && wirePreviewPoints.length >= 2 && (
            <path
              d={wirePreviewPoints
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                .join(' ')}
              fill="none"
              stroke="#0284C7"
              strokeWidth={2}
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          )}

          {/* 3. Components (with TRUE synchronized rotation!) */}
          {components.map((comp) => {
            const isSel = comp.id === selectedCompId;
            const simState = simSnapshot?.componentStates[comp.id];
            const ports = getComponentPorts(comp);
            const cx = comp.x + comp.width / 2;
            const cy = comp.y + comp.height / 2;
            const rot = comp.rotation || 0;
            const clickableValve = isActuatable(comp.type);

            return (
              <g key={comp.id}>
                {/* Rotated symbol body */}
                <g
                  transform={`rotate(${rot}, ${cx}, ${cy}) translate(${comp.x}, ${comp.y})`}
                  onPointerDown={(e) => handleComponentPointerDown(e, comp)}
                  onDoubleClick={(e) => handleComponentDoubleClick(e, comp)}
                  className={
                    activeTool === 'delete'
                      ? 'cursor-pointer'
                      : activeTool === 'toggle' && clickableValve
                        ? 'cursor-pointer'
                        : activeTool === 'select'
                          ? 'cursor-move'
                          : ''
                  }
                >
                  {/* Transparent hitbox covering full component bounds */}
                  <rect
                    x={0}
                    y={0}
                    width={comp.width}
                    height={comp.height}
                    fill="transparent"
                  />
                  <SymbolGraphic
                    type={comp.type}
                    width={comp.width}
                    height={comp.height}
                    simState={simState}
                    properties={comp.properties}
                    selected={isSel}
                  />
                </g>

                {/* World-space Ports (100% aligned with rotated symbol!) */}
                {ports.map((port) => {
                  const pBar = simState?.portPressures?.[port.label] ?? 0;
                  const isHovered =
                    hoverPort?.compId === port.compId && hoverPort?.key === port.key;
                  const isStart =
                    wireStart?.compId === port.compId && wireStart?.key === port.key;
                  const isPressurizedPort = pBar > 0.5;
                  const dotFill = isHovered || isStart
                    ? '#10B981'
                    : isPressurizedPort
                      ? '#0284C7'
                      : '#334155';

                  return (
                    <g
                      key={port.key}
                      onPointerDown={(e) => handlePortPointerDown(e, port)}
                      className="cursor-crosshair"
                    >
                      {/* Generous invisible hit circle for easy port wiring */}
                      <circle cx={port.pos.x} cy={port.pos.y} r={10} fill="transparent" />
                      <circle
                        cx={port.pos.x}
                        cy={port.pos.y}
                        r={isHovered || isStart ? 5.5 : 3.6}
                        fill={dotFill}
                        stroke="#FFFFFF"
                        strokeWidth={1.2}
                      />
                      <text
                        x={port.pos.x + 6}
                        y={port.pos.y - 5}
                        fontSize={9}
                        fontWeight={600}
                        fontFamily="IBM Plex Mono, monospace"
                        fill={isPressurizedPort ? '#0369A1' : '#475569'}
                        pointerEvents="none"
                      >
                        {port.label}
                      </text>
                    </g>
                  );
                })}

                {/* Component Label (always upright below component) */}
                <text
                  x={cx}
                  y={comp.y + comp.height + 16}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={500}
                  fill={isSel ? '#0369A1' : '#334155'}
                  pointerEvents="none"
                >
                  {comp.name}
                </text>
              </g>
            );
          })}

          {/* 4. Selection Outline & 4-Corner Resize Handles */}
          {selectedComp && (
            <g>
              <rect
                x={selectedComp.x - 5}
                y={selectedComp.y - 5}
                width={selectedComp.width + 10}
                height={selectedComp.height + 10}
                fill="none"
                stroke="#0284C7"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                pointerEvents="none"
              />
              {(
                [
                  ['nw', selectedComp.x - 5, selectedComp.y - 5, 'nwse-resize'],
                  ['ne', selectedComp.x + selectedComp.width + 5, selectedComp.y - 5, 'nesw-resize'],
                  ['sw', selectedComp.x - 5, selectedComp.y + selectedComp.height + 5, 'nesw-resize'],
                  ['se', selectedComp.x + selectedComp.width + 5, selectedComp.y + selectedComp.height + 5, 'nwse-resize'],
                ] as Array<[HandleDir, number, number, string]>
              ).map(([dir, hx, hy, cur]) => (
                <rect
                  key={dir}
                  x={hx - 4}
                  y={hy - 4}
                  width={8}
                  height={8}
                  rx={1.5}
                  fill="#0284C7"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                  style={{ cursor: cur }}
                  onPointerDown={(e) => handleResizePointerDown(e, selectedComp, dir)}
                />
              ))}
            </g>
          )}
        </g>
      </svg>

      {/* Subtle contextual hint when wiring or placing */}
      {(activeTool === 'wire' || activeTool === 'place' || activeTool === 'toggle') && (
        <div className="absolute bottom-3 left-3 bg-[#181B20]/90 text-slate-200 text-xs px-3 py-1.5 rounded-md border border-[#2B313C] pointer-events-none">
          {activeTool === 'wire' &&
            (wireStart
              ? `Wiring from port ${wireStart.label} — click target port or Esc to cancel`
              : 'Click any port dot to start a connection')}
          {activeTool === 'place' &&
            (activeSymbolId
              ? 'Click anywhere on the grid to place symbol · Drag from library also works'
              : 'Choose a symbol from the left library first')}
          {activeTool === 'toggle' &&
            'Click any directional valve or electrical switch to toggle its state'}
        </div>
      )}
    </div>
  );
};
