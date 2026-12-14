import { computeComponentDragSnap, computeGhostPlacementSnap, formatSnapGuideLabel, AlignmentGuideLine } from '../utils/snapGuides';
import { LayoutGrid } from 'lucide-react';
import { autoLayoutSelectedComponents } from '../utils/autoLayout';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  AudioWaveform,
  BarChart3,
  BoxSelect,
  Copy,
  Cpu,
  FileCode2,
  Flame,
  ImageDown,
  LassoSelect,
  Layers,
  Loader2,
  LocateFixed,
  Magnet,
  Maximize2,
  Plus,
  RotateCcw,
  RotateCw,
  Route,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { exportSvgElementToPng } from '../utils/exportPng';

const CANVAS_COMPONENT_LABELS: Record<string, string> = {
  'Double-Acting Cylinder 1A': 'Cylinder 1A',
  'Chamber A Gauge': 'Gauge A',
  'Chamber B Gauge': 'Gauge B',
  '5/2 Manual Valve (1V1)': 'Valve 1V1',
  'Exhaust R (3)': 'Exhaust R',
  'Exhaust S (5)': 'Exhaust S',
  'Air Service Unit (FRL · 6 bar)': 'FRL · 6 bar',
  'Compressed Air Supply (6 bar)': 'Air Supply · 6 bar',
};
import {
  CircuitComponent,
  CircuitConnection,
  GridSizePx,
  Point,
  ScopeProbeMarker,
  ScopeProbeMetric,
  SelectionShapeMode,
  SimMode,
  SimulationSnapshot,
  ToolId,
  ValidationResult,
  WireSegmentRef,
  WorldPort,
} from '../types/circuit';
import {
  ComponentAlignment,
  ComponentGeometry,
  GroupHandleDir,
  MarqueeBounds,
  alignComponentGroup,
  computeGroupMinScale,
  computeGroupScaleFromDrag,
  computeGroupWorldBounds,
  computeLassoSelection,
  computeMarqueeSelection,
  computePolygonBounds,
  mergeMarqueeSelection,
  normalizeMarqueeBox,
  rotateComponentGroup,
  scaleComponentGroup,
} from '../utils/marqueeSelection';
import {
  GAUGE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
  MCU_TYPES,
  METER_TYPES,
  SENSOR_TYPES,
  SYMBOL_MAP,
  THREE_POS_VALVE_TYPES,
  findPortOnComponent,
  getComponentPorts,
  isActuatable,
  routeOrthogonalWire,
} from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';
import { WireRouteOptions } from '../hooks/useHistoryManager';
import { detectConnectionFault } from '../engine/validator';
import { getComponentFaultMode, getFaultShortBadge } from '../engine/faultSimulation';
import { getSensorConnectionStatus } from '../utils/sensorHelpers';
import {
  WireSnapTarget,
  buildManualOrthogonalPath,
  buildWireVisualTopology,
  findNearestPointOnConnections,
  insertWireBendPoint,
  removeWireBendPoint,
  snapCoord,
  snapPointToGrid,
} from '../utils/wireRouter';
import {
  SIGNAL_TRACE_HALO_COLOR,
  SIGNAL_TRACE_PATH_COLOR,
  SIGNAL_TRACE_PULSE_COLOR,
  SIGNAL_TRACE_SEED_COLOR,
  computeConnectedPortSignalNodes,
  computeConnectionVisualProfile,
  computeContinuousSignalTrace,
  computePolylineFlowMarkers,
  getPolylineMidpoint,
} from '../utils/wireVisuals';
import {
  ComponentHeatStress,
  ConnectionHeatStress,
  HeatMapFocus,
  HeatMapConfig,
  HeatSeverity,
  TopStressComponentEntry,
  collectHeatBottlenecks,
  collectTopStressComponents,
  countComponentsBySeverity,
  evaluateComponentHeatStress,
  evaluateConnectionHeatStress,
} from '../utils/heatMap';
import { HeatMapLegendOverlay } from './HeatMapLegendOverlay';
import { computePlacementSnap } from '../utils/placementSnap';

interface CircuitCanvasProps {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  selectedCompId: string | null;
  selectedCompIds?: string[];
  selectedConnId: string | null;
  selectedConnIds?: string[];
  selectedWireSegments?: WireSegmentRef[];
  activeTool: ToolId;
  selectionMode?: SelectionShapeMode;
  onSelectionModeChange?: (mode: SelectionShapeMode) => void;
  onSelectTool?: (tool: ToolId) => void;
  activeSymbolId: string | null;
  simSnapshot: SimulationSnapshot | null;
  simRunning: boolean;
  simMode?: SimMode;
  zoom: number;
  pan: Point;
  gridSize?: GridSizePx;
  snapToGrid?: boolean;
  showPinLabels?: boolean;
  circuitName?: string;
  svgRef: React.RefObject<SVGSVGElement | null>;
  onExportPng?: () => void | Promise<void>;
  onZoomChange: (zoom: number, pan: Point) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onFitView?: () => void;
  onGridSizeChange?: (size: GridSizePx) => void;
  onToggleSnapToGrid?: () => void;
  onTogglePinLabels?: () => void;
  onOpenPlcEditor?: (compId: string) => void;
  onOpenMcuIde?: (compId: string) => void;
  onOpenInstrumentGraph?: (compId: string, target?: 'scope' | 'fft' | 'graph' | 'panel') => void;
  onPanChange: (pan: Point) => void;
  onCursorMove: (pt: Point) => void;
  onSelectComp: (id: string | null) => void;
  onSelectComps?: (ids: string[]) => void;
  onSelectConn: (id: string | null) => void;
  onSelectItems?: (selection: {
    compIds: string[];
    connIds: string[];
    wireSegments?: WireSegmentRef[];
  }) => void;
  onClearSelection?: () => void;
  onPlaceSymbol: (symbolId: string, pt: Point, keepPlacing?: boolean, rotation?: number) => void;
  onMoveCompLive: (id: string, x: number, y: number) => void;
  onMoveCompsLive?: (positions: Record<string, Point>) => void;
  onCommitMove: (id: string, oldX: number, oldY: number, newX: number, newY: number) => void;
  onAutoLayoutComps?: (ids: string[]) => void;
  onCommitMoves?: (origPositions: Record<string, Point>, nextPositions: Record<string, Point>) => void;
  onResizeCompLive: (id: string, x: number, y: number, w: number, h: number) => void;
  onCommitResize: (
    id: string,
    oldRect: { x: number; y: number; w: number; h: number },
    newRect: { x: number; y: number; w: number; h: number }
  ) => void;
  onTransformCompsLive?: (transforms: Record<string, ComponentGeometry>) => void;
  onCommitCompsTransform?: (
    origTransforms: Record<string, ComponentGeometry>,
    nextTransforms: Record<string, ComponentGeometry>,
    options?: {
      statusMessage?: string;
      mapWirePoint?: (pt: Point) => Point;
    }
  ) => void;
  onCreateWire: (from: WorldPort, to: WorldPort, options?: WireRouteOptions) => void;
  onUpdateWireWaypointsLive?: (connId: string, waypoints: Point[] | undefined) => void;
  onCommitWireWaypoints?: (
    connId: string,
    origWaypoints: Point[] | undefined,
    nextWaypoints: Point[] | undefined,
    statusMessage?: string
  ) => void;
  onDeleteComp: (id: string) => void;
  onDeleteComps?: (ids: string[]) => void;
  onDeleteConn: (id: string) => void;
  onDeleteConns?: (ids: string[]) => void;
  onDeleteSelection?: (compIds: string[], connIds: string[]) => void;
  onUpdateConnectionZIndex?: (
    connId: string,
    target: number | 'front' | 'back' | 'forward' | 'backward' | undefined
  ) => void;
  onRotateComp?: (id: string, deltaDeg?: number) => void;
  onRotateComps?: (ids: string[], deltaDeg?: number) => void;
  onDuplicateComp?: (id: string) => void;
  onDuplicateSelection?: (compIds: string[], connIds?: string[]) => void;
  onToggleActuation: (id: string) => void;
  onStatus?: (message: string) => void;
  onUpdateField?: (compId: string, field: 'name' | 'x' | 'y' | 'rotation', value: string | number) => void;
  onUpdateProperty?: (compId: string, key: string, value: number | string | boolean) => void;
  onUpdateProperties?: (compId: string, patch: Record<string, number | string | boolean>) => void;
  onChangeComponentType?: (compId: string, nextType: string) => void;
  onLoadStarterPreset?: (presetId: string) => void;
  scopeProbes?: ScopeProbeMarker[];
  onMoveProbeLive?: (
    probeId: string,
    x: number,
    y: number,
    snapConnId: string | null,
    suggestedMetric?: ScopeProbeMetric
  ) => void;
  onRemoveProbe?: (probeId: string) => void;
  onAddProbeOnConn?: (connId: string, pos: Point) => void;
  onCycleProbeMetric?: (probeId: string) => void;
  heatMapEnabled?: boolean;
  heatMapFocus?: HeatMapFocus;
  heatMapConfig?: HeatMapConfig;
  onToggleHeatMap?: () => void;
  onChangeHeatMapFocus?: (focus: HeatMapFocus) => void;
  validationResults?: ValidationResult[];
  initialAlignmentGuides?: AlignmentGuideLine[];
  externalDragSymbol?: {
    scenePoint?: Point;
    symbolId: string;
    baseType?: string;
    label?: string;
    clientX: number;
    clientY: number;
    /** Optional direct world-space cursor coordinates (used when already transformed or in SSR tests) */
    sceneX?: number;
    sceneY?: number;
    rotation?: number;
    properties?: Record<string, number | string | boolean>;
  } | null;
  activeSymbolOverride?: {
    symbolId: string;
    baseType: string;
    name: string;
    properties: Record<string, number | string | boolean>;
  } | null;
  onAutoRouteConnection?: (connId: string) => void;
  onAutoRouteWires?: (connIds: string[]) => void;
  spiceProbeMode?: boolean;
  onSpiceProbeComp?: (compId: string) => void;
  onSpiceProbeConn?: (connId: string) => void;
  onSpiceProbePort?: (compId: string, portLabel: string) => void;
}

type HandleDir = 'nw' | 'ne' | 'sw' | 'se';

interface ActiveWireSession {
  startPort: WorldPort;
  startPos: Point;
  startSide?: WorldPort['side'];
  waypoints: Point[];
  fromJunction?: Point;
  sourceConnId?: string;
}

export const CircuitCanvas: React.FC<CircuitCanvasProps> = ({
  components,
  connections,
  selectedCompId,
  selectedCompIds = [],
  selectedConnId,
  selectedConnIds = [],
  selectedWireSegments = [],
  activeTool,
  selectionMode,
  onSelectionModeChange,
  onSelectTool,
  activeSymbolId,
  simSnapshot,
  simRunning,
  simMode = 'hydraulic',
  zoom,
  pan,
  gridSize = 20,
  snapToGrid = true,
  showPinLabels = true,
  circuitName = 'circuit',
  svgRef,
  onExportPng,
  onZoomChange,
  onZoomIn,
  onZoomOut,
  onFitView,
  onGridSizeChange,
  onToggleSnapToGrid,
  onTogglePinLabels,
  onOpenPlcEditor,
  onOpenMcuIde,
  onOpenInstrumentGraph,
  onPanChange,
  onCursorMove,
  onSelectComp,
  onSelectComps,
  onSelectConn,
  onSelectItems,
  onClearSelection,
  onPlaceSymbol,
  onMoveCompLive,
  onMoveCompsLive,
  onCommitMove,
  onAutoLayoutComps,
  onCommitMoves,
  onResizeCompLive,
  onCommitResize,
  onTransformCompsLive,
  onCommitCompsTransform,
  onCreateWire,
  onUpdateWireWaypointsLive,
  onCommitWireWaypoints,
  onDeleteComp,
  onDeleteComps,
  onDeleteConn,
  onDeleteConns,
  onDeleteSelection,
  onUpdateConnectionZIndex,
  onRotateComp,
  onRotateComps,
  onDuplicateComp,
  onDuplicateSelection,
  onToggleActuation,
  onStatus,
  onUpdateField,
  onUpdateProperty,
  onUpdateProperties,
  onChangeComponentType,
  scopeProbes = [],
  onMoveProbeLive,
  onRemoveProbe,
  onAddProbeOnConn,
  onCycleProbeMetric,
  heatMapEnabled = false,
  heatMapFocus = 'all',
  heatMapConfig,
  onToggleHeatMap,
  onChangeHeatMapFocus,
  validationResults = [],
  initialAlignmentGuides = [],
  externalDragSymbol = null,
  activeSymbolOverride = null,
  onAutoRouteConnection,
  onAutoRouteWires,
  spiceProbeMode = false,
  onSpiceProbeComp,
  onSpiceProbeConn,
  onSpiceProbePort,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [sensorEditorOpen, setSensorEditorOpen] = useState(false);
  const [heatLegendCollapsed, setHeatLegendCollapsed] = useState(false);
  const [heatTierFilter, setHeatTierFilter] = useState<HeatSeverity | null>(null);
  const [hoveredHeatCompId, setHoveredHeatCompId] = useState<string | null>(null);
  const [hoveredConnId, setHoveredConnId] = useState<string | null>(null);
  const [editingAnnotationId, setEditingAnnotationId] = useState<string | null>(null);
  const [annotationDraft, setAnnotationDraft] = useState('');
  const annotationInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const annotationPointerMovedRef = useRef(false);
  const skipNextAnnotationBlurCommitRef = useRef(false);
  const suppressRightPanContextUntilRef = useRef(0);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    targetCompIds: string[];
    targetConnIds: string[];
    primaryCompId: string | null;
    scenePt?: Point;
  } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const rightPanMovedRef = useRef(false);
  const [activeWireSurges, setActiveWireSurges] = useState<Record<string, number>>({});
  const prevWireStateKeysRef = useRef<Record<string, string>>({});
  const wireSurgeCounterRef = useRef(0);
  const surgeTimersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!heatMapEnabled) {
      setHeatTierFilter(null);
      setHoveredHeatCompId(null);
    }
  }, [heatMapEnabled]);

  useEffect(() => {
    if (!editingAnnotationId) return;
    const frame = window.requestAnimationFrame(() => {
      annotationInputRef.current?.focus();
      annotationInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editingAnnotationId]);

  const closeAnnotationEdit = (commit: boolean) => {
    if (!editingAnnotationId) return;
    const component = components.find((item) => item.id === editingAnnotationId);
    if (commit && component && String(component.properties.text ?? '') !== annotationDraft) {
      onUpdateProperty?.(component.id, 'text', annotationDraft);
    }
    skipNextAnnotationBlurCommitRef.current = true;
    setEditingAnnotationId(null);
    window.requestAnimationFrame(() => {
      skipNextAnnotationBlurCommitRef.current = false;
    });
  };

  const commitAnnotationEdit = () => {
    if (skipNextAnnotationBlurCommitRef.current) {
      skipNextAnnotationBlurCommitRef.current = false;
      return;
    }
    closeAnnotationEdit(true);
  };

  const handleExportPngClick = useCallback(async () => {
    if (exportingPng) return;
    setExportingPng(true);
    try {
      if (onExportPng) {
        await onExportPng();
      } else if (svgRef.current) {
        await exportSvgElementToPng(svgRef.current, circuitName);
      }
    } finally {
      setExportingPng(false);
    }
  }, [circuitName, exportingPng, onExportPng, svgRef]);

  const heatAnalysis = useMemo(() => {
    if (!heatMapEnabled) {
      return {
        compMap: {} as Record<string, ComponentHeatStress>,
        connMap: {} as Record<string, ConnectionHeatStress>,
        bottlenecks: [] as ReturnType<typeof collectHeatBottlenecks>,
        topComponents: [] as TopStressComponentEntry[],
        severityCounts: {
          nominal: 0,
          moderate: 0,
          elevated: 0,
          critical: 0,
        } as Record<HeatSeverity, number>,
      };
    }
    const compMap: Record<string, ComponentHeatStress> = {};
    for (const c of components) {
      compMap[c.id] = evaluateComponentHeatStress(
        c,
        simSnapshot?.componentStates[c.id],
        simMode,
        heatMapFocus,
        heatMapConfig
      );
    }
    const connMap: Record<string, ConnectionHeatStress> = {};
    for (const conn of connections) {
      connMap[conn.id] = evaluateConnectionHeatStress(
        conn,
        simSnapshot?.connectionStates[conn.id],
        simMode,
        heatMapFocus,
        heatMapConfig
      );
    }
    const bottlenecks = collectHeatBottlenecks(
      components,
      connections,
      simSnapshot,
      simMode,
      heatMapFocus,
      0.22,
      heatMapConfig
    );
    const topComponents = collectTopStressComponents(
      components,
      simSnapshot,
      simMode,
      heatMapFocus,
      3,
      heatTierFilter,
      heatMapConfig
    );
    const severityCounts = countComponentsBySeverity(components, compMap);
    return { compMap, connMap, bottlenecks, topComponents, severityCounts };
  }, [heatMapEnabled, components, connections, simSnapshot, simMode, heatMapFocus, heatMapConfig, heatTierFilter]);

  useEffect(() => {
    setSensorEditorOpen(false);
  }, [selectedCompId]);

  useEffect(() => {
    return () => {
      for (const timerId of Object.values(surgeTimersRef.current)) {
        window.clearTimeout(timerId);
      }
      surgeTimersRef.current = {};
    };
  }, []);

  // Detect discrete connection state changes and trigger transient surge pulses
  useEffect(() => {
    if (!simRunning || !simSnapshot) {
      for (const timerId of Object.values(surgeTimersRef.current)) {
        window.clearTimeout(timerId);
      }
      surgeTimersRef.current = {};
      prevWireStateKeysRef.current = {};
      setActiveWireSurges((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    const nextKeys: Record<string, string> = {};
    const changedTokens: Record<string, number> = {};
    const connIds = new Set<string>();

    for (const conn of connections) {
      connIds.add(conn.id);
      const profile = computeConnectionVisualProfile(
        simSnapshot.connectionStates[conn.id],
        { simMode }
      );
      nextKeys[conn.id] = profile.stateKey;
      const prevKey = prevWireStateKeysRef.current[conn.id] ?? 'idle';
      if (prevKey !== profile.stateKey) {
        wireSurgeCounterRef.current += 1;
        changedTokens[conn.id] = wireSurgeCounterRef.current;
      }
    }

    // Prune timers for deleted connections
    for (const existingId of Object.keys(surgeTimersRef.current)) {
      if (!connIds.has(existingId)) {
        window.clearTimeout(surgeTimersRef.current[existingId]);
        delete surgeTimersRef.current[existingId];
      }
    }

    prevWireStateKeysRef.current = nextKeys;

    const changedEntries = Object.entries(changedTokens);
    if (changedEntries.length === 0) return;

    setActiveWireSurges((prev) => ({
      ...prev,
      ...changedTokens,
    }));

    for (const [connId, token] of changedEntries) {
      if (surgeTimersRef.current[connId] !== undefined) {
        window.clearTimeout(surgeTimersRef.current[connId]);
      }
      surgeTimersRef.current[connId] = window.setTimeout(() => {
        delete surgeTimersRef.current[connId];
        setActiveWireSurges((prev) => {
          if (prev[connId] !== token) return prev;
          const next = { ...prev };
          delete next[connId];
          return next;
        });
      }, 600);
    }
  }, [connections, simSnapshot, simRunning, simMode]);

  const activeCompIds = useMemo(
    () =>
      selectedCompIds.length > 0
        ? selectedCompIds
        : selectedCompId
          ? [selectedCompId]
          : [],
    [selectedCompIds, selectedCompId]
  );

  const activeConnIds = useMemo(
    () =>
      selectedConnIds.length > 0
        ? selectedConnIds
        : selectedConnId
          ? [selectedConnId]
          : [],
    [selectedConnIds, selectedConnId]
  );

  const selectMultiple = useCallback(
    (ids: string[]) => {
      if (onSelectComps) {
        onSelectComps(ids);
      } else {
        onSelectComp(ids[0] ?? null);
      }
    },
    [onSelectComps, onSelectComp]
  );

  const applySelection = useCallback(
    (compIds: string[], connIds: string[], wireSegments: WireSegmentRef[] = []) => {
      if (onSelectItems) {
        onSelectItems({ compIds, connIds, wireSegments });
        return;
      }
      selectMultiple(compIds);
      onSelectConn(connIds[connIds.length - 1] ?? null);
    },
    [onSelectItems, selectMultiple, onSelectConn]
  );

  const snap = useCallback(
    (v: number) => snapCoord(v, gridSize, snapToGrid),
    [gridSize, snapToGrid]
  );

  // Multi-waypoint & wire-to-wire T-junction drawing state (Select & Wire modes)
  const [wireSession, setWireSession] = useState<ActiveWireSession | null>(null);
  const wireSessionRef = useRef<ActiveWireSession | null>(null);
  wireSessionRef.current = wireSession;
  const [hoverPort, setHoverPort] = useState<WorldPort | null>(null);
  const [hoverWireTarget, setHoverWireTarget] = useState<WireSnapTarget | null>(null);
  const [wireCursor, setWireCursor] = useState<Point | null>(null);
  const wireDragOriginRef = useRef<Point | null>(null);

  // Ghost placement preview cursor, rotation & active grid-snap alignment crosshair
  const [ghostCursor, setGhostCursor] = useState<Point | null>(null);
  const [html5DragCursor, setHtml5DragCursor] = useState<Point | null>(null);
  const [placeRotation, setPlaceRotation] = useState(0);
  const [alignmentGuides, setAlignmentGuides] = useState(initialAlignmentGuides);
  const [snapGuide, setSnapGuide] = useState<Point | null>(null);

  // Panning state (Middle Mouse, Right Mouse, or Space+Left Drag)
  const panStateRef = useRef<{
    active: boolean;
    button: number;
    moved: boolean;
    startClient: Point;
    startPan: Point;
  }>({ active: false, button: 0, moved: false, startClient: { x: 0, y: 0 }, startPan: { x: 0, y: 0 } });
  const [isPanning, setIsPanning] = useState(false);
  const spaceHeldRef = useRef(false);

  // Component drag state (single & batch multi-selection)
  const dragStateRef = useRef<{
    active: boolean;
    startScene: Point;
    origPositions: Record<string, Point>;
    lastPositions: Record<string, Point>;
    moved: boolean;
  } | null>(null);

  const [internalSelectionMode, setInternalSelectionMode] = useState<SelectionShapeMode>('box');
  const effectiveSelectionMode: SelectionShapeMode =
    activeTool === 'lasso' ? 'lasso' : (selectionMode ?? internalSelectionMode);

  const handleSetSelectionMode = useCallback(
    (mode: SelectionShapeMode) => {
      setInternalSelectionMode(mode);
      onSelectionModeChange?.(mode);
      if (activeTool !== 'select' && onSelectTool) {
        onSelectTool('select');
      }
    },
    [activeTool, onSelectTool, onSelectionModeChange]
  );

  // Marquee / Lasso multi-selection drag state
  const marqueeRef = useRef<{
    active: boolean;
    mode: SelectionShapeMode;
    start: Point;
    current: Point;
    points: Point[];
    additive: boolean;
    pendingWireClick?: { connId: string; shiftKey: boolean } | null;
  } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null
  );
  const [lassoPoints, setLassoPoints] = useState<Point[] | null>(null);

  // Resize drag state
  const resizeStateRef = useRef<{
    active: boolean;
    compId: string;
    dir: HandleDir;
    rotation: number;
    startScene: Point;
    orig: { x: number; y: number; w: number; h: number };
    last: { x: number; y: number; w: number; h: number };
  } | null>(null);

  // Multi-selection group resize & rotation box state
  const groupResizeRef = useRef<{
    active: boolean;
    dir: GroupHandleDir;
    origBounds: MarqueeBounds;
    minScaleX: number;
    minScaleY: number;
    origComps: Record<string, ComponentGeometry>;
    lastComps: Record<string, ComponentGeometry>;
    anchor: Point;
    scaleX: number;
    scaleY: number;
  } | null>(null);
  const [groupScaleHud, setGroupScaleHud] = useState<{
    scaleX: number;
    scaleY: number;
    anchor: Point;
    bounds: MarqueeBounds;
  } | null>(null);

  const groupRotateRef = useRef<{
    active: boolean;
    pivot: Point;
    origBounds: MarqueeBounds;
    startClient: Point;
    startAngleRad: number;
    origComps: Record<string, ComponentGeometry>;
    lastComps: Record<string, ComponentGeometry>;
    lastSnappedDeg: number;
  } | null>(null);
  const [groupRotatePreview, setGroupRotatePreview] = useState<{
    rawDeg: number;
    snappedDeg: number;
    pivot: Point;
    origBounds: MarqueeBounds;
  } | null>(null);

  // Scope wire probe drag & snap state
  const probeDragRef = useRef<{ active: boolean; probeId: string } | null>(null);
  const [probeSnapPreview, setProbeSnapPreview] = useState<{
    probeId: string;
    target: WireSnapTarget;
  } | null>(null);

  // Manual wire bend-point handle drag state
  const wireBendDragRef = useRef<{
    active: boolean;
    connId: string;
    index: number;
    origWaypoints: Point[];
    lastWaypoints: Point[];
    moved: boolean;
  } | null>(null);

  const cancelWire = useCallback(() => {
    setWireSession(null);
    setWireCursor(null);
    setHoverPort(null);
    setHoverWireTarget(null);
    setSnapGuide(null);
    wireDragOriginRef.current = null;
  }, []);

  const popLastWaypointOrCancel = useCallback(() => {
    const cur = wireSessionRef.current;
    if (!cur) return;
    if (cur.waypoints.length > 0) {
      setWireSession((prev) =>
        prev ? { ...prev, waypoints: prev.waypoints.slice(0, -1) } : null
      );
    } else {
      cancelWire();
    }
  }, [cancelWire]);

  // Clear pending wire / ghost preview / marquee drag when switching modes
  useEffect(() => {
    cancelWire();
    marqueeRef.current = null;
    setMarqueeRect(null);
    setLassoPoints(null);
    if (activeTool !== 'place') {
      setGhostCursor(null);
      setPlaceRotation(0);
    }
  }, [activeTool, cancelWire]);

  useEffect(() => {
    setPlaceRotation(0);
  }, [activeSymbolId]);

  // Track Spacebar for convenient pan mode, Backspace to undo last bend, & Escape to cancel wire/placement
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const inFormField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.code === 'Space' && !inFormField) {
        e.preventDefault();
        spaceHeldRef.current = true;
      }
      if (e.key === 'Backspace' && !inFormField && wireSessionRef.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        popLastWaypointOrCancel();
        return;
      }
      if (
        !inFormField &&
        activeTool === 'place' &&
        activeSymbolId &&
        !externalDragSymbol &&
        (e.key === 'r' || e.key === 'R') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const delta = e.shiftKey ? 270 : 90;
        setPlaceRotation((prev) => (prev + delta) % 360);
        return;
      }
      if (e.key === 'Escape') {
        if (groupResizeRef.current?.active) {
          e.stopImmediatePropagation();
          const gr = groupResizeRef.current;
          groupResizeRef.current = null;
          setGroupScaleHud(null);
          onTransformCompsLive?.(gr.origComps);
          return;
        }
        if (groupRotateRef.current?.active) {
          e.stopImmediatePropagation();
          const rotSt = groupRotateRef.current;
          groupRotateRef.current = null;
          setGroupRotatePreview(null);
          onTransformCompsLive?.(rotSt.origComps);
          return;
        }
        if (wireBendDragRef.current?.active) {
          e.stopImmediatePropagation();
          const bd = wireBendDragRef.current;
          wireBendDragRef.current = null;
          setSnapGuide(null);
          onUpdateWireWaypointsLive?.(bd.connId, bd.origWaypoints);
          return;
        }
        if (marqueeRef.current?.active) {
          e.stopImmediatePropagation();
          marqueeRef.current = null;
          setMarqueeRect(null);
          setLassoPoints(null);
          return;
        }
        if (wireSessionRef.current) {
          e.stopImmediatePropagation();
          cancelWire();
        }
        setGhostCursor(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeldRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    activeSymbolId,
    activeTool,
    cancelWire,
    externalDragSymbol,
    onTransformCompsLive,
    onUpdateWireWaypointsLive,
    popLastWaypointOrCancel,
  ]);

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (contextMenuRef.current && contextMenuRef.current.contains(e.target as Node)) return;
      setContextMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setContextMenu(null);
      }
    };
    const onBlur = () => setContextMenu(null);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [contextMenu]);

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
      const maxDist = 20 / zoom;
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

  const resolvePortFromConnection = useCallback(
    (conn: CircuitConnection, avoidCompId?: string): WorldPort | null => {
      const candidates: Array<{ compId: string; portLabel: string }> = [
        { compId: conn.from_component, portLabel: conn.from_port },
        { compId: conn.to_component, portLabel: conn.to_port },
      ];
      const ordered = avoidCompId
        ? [
            ...candidates.filter((c) => c.compId !== avoidCompId),
            ...candidates.filter((c) => c.compId === avoidCompId),
          ]
        : candidates;

      for (const item of ordered) {
        const comp = components.find((c) => c.id === item.compId);
        if (!comp) continue;
        const found = findPortOnComponent(comp, item.portLabel);
        if (found) return found;
      }
      return null;
    },
    [components]
  );

  const startWireFromPort = useCallback((port: WorldPort, clientOrigin?: Point) => {
    setWireSession({
      startPort: port,
      startPos: port.pos,
      startSide: port.side,
      waypoints: [],
    });
    setWireCursor(port.pos);
    setHoverWireTarget(null);
    wireDragOriginRef.current = clientOrigin ?? null;
  }, []);

  const startWireFromConnection = useCallback(
    (target: WireSnapTarget, clientOrigin?: Point) => {
      const anchorPort = resolvePortFromConnection(target.conn);
      if (!anchorPort) return;
      setWireSession({
        startPort: anchorPort,
        startPos: target.pos,
        startSide: undefined,
        waypoints: [],
        fromJunction: target.pos,
        sourceConnId: target.conn.id,
      });
      setWireCursor(target.pos);
      setHoverWireTarget(null);
      wireDragOriginRef.current = clientOrigin ?? null;
    },
    [resolvePortFromConnection]
  );

  const completeWireToPort = useCallback(
    (session: ActiveWireSession, targetPort: WorldPort) => {
      if (targetPort.compId === session.startPort.compId) {
        if (session.waypoints.length === 0) {
          cancelWire();
        }
        return;
      }
      const options: WireRouteOptions | undefined =
        session.waypoints.length > 0 || session.fromJunction
          ? {
              waypoints: session.waypoints.length > 0 ? session.waypoints : undefined,
              fromJunction: session.fromJunction,
            }
          : undefined;
      onCreateWire(session.startPort, targetPort, options);
      cancelWire();
    },
    [cancelWire, onCreateWire]
  );

  const completeWireToConnection = useCallback(
    (session: ActiveWireSession, target: WireSnapTarget) => {
      if (session.sourceConnId === target.conn.id && session.waypoints.length === 0) {
        return;
      }
      const targetPort = resolvePortFromConnection(target.conn, session.startPort.compId);
      if (!targetPort || targetPort.compId === session.startPort.compId) {
        return;
      }
      onCreateWire(session.startPort, targetPort, {
        waypoints: session.waypoints.length > 0 ? session.waypoints : undefined,
        fromJunction: session.fromJunction,
        toJunction: target.pos,
      });
      cancelWire();
    },
    [cancelWire, onCreateWire, resolvePortFromConnection]
  );

  const appendWireWaypoint = useCallback(
    (scenePt: Point) => {
      const nextWp = snapPointToGrid(scenePt, gridSize, snapToGrid);
      setWireSession((prev) => {
        if (!prev) return null;
        const lastAnchor =
          prev.waypoints.length > 0 ? prev.waypoints[prev.waypoints.length - 1] : prev.startPos;
        if (Math.hypot(nextWp.x - lastAnchor.x, nextWp.y - lastAnchor.y) < 2) {
          return prev;
        }
        return {
          ...prev,
          waypoints: [...prev.waypoints, nextWp],
        };
      });
      setWireCursor(nextWp);
      wireDragOriginRef.current = null;
    },
    [gridSize, snapToGrid]
  );

  // Non-passive native wheel listener for smooth cursor-centered zoom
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
    setContextMenu(null);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceHeldRef.current)) {
      e.preventDefault();
      if (e.button === 2) {
        rightPanMovedRef.current = false;
      }
      panStateRef.current = {
        active: true,
        button: e.button,
        moved: false,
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
      onPlaceSymbol(activeSymbolId, scenePt, e.shiftKey, placeRotation);
      return;
    }

    if (activeTool === 'annotate') {
      onPlaceSymbol('text_label', scenePt, false, 0);
      return;
    }

    // Active multi-waypoint wiring: finish on port/wire, or lock clicked point as a new waypoint
    if (wireSession) {
      const nearestPort = findNearestPort(scenePt, wireSession.startPort.compId);
      if (nearestPort) {
        completeWireToPort(wireSession, nearestPort);
        return;
      }
      const nearestWire = findNearestPointOnConnections(
        scenePt,
        connections,
        14 / zoom,
        gridSize,
        snapToGrid,
        wireSession.waypoints.length === 0 ? wireSession.sourceConnId : undefined
      );
      if (nearestWire) {
        completeWireToConnection(wireSession, nearestWire);
        return;
      }
      appendWireWaypoint(scenePt);
      return;
    }

    // Wire tool mode: start from nearest port or tap off an existing wire
    if (activeTool === 'wire') {
      const nearestPort = findNearestPort(scenePt);
      if (nearestPort) {
        startWireFromPort(nearestPort, { x: e.clientX, y: e.clientY });
        return;
      }
      const nearestWire = findNearestPointOnConnections(
        scenePt,
        connections,
        14 / zoom,
        gridSize,
        snapToGrid
      );
      if (nearestWire) {
        startWireFromConnection(nearestWire, { x: e.clientX, y: e.clientY });
      }
      return;
    }

    const startSelectionDrag = (
      pointerEvt: React.PointerEvent,
      pt: Point,
      pendingWireClick: { connId: string; shiftKey: boolean } | null = null
    ) => {
      const dragMode: SelectionShapeMode =
        activeTool === 'lasso'
          ? 'lasso'
          : pointerEvt.altKey
            ? effectiveSelectionMode === 'lasso'
              ? 'box'
              : 'lasso'
            : effectiveSelectionMode;

      if (!pointerEvt.shiftKey && !pendingWireClick) {
        applySelection([], [], []);
      }

      try {
        (svgRef.current ?? (pointerEvt.currentTarget as Element)).setPointerCapture(
          pointerEvt.pointerId
        );
      } catch {
        // Ignore capture errors in synthetic test environments
      }

      marqueeRef.current = {
        active: true,
        mode: dragMode,
        start: pt,
        current: pt,
        points: [pt],
        additive: pointerEvt.shiftKey,
        pendingWireClick,
      };
      if (dragMode === 'lasso') {
        setMarqueeRect(null);
        setLassoPoints([pt]);
      } else {
        setLassoPoints(null);
        setMarqueeRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      }
    };

    // Clicked empty canvas in Select / Lasso mode -> deselect (unless Shift additive) and start box or lasso
    if (activeTool === 'select' || activeTool === 'lasso') {
      startSelectionDrag(e, scenePt);
    } else if (!e.shiftKey) {
      applySelection([], [], []);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const scenePt = clientToScene(e.clientX, e.clientY);
    onCursorMove({ x: Math.round(scenePt.x), y: Math.round(scenePt.y) });

    if (activeTool === 'place' && activeSymbolId) {
      setGhostCursor(scenePt);
    }

    if (panStateRef.current.active) {
      const dx = e.clientX - panStateRef.current.startClient.x;
      const dy = e.clientY - panStateRef.current.startClient.y;
      if (Math.hypot(dx, dy) > 4) {
        panStateRef.current.moved = true;
        setContextMenu(null);
        if (panStateRef.current.button === 2) {
          rightPanMovedRef.current = true;
          suppressRightPanContextUntilRef.current = Date.now() + 500;
        }
      }
      onPanChange({
        x: panStateRef.current.startPan.x + dx,
        y: panStateRef.current.startPan.y + dy,
      });
      return;
    }

    if (probeDragRef.current?.active) {
      const { probeId } = probeDragRef.current;
      const target = findNearestPointOnConnections(
        scenePt,
        connections,
        28 / zoom,
        gridSize,
        false
      );
      setProbeSnapPreview(target ? { probeId, target } : null);

      let suggestedMetric: ScopeProbeMetric | undefined;
      if (target) {
        const cState = simSnapshot?.connectionStates[target.conn.id];
        if (cState?.domain === 'fluid') {
          suggestedMetric = 'pressure';
        } else if (cState?.domain === 'electrical' || cState?.domain === 'digital') {
          suggestedMetric = 'voltage';
        } else {
          const fc = components.find((c) => c.id === target.conn.from_component);
          const dom = fc ? SYMBOL_MAP[fc.type]?.domain : undefined;
          suggestedMetric = dom === 'electrical' || dom === 'digital' ? 'voltage' : 'pressure';
        }
      }

      const pos = target ? target.pos : scenePt;
      onMoveProbeLive?.(probeId, pos.x, pos.y, target ? target.conn.id : null, suggestedMetric);
      return;
    }

    if (marqueeRef.current?.active) {
      const m = marqueeRef.current;
      m.current = scenePt;
      if (m.pendingWireClick && Math.hypot(scenePt.x - m.start.x, scenePt.y - m.start.y) > 4) {
        m.pendingWireClick = null;
        if (!m.additive) {
          applySelection([], [], []);
        }
      }
      if (m.mode === 'lasso') {
        const lastPt = m.points[m.points.length - 1];
        const minSpacing = Math.max(2.5, 3.5 / zoom);
        if (!lastPt || Math.hypot(scenePt.x - lastPt.x, scenePt.y - lastPt.y) >= minSpacing) {
          m.points.push(scenePt);
          setLassoPoints([...m.points]);
        } else {
          setLassoPoints([...m.points, scenePt]);
        }
      } else {
        const x = Math.min(m.start.x, scenePt.x);
        const y = Math.min(m.start.y, scenePt.y);
        const w = Math.abs(scenePt.x - m.start.x);
        const h = Math.abs(scenePt.y - m.start.y);
        setMarqueeRect({ x, y, w, h });
      }
      return;
    }

    if (dragStateRef.current?.active) {
      const st = dragStateRef.current;
      const rawDx = scenePt.x - st.startScene.x;
      const rawDy = scenePt.y - st.startScene.y;
      const ids = Object.keys(st.origPositions);
      const snapRes = computeComponentDragSnap(
        components,
        ids,
        st.origPositions,
        rawDx,
        rawDy,
        {
          gridSize,
          snapToGrid,
          threshold: Math.max(6, Math.min(16, 10 / zoom)),
          disableSnap: e.altKey,
        }
      );

      let changed = false;
      const nextPositions: Record<string, Point> = {};
      for (const id of ids) {
        const orig = st.origPositions[id];
        const nx = Math.round((orig.x + snapRes.dx) * 10) / 10;
        const ny = Math.round((orig.y + snapRes.dy) * 10) / 10;
        nextPositions[id] = { x: nx, y: ny };
        if (st.lastPositions[id]?.x !== nx || st.lastPositions[id]?.y !== ny) {
          changed = true;
        }
      }
      setAlignmentGuides(snapRes.guides);
      if (snapToGrid && !e.altKey && snapRes.guides.length === 0 && ids.length > 0) {
        setSnapGuide(nextPositions[ids[0]]);
      } else {
        setSnapGuide(null);
      }
      if (changed) {
        st.lastPositions = nextPositions;
        st.moved = true;
        annotationPointerMovedRef.current = true;
        if (ids.length === 1) {
          const id = ids[0];
          onMoveCompLive(id, nextPositions[id].x, nextPositions[id].y);
        } else if (onMoveCompsLive) {
          onMoveCompsLive(nextPositions);
        } else {
          for (const id of ids) {
            onMoveCompLive(id, nextPositions[id].x, nextPositions[id].y);
          }
        }
      }
      return;
    }

    if (groupResizeRef.current?.active) {
      const gr = groupResizeRef.current;
      const targetPt =
        snapToGrid && !e.altKey ? { x: snap(scenePt.x), y: snap(scenePt.y) } : scenePt;
      const isCorner =
        (gr.dir.includes('e') || gr.dir.includes('w')) &&
        (gr.dir.includes('n') || gr.dir.includes('s'));
      const uniform = isCorner ? !e.shiftKey : e.shiftKey;
      const res = computeGroupScaleFromDrag(gr.origBounds, gr.dir, targetPt, {
        uniform,
        minScaleX: gr.minScaleX,
        minScaleY: gr.minScaleY,
        maxScale: 4,
      });
      const nextComps = scaleComponentGroup(gr.origComps, res.anchor, res.scaleX, res.scaleY);
      gr.anchor = res.anchor;
      gr.scaleX = res.scaleX;
      gr.scaleY = res.scaleY;
      gr.lastComps = nextComps;
      setGroupScaleHud({
        scaleX: res.scaleX,
        scaleY: res.scaleY,
        anchor: res.anchor,
        bounds: res.nextBounds,
      });
      if (onTransformCompsLive) {
        onTransformCompsLive(nextComps);
      } else {
        for (const [id, t] of Object.entries(nextComps)) {
          onResizeCompLive(id, t.x, t.y, t.width, t.height);
        }
      }
      return;
    }

    if (groupRotateRef.current?.active) {
      const rotSt = groupRotateRef.current;
      const curAngleRad = Math.atan2(scenePt.y - rotSt.pivot.y, scenePt.x - rotSt.pivot.x);
      let rawDeg = ((curAngleRad - rotSt.startAngleRad) * 180) / Math.PI;
      while (rawDeg > 180) rawDeg -= 360;
      while (rawDeg < -180) rawDeg += 360;
      const snappedRaw = Math.round(rawDeg / 90) * 90;
      const snappedDeg = snappedRaw === 0 ? 0 : snappedRaw;
      setGroupRotatePreview({
        rawDeg,
        snappedDeg,
        pivot: rotSt.pivot,
        origBounds: rotSt.origBounds,
      });
      if (snappedDeg !== rotSt.lastSnappedDeg) {
        rotSt.lastSnappedDeg = snappedDeg;
        const nextComps = rotateComponentGroup(rotSt.origComps, rotSt.pivot, snappedDeg);
        rotSt.lastComps = nextComps;
        onTransformCompsLive?.(nextComps);
      }
      return;
    }

    if (resizeStateRef.current?.active) {
      const rs = resizeStateRef.current;
      const dxWorld = scenePt.x - rs.startScene.x;
      const dyWorld = scenePt.y - rs.startScene.y;
      const rotRad = (rs.rotation * Math.PI) / 180;
      const cosR = Math.cos(rotRad);
      const sinR = Math.sin(rotRad);
      // Project world delta into component-local axes (rotate by -rotation)
      const dx = dxWorld * cosR + dyWorld * sinR;
      const dy = -dxWorld * sinR + dyWorld * cosR;
      const minSize = 40;
      let w = rs.orig.w;
      let h = rs.orig.h;

      if (rs.dir.includes('e')) {
        w = Math.max(minSize, snap(rs.orig.w + dx));
      } else if (rs.dir.includes('w')) {
        w = Math.max(minSize, snap(rs.orig.w - dx));
      }
      if (rs.dir.includes('s')) {
        h = Math.max(minSize, snap(rs.orig.h + dy));
      } else if (rs.dir.includes('n')) {
        h = Math.max(minSize, snap(rs.orig.h - dy));
      }

      // Keep opposite corner pinned in world space regardless of rotation
      const localShiftX = rs.dir.includes('e')
        ? (w - rs.orig.w) / 2
        : rs.dir.includes('w')
          ? -(w - rs.orig.w) / 2
          : 0;
      const localShiftY = rs.dir.includes('s')
        ? (h - rs.orig.h) / 2
        : rs.dir.includes('n')
          ? -(h - rs.orig.h) / 2
          : 0;
      const cx0 = rs.orig.x + rs.orig.w / 2;
      const cy0 = rs.orig.y + rs.orig.h / 2;
      const cx1 = cx0 + localShiftX * cosR - localShiftY * sinR;
      const cy1 = cy0 + localShiftX * sinR + localShiftY * cosR;
      const x = Math.round(cx1 - w / 2);
      const y = Math.round(cy1 - h / 2);

      if (x !== rs.last.x || y !== rs.last.y || w !== rs.last.w || h !== rs.last.h) {
        rs.last = { x, y, w, h };
        onResizeCompLive(rs.compId, x, y, w, h);
      }
      return;
    }

    if (wireBendDragRef.current?.active) {
      const bd = wireBendDragRef.current;
      const nextPt =
        snapToGrid && !e.altKey
          ? snapPointToGrid(scenePt, gridSize, true)
          : { x: Math.round(scenePt.x), y: Math.round(scenePt.y) };
      const prevPt = bd.lastWaypoints[bd.index];
      setSnapGuide(snapToGrid && !e.altKey ? nextPt : null);
      if (!prevPt || prevPt.x !== nextPt.x || prevPt.y !== nextPt.y) {
        const updated = bd.lastWaypoints.map((wp, idx) =>
          idx === bd.index ? nextPt : wp
        );
        bd.lastWaypoints = updated;
        bd.moved = true;
        onUpdateWireWaypointsLive?.(bd.connId, updated);
      }
      return;
    }

    // Live port highlighting, wire T-junction magnetic snapping & grid-snapped preview
    if (activeTool === 'wire' || activeTool === 'select' || wireSession) {
      const nearestPort = findNearestPort(scenePt, wireSession?.startPort.compId);
      setHoverPort(nearestPort);

      if (wireSession || activeTool === 'wire') {
        const nearestWire = nearestPort
          ? null
          : findNearestPointOnConnections(
              scenePt,
              connections,
              14 / zoom,
              gridSize,
              snapToGrid,
              wireSession && wireSession.waypoints.length === 0
                ? wireSession.sourceConnId
                : undefined
            );
        setHoverWireTarget(nearestWire);

        if (wireSession) {
          const nextCursor =
            nearestPort?.pos ??
            nearestWire?.pos ??
            snapPointToGrid(scenePt, gridSize, snapToGrid);
          setWireCursor(nextCursor);
          setSnapGuide(!nearestPort && snapToGrid ? nextCursor : null);
        }
      } else {
        setHoverWireTarget(null);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (panStateRef.current.active) {
      const wasRightClickTap =
        panStateRef.current.button === 2 && !panStateRef.current.moved;
      if (panStateRef.current.button === 2 && panStateRef.current.moved) {
        rightPanMovedRef.current = true;
        suppressRightPanContextUntilRef.current = Date.now() + 500;
      }
      panStateRef.current.active = false;
      setIsPanning(false);
      if (wasRightClickTap && wireSession) {
        popLastWaypointOrCancel();
        return;
      }
    }

    // Support drag-to-wire: dragging > 6px and releasing directly on a target port or wire completes immediately
    if (wireDragOriginRef.current && wireSession) {
      const origin = wireDragOriginRef.current;
      wireDragOriginRef.current = null;
      const dragDist = Math.hypot(e.clientX - origin.x, e.clientY - origin.y);
      if (dragDist > 6) {
        const scenePt = clientToScene(e.clientX, e.clientY);
        const targetPort = findNearestPort(scenePt, wireSession.startPort.compId);
        if (targetPort && targetPort.compId !== wireSession.startPort.compId) {
          completeWireToPort(wireSession, targetPort);
          return;
        }
        const targetWire = findNearestPointOnConnections(
          scenePt,
          connections,
          14 / zoom,
          gridSize,
          snapToGrid,
          wireSession.waypoints.length === 0 ? wireSession.sourceConnId : undefined
        );
        if (targetWire) {
          completeWireToConnection(wireSession, targetWire);
          return;
        }
      }
    }

    if (marqueeRef.current?.active) {
      const m = marqueeRef.current;
      marqueeRef.current = null;
      setMarqueeRect(null);
      setLassoPoints(null);

      const handleWireClickFallback = (wireClick: { connId: string; shiftKey: boolean }) => {
        if (wireClick.shiftKey) {
          const exists = activeConnSet.has(wireClick.connId);
          const nextConnIds = exists
            ? activeConnIds.filter((id) => id !== wireClick.connId)
            : [...activeConnIds, wireClick.connId];
          const nextSegments = exists
            ? selectedWireSegments.filter((s) => s.connId !== wireClick.connId)
            : selectedWireSegments;
          applySelection(activeCompIds, nextConnIds, nextSegments);
        } else {
          applySelection([], [wireClick.connId], []);
        }
      };

      if (m.mode === 'lasso') {
        const poly = [...m.points];
        const tail = poly[poly.length - 1];
        if (!tail || Math.hypot(m.current.x - tail.x, m.current.y - tail.y) > 0.5) {
          poly.push(m.current);
        }
        const polyBounds = computePolygonBounds(poly);
        const hasSpan =
          polyBounds !== null &&
          (polyBounds.maxX - polyBounds.minX > 4 || polyBounds.maxY - polyBounds.minY > 4);

        if (hasSpan && poly.length >= 3) {
          const hit = computeLassoSelection(poly, components, connections);
          if (m.additive) {
            const merged = mergeMarqueeSelection(
              activeCompIds,
              activeConnIds,
              selectedWireSegments,
              hit
            );
            applySelection(merged.compIds, merged.connIds, merged.wireSegments);
          } else {
            applySelection(hit.compIds, hit.connIds, hit.wireSegments);
          }
        } else if (m.pendingWireClick) {
          handleWireClickFallback(m.pendingWireClick);
        } else if (!m.additive) {
          applySelection([], [], []);
        }
      } else {
        const box = normalizeMarqueeBox(m.start, m.current);
        if (box.maxX - box.minX > 4 || box.maxY - box.minY > 4) {
          const hit = computeMarqueeSelection(box, components, connections);
          if (m.additive) {
            const merged = mergeMarqueeSelection(
              activeCompIds,
              activeConnIds,
              selectedWireSegments,
              hit
            );
            applySelection(merged.compIds, merged.connIds, merged.wireSegments);
          } else {
            applySelection(hit.compIds, hit.connIds, hit.wireSegments);
          }
        } else if (m.pendingWireClick) {
          handleWireClickFallback(m.pendingWireClick);
        } else if (!m.additive) {
          applySelection([], [], []);
        }
      }
    }
    if (dragStateRef.current?.active) {
      const st = dragStateRef.current;
      dragStateRef.current = null;
      setAlignmentGuides([]);
      setSnapGuide(null);
      if (st.moved) {
        const ids = Object.keys(st.origPositions);
        if (ids.length === 1) {
          const id = ids[0];
          const orig = st.origPositions[id];
          const last = st.lastPositions[id];
          if (last.x !== orig.x || last.y !== orig.y) {
            onCommitMove(id, orig.x, orig.y, last.x, last.y);
          }
        } else if (onCommitMoves) {
          onCommitMoves(st.origPositions, st.lastPositions);
        } else {
          for (const id of ids) {
            const orig = st.origPositions[id];
            const last = st.lastPositions[id];
            if (last.x !== orig.x || last.y !== orig.y) {
              onCommitMove(id, orig.x, orig.y, last.x, last.y);
            }
          }
        }
      }
    }
    if (probeDragRef.current?.active) {
      probeDragRef.current = null;
      setProbeSnapPreview(null);
      return;
    }
    if (groupResizeRef.current?.active) {
      const gr = groupResizeRef.current;
      groupResizeRef.current = null;
      setGroupScaleHud(null);
      try {
        svgRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors in synthetic environments
      }
      if (Math.abs(gr.scaleX - 1) > 0.001 || Math.abs(gr.scaleY - 1) > 0.001) {
        const { anchor, scaleX, scaleY } = gr;
        const label =
          Math.abs(scaleX - scaleY) < 0.01
            ? `${scaleX.toFixed(2)}×`
            : `${scaleX.toFixed(2)}× × ${scaleY.toFixed(2)}×`;
        const count = Object.keys(gr.origComps).length;
        if (onCommitCompsTransform) {
          onCommitCompsTransform(gr.origComps, gr.lastComps, {
            statusMessage: `Scaled ${count} components (${label})`,
            mapWirePoint: (p) => ({
              x: anchor.x + (p.x - anchor.x) * scaleX,
              y: anchor.y + (p.y - anchor.y) * scaleY,
            }),
          });
        }
      }
      return;
    }
    if (groupRotateRef.current?.active) {
      const rotSt = groupRotateRef.current;
      groupRotateRef.current = null;
      setGroupRotatePreview(null);
      try {
        svgRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors in synthetic environments
      }
      const movedDist = Math.hypot(
        e.clientX - rotSt.startClient.x,
        e.clientY - rotSt.startClient.y
      );
      let finalDeg = rotSt.lastSnappedDeg;
      let finalComps = rotSt.lastComps;
      if (movedDist <= 4) {
        finalDeg = e.shiftKey ? -90 : 90;
        finalComps = rotateComponentGroup(rotSt.origComps, rotSt.pivot, finalDeg);
      }
      if (finalDeg !== 0) {
        const rad = (finalDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const { pivot } = rotSt;
        const count = Object.keys(rotSt.origComps).length;
        const normDeg = ((finalDeg % 360) + 360) % 360;
        const degLabel =
          normDeg === 270 ? '90° CCW' : normDeg === 180 ? '180°' : '90° CW';
        if (onCommitCompsTransform) {
          onCommitCompsTransform(rotSt.origComps, finalComps, {
            statusMessage: `Rotated group of ${count} components ${degLabel}`,
            mapWirePoint: (p) => {
              const dx = p.x - pivot.x;
              const dy = p.y - pivot.y;
              return {
                x: pivot.x + dx * cos - dy * sin,
                y: pivot.y + dx * sin + dy * cos,
              };
            },
          });
        } else {
          onTransformCompsLive?.(finalComps);
        }
      }
      return;
    }
    if (wireBendDragRef.current?.active) {
      const bd = wireBendDragRef.current;
      wireBendDragRef.current = null;
      setSnapGuide(null);
      try {
        svgRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors in synthetic environments
      }
      if (bd.moved) {
        onCommitWireWaypoints?.(
          bd.connId,
          bd.origWaypoints,
          bd.lastWaypoints,
          `Adjusted wire bend point #${bd.index + 1}`
        );
      }
      return;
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
    setContextMenu(null);
    if (e.button === 1 || e.button === 2 || spaceHeldRef.current) return;
    e.stopPropagation();
    if (comp.type === 'text_label' || comp.type === 'sticky_note') {
      annotationPointerMovedRef.current = false;
    }

    if (spiceProbeMode && activeTool === 'select' && onSpiceProbeComp) {
      onSpiceProbeComp(comp.id);
      return;
    }

    if (activeTool === 'delete') {
      onDeleteComp(comp.id);
      return;
    }

    if (activeTool === 'toggle') {
      // Actuation is a single-pointer action. Prevent the browser's native
      // double-click gesture from turning two clicks into a second toggle.
      e.preventDefault();
      if (isActuatable(comp.type)) {
        onToggleActuation(comp.id);
      } else {
        onStatus?.(`${comp.name} cannot be manually actuated`);
      }
      onSelectComp(comp.id);
      return;
    }

    if (activeTool === 'wire' || wireSession) {
      const scenePt = clientToScene(e.clientX, e.clientY);
      const nearestPort = findNearestPort(scenePt, wireSession?.startPort.compId);
      if (nearestPort) {
        if (!wireSession) {
          startWireFromPort(nearestPort, { x: e.clientX, y: e.clientY });
        } else {
          completeWireToPort(wireSession, nearestPort);
        }
        return;
      }
      if (wireSession) {
        const nearestWire = findNearestPointOnConnections(
          scenePt,
          connections,
          14 / zoom,
          gridSize,
          snapToGrid,
          wireSession.waypoints.length === 0 ? wireSession.sourceConnId : undefined
        );
        if (nearestWire) {
          completeWireToConnection(wireSession, nearestWire);
        } else {
          appendWireWaypoint(scenePt);
        }
      }
      return;
    }

    if (activeTool === 'lasso') {
      const scenePt = clientToScene(e.clientX, e.clientY);
      if (!e.shiftKey) {
        applySelection([], [], []);
      }
      try {
        svgRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors in synthetic test environments
      }
      marqueeRef.current = {
        active: true,
        mode: 'lasso',
        start: scenePt,
        current: scenePt,
        points: [scenePt],
        additive: e.shiftKey,
        pendingWireClick: null,
      };
      setMarqueeRect(null);
      setLassoPoints([scenePt]);
      return;
    }

    if (activeTool === 'select') {
      const alreadyInMulti = activeCompIds.includes(comp.id);
      let nextActiveCompIds: string[];
      if (e.shiftKey) {
        nextActiveCompIds = alreadyInMulti
          ? activeCompIds.filter((id) => id !== comp.id)
          : [...activeCompIds, comp.id];
        applySelection(nextActiveCompIds, activeConnIds, selectedWireSegments);
      } else if (alreadyInMulti && (activeCompIds.length > 1 || activeConnIds.length > 0)) {
        nextActiveCompIds = activeCompIds;
      } else {
        nextActiveCompIds = [comp.id];
        applySelection([comp.id], [], []);
      }

      if (nextActiveCompIds.length === 0) return;

      const scenePt = clientToScene(e.clientX, e.clientY);
      const origPositions: Record<string, Point> = {};
      const lastPositions: Record<string, Point> = {};
      for (const id of nextActiveCompIds) {
        const target = components.find((c) => c.id === id);
        if (target) {
          origPositions[id] = { x: target.x, y: target.y };
          lastPositions[id] = { x: target.x, y: target.y };
        }
      }
      dragStateRef.current = {
        active: true,
        startScene: scenePt,
        origPositions,
        lastPositions,
        moved: false,
      };
    }
  };

  const handleComponentDoubleClick = (e: React.MouseEvent, comp: CircuitComponent) => {
    e.stopPropagation();
    if (comp.type === 'text_label' || comp.type === 'sticky_note') {
      e.preventDefault();
      if (editingAnnotationId !== comp.id) {
        setAnnotationDraft(String(comp.properties.text ?? ''));
        setEditingAnnotationId(comp.id);
      }
    } else if (MCU_TYPES.has(comp.type) && onOpenMcuIde) {
      onOpenMcuIde(comp.id);
    } else if (comp.type === 'plc_8i8o' && onOpenPlcEditor) {
      onOpenPlcEditor(comp.id);
    } else if (
      (METER_TYPES.has(comp.type) || GAUGE_TYPES.has(comp.type) || comp.type === 'flow_meter') &&
      onOpenInstrumentGraph
    ) {
      onOpenInstrumentGraph(comp.id);
    }
  };

  const handlePortPointerDown = (e: React.PointerEvent, port: WorldPort) => {
    if (e.button !== 0 || spaceHeldRef.current) return;
    e.stopPropagation();

    if (spiceProbeMode && activeTool === 'select' && onSpiceProbePort) {
      onSpiceProbePort(port.compId, port.label);
      return;
    }

    if (activeTool === 'wire' || activeTool === 'select') {
      if (!wireSession) {
        startWireFromPort(port, { x: e.clientX, y: e.clientY });
      } else {
        completeWireToPort(wireSession, port);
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
      rotation: comp.rotation || 0,
      startScene: scenePt,
      orig,
      last: { ...orig },
    };
  };

  const handleGroupResizePointerDown = (
    e: React.PointerEvent,
    dir: GroupHandleDir,
    bounds: MarqueeBounds,
    groupComps: CircuitComponent[]
  ) => {
    if (e.button !== 0 || groupComps.length < 2) return;
    e.stopPropagation();
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors in synthetic test environments
    }
    const origComps: Record<string, ComponentGeometry> = {};
    for (const c of groupComps) {
      origComps[c.id] = {
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
        rotation: c.rotation || 0,
      };
    }
    const { minScaleX, minScaleY } = computeGroupMinScale(groupComps);
    groupResizeRef.current = {
      active: true,
      dir,
      origBounds: { ...bounds },
      minScaleX,
      minScaleY,
      origComps,
      lastComps: origComps,
      anchor: {
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2,
      },
      scaleX: 1,
      scaleY: 1,
    };
    setGroupScaleHud({
      scaleX: 1,
      scaleY: 1,
      anchor: {
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2,
      },
      bounds,
    });
  };

  const handleGroupRotatePointerDown = (
    e: React.PointerEvent,
    bounds: MarqueeBounds,
    groupComps: CircuitComponent[]
  ) => {
    if (e.button !== 0 || groupComps.length < 2) return;
    e.stopPropagation();
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors in synthetic test environments
    }
    const pivot = {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    };
    const scenePt = clientToScene(e.clientX, e.clientY);
    const startAngleRad = Math.atan2(scenePt.y - pivot.y, scenePt.x - pivot.x);
    const origComps: Record<string, ComponentGeometry> = {};
    for (const c of groupComps) {
      origComps[c.id] = {
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
        rotation: c.rotation || 0,
      };
    }
    groupRotateRef.current = {
      active: true,
      pivot,
      origBounds: { ...bounds },
      startClient: { x: e.clientX, y: e.clientY },
      startAngleRad,
      origComps,
      lastComps: origComps,
      lastSnappedDeg: 0,
    };
    setGroupRotatePreview({
      rawDeg: 0,
      snappedDeg: 0,
      pivot,
      origBounds: bounds,
    });
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const scenePt = clientToScene(e.clientX, e.clientY);
    setHtml5DragCursor(scenePt);
    onCursorMove({ x: Math.round(scenePt.x), y: Math.round(scenePt.y) });
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setHtml5DragCursor(null);
    }
  };

  const openContextMenuAt = useCallback(
    (
      clientX: number,
      clientY: number,
      targetCompIds: string[],
      targetConnIds: string[],
      primaryCompId: string | null,
      scenePt?: Point
    ) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuW = 236;
      const menuH = targetCompIds.length > 0 ? 270 : targetConnIds.length > 0 ? 185 : 120;
      const rawX = clientX - rect.left;
      const rawY = clientY - rect.top;
      const x = Math.max(8, Math.min(rawX, Math.max(8, rect.width - menuW - 8)));
      const y = Math.max(8, Math.min(rawY, Math.max(8, rect.height - menuH - 8)));
      setContextMenu({ x, y, targetCompIds, targetConnIds, primaryCompId, scenePt });
    },
    []
  );

  const handleComponentContextMenu = useCallback(
    (e: React.MouseEvent, comp: CircuitComponent) => {
      e.preventDefault();
      e.stopPropagation();
      if (
        rightPanMovedRef.current ||
        Date.now() < suppressRightPanContextUntilRef.current
      ) {
        rightPanMovedRef.current = false;
        e.preventDefault();
        return;
      }
      if (wireSession) return;
      const inCurrentSelection = activeCompIds.includes(comp.id);
      const targetCompIds =
        inCurrentSelection && activeCompIds.length > 0 ? activeCompIds : [comp.id];
      const targetConnIds = inCurrentSelection ? activeConnIds : [];
      if (!inCurrentSelection) {
        applySelection([comp.id], [], []);
      }
      openContextMenuAt(e.clientX, e.clientY, targetCompIds, targetConnIds, comp.id);
    },
    [wireSession, activeCompIds, activeConnIds, applySelection, openContextMenuAt]
  );

  const handleWireContextMenu = useCallback(
    (e: React.MouseEvent, conn: CircuitConnection) => {
      e.preventDefault();
      e.stopPropagation();
      if (
        rightPanMovedRef.current ||
        Date.now() < suppressRightPanContextUntilRef.current
      ) {
        rightPanMovedRef.current = false;
        e.preventDefault();
        return;
      }
      if (wireSession) return;
      const inCurrentSelection = activeConnIds.includes(conn.id);
      const targetCompIds = inCurrentSelection ? activeCompIds : [];
      const targetConnIds =
        inCurrentSelection && activeConnIds.length > 0 ? activeConnIds : [conn.id];
      if (!inCurrentSelection) {
        applySelection([], [conn.id], []);
      }
      const scenePt = clientToScene(e.clientX, e.clientY);
      openContextMenuAt(
        e.clientX,
        e.clientY,
        targetCompIds,
        targetConnIds,
        targetCompIds[0] ?? null,
        scenePt
      );
    },
    [wireSession, activeCompIds, activeConnIds, applySelection, clientToScene, openContextMenuAt]
  );

  const handleCanvasContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      if (
        rightPanMovedRef.current ||
        Date.now() < suppressRightPanContextUntilRef.current
      ) {
        rightPanMovedRef.current = false;
        e.preventDefault();
        return;
      }
      if (wireSession) return;
      openContextMenuAt(
        e.clientX,
        e.clientY,
        activeCompIds,
        activeConnIds,
        selectedCompId ?? activeCompIds[0] ?? null
      );
    },
    [wireSession, activeCompIds, activeConnIds, selectedCompId, openContextMenuAt]
  );

  const handleAddWireBendAtPoint = useCallback(
    (conn: CircuitConnection, scenePt: Point) => {
      const res = insertWireBendPoint(conn, scenePt, gridSize, snapToGrid);
      if (!res) return;
      const origWaypoints = conn.waypoints?.length
        ? conn.waypoints.map((p) => ({ ...p }))
        : undefined;
      applySelection([], [conn.id], []);
      onCommitWireWaypoints?.(
        conn.id,
        origWaypoints,
        res.waypoints,
        `Added bend point on wire ${conn.from_port} → ${conn.to_port}`
      );
    },
    [applySelection, gridSize, onCommitWireWaypoints, snapToGrid]
  );

  const handleRemoveWireBend = useCallback(
    (conn: CircuitConnection, index: number) => {
      if (!conn.waypoints || conn.waypoints.length === 0) return;
      const origWaypoints = conn.waypoints.map((p) => ({ ...p }));
      const nextWaypoints = removeWireBendPoint(conn.waypoints, index);
      onCommitWireWaypoints?.(
        conn.id,
        origWaypoints,
        nextWaypoints,
        nextWaypoints ? 'Removed wire bend point' : 'Reset wire to automatic routing'
      );
    },
    [onCommitWireWaypoints]
  );

  const handleResetWireBends = useCallback(
    (conn: CircuitConnection) => {
      if (!conn.waypoints || conn.waypoints.length === 0) return;
      const origWaypoints = conn.waypoints.map((p) => ({ ...p }));
      onCommitWireWaypoints?.(
        conn.id,
        origWaypoints,
        undefined,
        'Reset wire to automatic routing'
      );
    },
    [onCommitWireWaypoints]
  );

  const handleWireDoubleClick = useCallback(
    (e: React.MouseEvent, conn: CircuitConnection) => {
      e.stopPropagation();
      if (wireSession || (activeTool !== 'select' && activeTool !== 'wire')) return;
      const scenePt = clientToScene(e.clientX, e.clientY);
      handleAddWireBendAtPoint(conn, scenePt);
    },
    [activeTool, clientToScene, handleAddWireBendAtPoint, wireSession]
  );

  const rotateTargetComps = useCallback(
    (ids: string[], deltaDeg: number) => {
      if (ids.length === 0) return;
      if (ids.length > 1 && onRotateComps) {
        onRotateComps(ids, deltaDeg);
      } else if (ids.length === 1 && onRotateComp) {
        onRotateComp(ids[0], deltaDeg);
      } else if (onRotateComp) {
        for (const id of ids) {
          onRotateComp(id, deltaDeg);
        }
      }
    },
    [onRotateComp, onRotateComps]
  );

  const autoLayoutTargetComps = useCallback(
    (ids: string[]) => {
      if (ids.length < 2) return;
      if (onAutoLayoutComps) {
        onAutoLayoutComps(ids);
        return;
      }
      if (!onCommitMoves) return;
      const res = autoLayoutSelectedComponents(components, connections, ids, {
        gridSize,
        snapToGrid,
      });
      if (res.movedCount === 0) return;
      const origPositions: Record<string, Point> = {};
      for (const comp of components) {
        if (comp.id in res.positions) {
          origPositions[comp.id] = { x: comp.x, y: comp.y };
        }
      }
      onCommitMoves(origPositions, res.positions);
    },
    [components, connections, gridSize, onAutoLayoutComps, onCommitMoves, snapToGrid]
  );

  const alignTargetComps = useCallback(
    (ids: string[], alignment: ComponentAlignment) => {
      if (ids.length < 2) return;
      const idSet = new Set(ids);
      const targets = components.filter((c) => idSet.has(c.id));
      if (targets.length < 2) return;
      const res = alignComponentGroup(targets, alignment);
      if (res.movedCount === 0) return;

      const labelMap: Record<ComponentAlignment, string> = {
        left: 'Left',
        center: 'Center',
        right: 'Right',
        top: 'Top',
        bottom: 'Bottom',
      };

      if (onCommitCompsTransform) {
        onCommitCompsTransform(res.origTransforms, res.nextTransforms, {
          statusMessage: `Aligned ${targets.length} components (${labelMap[alignment]})`,
        });
      } else if (onCommitMoves) {
        onCommitMoves(res.origPositions, res.nextPositions);
      } else {
        for (const comp of targets) {
          const nextPos = res.nextPositions[comp.id];
          if (nextPos && (nextPos.x !== comp.x || nextPos.y !== comp.y)) {
            onMoveCompLive(comp.id, nextPos.x, nextPos.y);
            onCommitMove(comp.id, comp.x, comp.y, nextPos.x, nextPos.y);
          }
        }
      }
    },
    [components, onCommitCompsTransform, onCommitMoves, onMoveCompLive, onCommitMove]
  );

  const deleteTargetSelection = useCallback(
    (compIds: string[], connIds: string[]) => {
      if (compIds.length === 0 && connIds.length === 0) return;
      if (onDeleteSelection) {
        onDeleteSelection(compIds, connIds);
        return;
      }
      if (compIds.length > 1 && onDeleteComps) {
        onDeleteComps(compIds);
      } else {
        for (const id of compIds) {
          onDeleteComp(id);
        }
      }
      if (connIds.length > 1 && onDeleteConns) {
        onDeleteConns(connIds);
      } else {
        for (const id of connIds) {
          onDeleteConn(id);
        }
      }
    },
    [onDeleteSelection, onDeleteComps, onDeleteComp, onDeleteConns, onDeleteConn]
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setHtml5DragCursor(null);
    const symId =
      e.dataTransfer.getData('application/x-fluidsim-symbol') ||
      e.dataTransfer.getData('text/plain');
    if (!symId) return;
    const scenePt = clientToScene(e.clientX, e.clientY);
    onPlaceSymbol(symId, scenePt, false, placeRotation);
  };

  const wireCommittedPoints = useMemo(() => {
    if (!wireSession || wireSession.waypoints.length === 0) return null;
    const wps = wireSession.waypoints;
    return buildManualOrthogonalPath(
      wireSession.startPos,
      wps.slice(0, -1),
      wps[wps.length - 1],
      wireSession.startSide,
      undefined
    );
  }, [wireSession]);

  const wireActiveLegPoints = useMemo(() => {
    if (!wireSession || !wireCursor) return null;
    const wps = wireSession.waypoints;
    if (wps.length === 0) {
      if (hoverPort && !wireSession.fromJunction) {
        return routeOrthogonalWire(
          wireSession.startPos,
          hoverPort.pos,
          wireSession.startSide,
          hoverPort.side,
          components,
          gridSize
        );
      }
      return buildManualOrthogonalPath(
        wireSession.startPos,
        [],
        wireCursor,
        wireSession.startSide,
        hoverPort?.side
      );
    }
    const lastAnchor = wps[wps.length - 1];
    return buildManualOrthogonalPath(lastAnchor, [], wireCursor, undefined, hoverPort?.side);
  }, [wireSession, wireCursor, hoverPort, components, gridSize]);

  const wireTopology = useMemo(
    () => buildWireVisualTopology(connections, 6),
    [connections]
  );

  const cursorClass = isPanning
    ? 'cursor-grabbing'
    : wireSession ||
        activeTool === 'wire' ||
        activeTool === 'place' ||
        activeTool === 'lasso' ||
        (activeTool === 'select' && effectiveSelectionMode === 'lasso')
      ? 'cursor-crosshair'
      : activeTool === 'toggle'
        ? 'cursor-pointer'
        : 'cursor-default';

  const faultByConnId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const res of validationResults) {
      if (res.level === 'error' && res.connId && !map[res.connId]) {
        map[res.connId] = res.message;
      }
    }
    if (simRunning && simSnapshot) {
      for (const [id, cs] of Object.entries(simSnapshot.connectionStates)) {
        if (cs.fault && !map[id]) {
          map[id] = cs.fault;
        }
      }
    }
    return map;
  }, [validationResults, simSnapshot, simRunning]);

  const wirePreviewFault = useMemo(() => {
    if (!wireSession || !hoverPort || hoverPort.compId === wireSession.startPort.compId) return null;
    const fc = components.find((c) => c.id === wireSession.startPort.compId);
    const tc = components.find((c) => c.id === hoverPort.compId);
    if (!fc || !tc) return null;
    return detectConnectionFault(fc, wireSession.startPort.label, tc, hoverPort.label);
  }, [wireSession, hoverPort, components]);

  const selectedComp = components.find((c) => c.id === selectedCompId) ?? null;
  const selectedConn = connections.find((c) => c.id === selectedConnId) ?? null;
  const selectedConnFault = selectedConn ? faultByConnId[selectedConn.id] : undefined;
  const selectedConnVisual = selectedConn
    ? computeConnectionVisualProfile(simSnapshot?.connectionStates[selectedConn.id], {
        selected: true,
        simMode,
        faultMessage: selectedConnFault,
        customColor: selectedConn.color,
      })
    : null;

  const marqueePreview = useMemo(() => {
    if (marqueeRect && (marqueeRect.w > 4 || marqueeRect.h > 4)) {
      const box: MarqueeBounds = {
        minX: marqueeRect.x,
        minY: marqueeRect.y,
        maxX: marqueeRect.x + marqueeRect.w,
        maxY: marqueeRect.y + marqueeRect.h,
      };
      return computeMarqueeSelection(box, components, connections);
    }
    if (lassoPoints && lassoPoints.length >= 3) {
      const bounds = computePolygonBounds(lassoPoints);
      if (bounds && (bounds.maxX - bounds.minX > 4 || bounds.maxY - bounds.minY > 4)) {
        return computeLassoSelection(lassoPoints, components, connections);
      }
    }
    return null;
  }, [marqueeRect, lassoPoints, components, connections]);

  const marqueePreviewCompSet = useMemo(
    () => new Set(marqueePreview?.compIds ?? []),
    [marqueePreview]
  );
  const marqueePreviewConnSet = useMemo(
    () => new Set(marqueePreview?.connIds ?? []),
    [marqueePreview]
  );
  const highlightedSegsByConnId = useMemo(() => {
    const map: Record<string, Set<number>> = {};
    const sources = [...selectedWireSegments, ...(marqueePreview?.wireSegments ?? [])];
    for (const seg of sources) {
      if (!map[seg.connId]) map[seg.connId] = new Set();
      map[seg.connId].add(seg.segmentIndex);
    }
    return map;
  }, [selectedWireSegments, marqueePreview]);
  const activeCompSet = useMemo(() => new Set(activeCompIds), [activeCompIds]);
  const activeConnSet = useMemo(() => new Set(activeConnIds), [activeConnIds]);

  const signalTrace = useMemo(() => {
    const seeds =
      activeConnIds.length > 0 ? activeConnIds : selectedConnId ? [selectedConnId] : [];
    return computeContinuousSignalTrace(seeds, connections, components);
  }, [activeConnIds, selectedConnId, connections, components]);

  const connectedPortNodes = useMemo(
    () =>
      computeConnectedPortSignalNodes(
        components,
        connections,
        simRunning ? simSnapshot : null,
        signalTrace,
        simMode
      ),
    [components, connections, simSnapshot, simRunning, signalTrace, simMode]
  );

  const selectedGroupComps = useMemo(() => {
    if (activeCompIds.length <= 1 || marqueePreview) return [];
    return components.filter((c) => activeCompSet.has(c.id));
  }, [activeCompIds.length, marqueePreview, components, activeCompSet]);

  const selectedGroupBounds = useMemo(
    () => (selectedGroupComps.length > 1 ? computeGroupWorldBounds(selectedGroupComps) : null),
    [selectedGroupComps]
  );

  const externalDragScenePt = useMemo(() => {
    if (externalDragSymbol?.scenePoint) return externalDragSymbol.scenePoint;
    if (!externalDragSymbol) return null;
    if (
      typeof externalDragSymbol.sceneX === 'number' &&
      typeof externalDragSymbol.sceneY === 'number'
    ) {
      return { x: externalDragSymbol.sceneX, y: externalDragSymbol.sceneY };
    }
    const rect = (svgRef.current ?? containerRef.current)?.getBoundingClientRect();
    if (!rect) return null;
    const { clientX, clientY } = externalDragSymbol;
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const sx = (clientX - rect.left - pan.x) / zoom;
    const sy = (clientY - rect.top - pan.y) / zoom;
    return { x: sx, y: sy };
  }, [externalDragSymbol, pan.x, pan.y, zoom, svgRef]);

  const isPointerDraggingOver = Boolean(externalDragSymbol && externalDragScenePt);
  const isCanvasDragActive = isPointerDraggingOver || Boolean(html5DragCursor);
  const activeGhostSymbolId = isPointerDraggingOver
    ? externalDragSymbol!.symbolId
    : html5DragCursor && activeSymbolId
      ? activeSymbolId
      : activeTool === 'place' && activeSymbolId
        ? activeSymbolId
        : null;
  const activeGhostCursor = isPointerDraggingOver
    ? externalDragScenePt
    : html5DragCursor ?? (activeTool === 'place' ? ghostCursor : null);
  const resolvedGhostType = isPointerDraggingOver
    ? (externalDragSymbol?.baseType ?? activeGhostSymbolId)
    : activeGhostSymbolId &&
        activeSymbolOverride &&
        activeSymbolOverride.symbolId === activeGhostSymbolId
      ? activeSymbolOverride.baseType
      : activeGhostSymbolId;
  const ghostDef = resolvedGhostType ? SYMBOL_MAP[resolvedGhostType] : null;
  const [ghostW, ghostH] = ghostDef?.defaultSize ?? [80, 60];
  const ghostRotation = isPointerDraggingOver
    ? (externalDragSymbol?.rotation ?? 0)
    : placeRotation;
  const ghostProps = isPointerDraggingOver
    ? { ...(ghostDef?.defaults ?? {}), ...(externalDragSymbol?.properties ?? {}) }
    : activeGhostSymbolId &&
        activeSymbolOverride &&
        activeSymbolOverride.symbolId === activeGhostSymbolId
      ? { ...(ghostDef?.defaults ?? {}), ...activeSymbolOverride.properties }
      : ghostDef?.defaults;
  const ghostLabel = isPointerDraggingOver
    ? (externalDragSymbol?.label ?? ghostDef?.shortName)
    : activeGhostSymbolId &&
        activeSymbolOverride &&
        activeSymbolOverride.symbolId === activeGhostSymbolId
      ? activeSymbolOverride.name
      : ghostDef?.shortName;

  const ghostPlacement = useMemo(() => {
    if (!ghostDef || !activeGhostCursor) return null;
    return computePlacementSnap({
      cursor: activeGhostCursor,
      symbolType: ghostDef.id,
      width: ghostW,
      height: ghostH,
      gridSize,
      snapToGrid,
      rotation: ghostRotation,
      components,
      properties: ghostProps,
    });
  }, [
    ghostDef,
    activeGhostCursor,
    ghostW,
    ghostH,
    gridSize,
    snapToGrid,
    ghostRotation,
    components,
    ghostProps,
  ]);

  return (
    <div
      ref={containerRef}
      data-testid="circuit-canvas"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onContextMenuCapture={(e) => {
        if (
          rightPanMovedRef.current ||
          Date.now() < suppressRightPanContextUntilRef.current
        ) {
          e.preventDefault();
          e.stopPropagation();
          rightPanMovedRef.current = false;
        }
      }}
      onPointerLeave={() => {
        setGhostCursor(null);
        setSnapGuide(null);
      }}
      onContextMenu={handleCanvasContextMenu}
      className={`relative flex-1 h-full overflow-hidden bg-[#F8FAFC] select-none transition-shadow ${
        isCanvasDragActive ? 'ring-2 ring-inset ring-sky-500/50 cursor-copy' : cursorClass
      }`}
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
            width={gridSize * zoom}
            height={gridSize * zoom}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${pan.x % (gridSize * zoom)}, ${pan.y % (gridSize * zoom)})`}
          >
            <path
              d={`M ${gridSize * zoom} 0 L 0 0 0 ${gridSize * zoom}`}
              fill="none"
              stroke={snapToGrid ? '#E2E8F0' : '#EEF2F6'}
              strokeWidth={0.8}
            />
          </pattern>
          <pattern
            id="fluidsim-major-grid"
            width={gridSize * 5 * zoom}
            height={gridSize * 5 * zoom}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${pan.x % (gridSize * 5 * zoom)}, ${pan.y % (gridSize * 5 * zoom)})`}
          >
            <rect width={gridSize * 5 * zoom} height={gridSize * 5 * zoom} fill="url(#fluidsim-minor-grid)" />
            <path
              d={`M ${gridSize * 5 * zoom} 0 L 0 0 0 ${gridSize * 5 * zoom}`}
              fill="none"
              stroke={snapToGrid ? '#CBD5E1' : '#E2E8F0'}
              strokeWidth={1}
            />
          </pattern>
          <filter id="sensor-detect-glow-filter" x="-45%" y="-45%" width="190%" height="190%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="blurGlow" />
            <feFlood floodColor="#10B981" floodOpacity="0.65" result="glowColor" />
            <feComposite in="glowColor" in2="blurGlow" operator="in" result="coloredGlow" />
            <feMerge>
              <feMergeNode in="coloredGlow" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Infinite Drafting Paper Background Grid */}
        <rect width="100%" height="100%" fill="url(#fluidsim-major-grid)" />

        {/* World Transform Group */}
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* 0. Active Grid-Snap Alignment Crosshairs & Grid-Intersection Snap Reticle */}
          {snapToGrid && (snapGuide || ghostPlacement) && (() => {
            const pt = snapGuide ?? ghostPlacement!.anchorGridPoint;
            const snapAccent = ghostPlacement?.overlapsExisting ? '#D97706' : '#0284C7';
            const tick = 6 / zoom;
            const ringR = 4.5 / zoom;
            const dotR = 2 / zoom;
            return (
              <g pointerEvents="none">
                <g opacity={0.42}>
                  <line
                    x1={pt.x - 1600}
                    y1={pt.y}
                    x2={pt.x + 1600}
                    y2={pt.y}
                    stroke={snapAccent}
                    strokeWidth={0.9 / zoom}
                    strokeDasharray={`${5 / zoom} ${4 / zoom}`}
                  />
                  <line
                    x1={pt.x}
                    y1={pt.y - 1600}
                    x2={pt.x}
                    y2={pt.y + 1600}
                    stroke={snapAccent}
                    strokeWidth={0.9 / zoom}
                    strokeDasharray={`${5 / zoom} ${4 / zoom}`}
                  />
                </g>
                {ghostPlacement && (
                  <g data-testid="ghost-grid-snap-reticle">
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={ringR}
                      fill="rgba(14, 165, 233, 0.14)"
                      stroke={snapAccent}
                      strokeWidth={1.1 / zoom}
                    />
                    <circle cx={pt.x} cy={pt.y} r={dotR} fill={snapAccent} />
                    <line
                      x1={pt.x - tick}
                      y1={pt.y}
                      x2={pt.x + tick}
                      y2={pt.y}
                      stroke={snapAccent}
                      strokeWidth={0.9 / zoom}
                    />
                    <line
                      x1={pt.x}
                      y1={pt.y - tick}
                      x2={pt.x}
                      y2={pt.y + tick}
                      stroke={snapAccent}
                      strokeWidth={0.9 / zoom}
                    />
                  </g>
                )}
              </g>
            );
          })()}

          {/* 0b. Smart Neighbor Alignment Guides During Symbol Placement */}
          {ghostPlacement && ghostPlacement.alignmentGuides.length > 0 && (
            <g data-testid="ghost-alignment-guides" pointerEvents="none">
              {ghostPlacement.alignmentGuides.map((guide) => {
                const isPort = guide.kind === 'port';
                const strokeColor = isPort ? '#059669' : '#0284C7';
                const strokeW = (isPort ? 1.25 : 1.0) / zoom;
                const dash = isPort
                  ? `${4 / zoom} ${3 / zoom}`
                  : `${3 / zoom} ${3 / zoom}`;
                return (
                  <g key={guide.id}>
                    {guide.orientation === 'vertical' ? (
                      <line
                        x1={guide.coord}
                        y1={guide.start}
                        x2={guide.coord}
                        y2={guide.end}
                        stroke={strokeColor}
                        strokeWidth={strokeW}
                        strokeDasharray={dash}
                        opacity={0.88}
                      />
                    ) : (
                      <line
                        x1={guide.start}
                        y1={guide.coord}
                        x2={guide.end}
                        y2={guide.coord}
                        stroke={strokeColor}
                        strokeWidth={strokeW}
                        strokeDasharray={dash}
                        opacity={0.88}
                      />
                    )}
                    {isPort && guide.toPortPos && (
                      <circle
                        cx={guide.toPortPos.x}
                        cy={guide.toPortPos.y}
                        r={3.2 / zoom}
                        fill="rgba(16, 185, 129, 0.2)"
                        stroke="#059669"
                        strokeWidth={1.1 / zoom}
                      />
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* 1. Connections / Wires (Obstacle-Avoided + Semicircular Jump-Over Bridge Arcs + Dynamic State/Intensity Visuals) */}
          {[...connections]
            .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
            .map((conn) => {
            if (conn.points.length < 2) return null;
            const d =
              wireTopology.pathByConnId[conn.id] ||
              conn.points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
            const isSel = conn.id === selectedConnId || activeConnSet.has(conn.id);
            const isMarqueeConn = marqueePreviewConnSet.has(conn.id);
            const isTraceSeed = signalTrace.seedConnIds.has(conn.id);
            const isTraced = signalTrace.tracedConnIds.has(conn.id);
            const highlightedSegs = highlightedSegsByConnId[conn.id];
            const isHovered = hoveredConnId === conn.id;
            const cState = simRunning ? simSnapshot?.connectionStates[conn.id] : undefined;
            const faultMsg = faultByConnId[conn.id];
            const visual = computeConnectionVisualProfile(cState, {
              selected: isSel || isMarqueeConn,
              simMode,
              faultMessage: faultMsg,
              customColor: conn.color,
            });
            const isFault = visual.category === 'fault';
            const heatConn = heatMapEnabled ? heatAnalysis.connMap[conn.id] : undefined;
            const tierMatchesConn = !heatTierFilter || heatConn?.severity === heatTierFilter;
            const useHeatStroke = Boolean(
              heatConn && heatConn.score >= 0.18 && tierMatchesConn && !isFault && !isSel && !isMarqueeConn && !isTraced
            );
            const activeStrokeColor = useHeatStroke
              ? heatConn!.color
              : isTraced && !conn.color && !isFault
                ? isTraceSeed
                  ? SIGNAL_TRACE_SEED_COLOR
                  : SIGNAL_TRACE_PATH_COLOR
                : visual.baseStroke;
            const activeHaloColor = useHeatStroke
              ? heatConn!.color
              : isTraced && !isFault
                ? SIGNAL_TRACE_HALO_COLOR
                : visual.haloStroke;
            const surgeToken = activeWireSurges[conn.id] ?? 0;
            const showHalo =
              visual.shouldPulseAura ||
              isSel ||
              isTraced ||
              isMarqueeConn ||
              isHovered ||
              Boolean(heatConn && heatConn.score >= 0.25 && tierMatchesConn);
            const haloWidth =
              visual.strokeWidth +
              (isTraced ? 5.5 : 4) +
              Math.max(visual.intensity, heatConn ? heatConn.score * 1.15 : 0) * 3 +
              (isHovered ? 1.2 : 0);
            const geometricMidpoint = getPolylineMidpoint(conn.points);
            const midpoint =
              isFault || (isHovered && !wireSession && (visual.telemetryText || heatConn?.badgeText))
                ? geometricMidpoint
                : null;
            const isElectricalFlow = visual.category.startsWith('electrical_');
            const currentDirection = cState?.currentDirection;
            const wireLength = conn.points.reduce((length, point, index) => {
              const previous = conn.points[index - 1];
              return previous ? length + Math.hypot(point.x - previous.x, point.y - previous.y) : length;
            }, 0);
            const dotDurationSec = Math.max(0.85, Math.min(3.5, wireLength / 180 * visual.flowDurationSec));
            const flowMarkers =
              simRunning && visual.shouldAnimateFlow && !isElectricalFlow
                ? computePolylineFlowMarkers(conn.points, 4)
                : [];

            return (
              <g
                key={conn.id}
                data-conn-id={conn.id}
                data-signal-traced={isTraced ? 'true' : 'false'}
                onContextMenu={(e) => handleWireContextMenu(e, conn)}
              >
                <path
                  d={d}
                  data-testid={`wire-hit-${conn.id}`}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className={wireSession || activeTool === 'wire' ? 'cursor-crosshair' : 'cursor-pointer'}
                  onDoubleClick={(e) => handleWireDoubleClick(e, conn)}
                  onPointerEnter={() => setHoveredConnId(conn.id)}
                  onPointerLeave={() =>
                    setHoveredConnId((cur) => (cur === conn.id ? null : cur))
                  }
                  onPointerDown={(e) => {
                    setContextMenu(null);
                    if (e.button === 1 || e.button === 2 || spaceHeldRef.current) return;
                    e.stopPropagation();
                    if (spiceProbeMode && activeTool === 'select' && onSpiceProbeConn) {
                      onSpiceProbeConn(conn.id);
                      return;
                    }
                    if (activeTool === 'delete') {
                      onDeleteConn(conn.id);
                      return;
                    }
                    const scenePt = clientToScene(e.clientX, e.clientY);
                    if (wireSession) {
                      const snappedOnThis = findNearestPointOnConnections(
                        scenePt,
                        [conn],
                        28 / zoom,
                        gridSize,
                        snapToGrid
                      );
                      if (snappedOnThis) {
                        completeWireToConnection(wireSession, snappedOnThis);
                      } else {
                        appendWireWaypoint(scenePt);
                      }
                      return;
                    }
                    if (activeTool === 'wire') {
                      const snappedOnThis = findNearestPointOnConnections(
                        scenePt,
                        [conn],
                        28 / zoom,
                        gridSize,
                        snapToGrid
                      );
                      if (snappedOnThis) {
                        startWireFromConnection(snappedOnThis, { x: e.clientX, y: e.clientY });
                      }
                      return;
                    }
                    if (activeTool === 'lasso') {
                      if (!e.shiftKey) {
                        applySelection([], [], []);
                      }
                      try {
                        svgRef.current?.setPointerCapture(e.pointerId);
                      } catch {
                        // Ignore capture errors in synthetic test environments
                      }
                      marqueeRef.current = {
                        active: true,
                        mode: 'lasso',
                        start: scenePt,
                        current: scenePt,
                        points: [scenePt],
                        additive: e.shiftKey,
                        pendingWireClick: null,
                      };
                      setMarqueeRect(null);
                      setLassoPoints([scenePt]);
                      return;
                    }
                    if (activeTool === 'select') {
                      if (effectiveSelectionMode === 'lasso' || e.altKey) {
                        const dragMode: SelectionShapeMode =
                          e.altKey
                            ? effectiveSelectionMode === 'lasso'
                              ? 'box'
                              : 'lasso'
                            : 'lasso';
                        try {
                          svgRef.current?.setPointerCapture(e.pointerId);
                        } catch {
                          // Ignore capture errors in synthetic test environments
                        }
                        marqueeRef.current = {
                          active: true,
                          mode: dragMode,
                          start: scenePt,
                          current: scenePt,
                          points: [scenePt],
                          additive: e.shiftKey,
                          pendingWireClick: { connId: conn.id, shiftKey: e.shiftKey },
                        };
                        if (dragMode === 'lasso') {
                          setMarqueeRect(null);
                          setLassoPoints([scenePt]);
                        } else {
                          setLassoPoints(null);
                          setMarqueeRect({ x: scenePt.x, y: scenePt.y, w: 0, h: 0 });
                        }
                        return;
                      }
                      if (e.shiftKey) {
                        const exists = activeConnSet.has(conn.id);
                        const nextConnIds = exists
                          ? activeConnIds.filter((id) => id !== conn.id)
                          : [...activeConnIds, conn.id];
                        const nextSegments = exists
                          ? selectedWireSegments.filter((s) => s.connId !== conn.id)
                          : selectedWireSegments;
                        applySelection(activeCompIds, nextConnIds, nextSegments);
                      } else {
                        applySelection([], [conn.id], []);
                      }
                    }
                  }}
                />
                {showHalo && (
                  <path
                    d={d}
                    fill="none"
                    stroke={activeHaloColor}
                    strokeWidth={haloWidth}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    opacity={
                      simRunning && (visual.shouldPulseAura || (heatConn && heatConn.severity === 'critical'))
                        ? undefined
                        : heatConn && heatConn.score >= 0.25
                          ? 0.22 + heatConn.score * 0.28
                          : isHovered
                            ? Math.max(0.24, visual.haloOpacity)
                            : Math.max(0.16, visual.haloOpacity * 0.78)
                    }
                    className={
                      heatConn && heatConn.severity === 'critical'
                        ? 'heatmap-critical-pulse'
                        : simRunning && visual.shouldPulseAura
                          ? 'wire-intensity-pulse'
                          : undefined
                    }
                    style={
                      simRunning && visual.shouldPulseAura
                        ? ({
                            '--wire-pulse-duration': `${visual.pulseDurationSec}s`,
                            '--wire-pulse-opacity': `${visual.haloOpacity}`,
                          } as React.CSSProperties)
                        : undefined
                    }
                    pointerEvents="none"
                  />
                )}
                {surgeToken > 0 && (
                  <path
                    key={`surge_${conn.id}_${surgeToken}`}
                    d={d}
                    fill="none"
                    stroke={visual.pulseStroke}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    className="wire-state-surge"
                    pointerEvents="none"
                  />
                )}
                <path
                  d={d}
                  data-testid={`wire-path-${conn.id}`}
                  data-wire-color={conn.color ?? ''}
                  fill="none"
                  stroke={activeStrokeColor}
                  strokeWidth={
                    (isHovered ? visual.strokeWidth + 0.55 : visual.strokeWidth) +
                    (isTraced ? 0.45 : 0) +
                    (useHeatStroke ? heatConn!.score * 1.1 : 0)
                  }
                  strokeDasharray={isFault ? visual.dashArray : undefined}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className="wire-core-transition"
                  pointerEvents="none"
                />
                {isTraced && !isFault && (
                  <path
                    d={d}
                    data-testid={`wire-signal-trace-${conn.id}`}
                    data-trace-role={isTraceSeed ? 'seed' : 'continuation'}
                    fill="none"
                    stroke={SIGNAL_TRACE_PULSE_COLOR}
                    strokeWidth={Math.max(1.5, visual.strokeWidth * 0.62)}
                    strokeDasharray="6 6"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    className="wire-flow-active"
                    style={
                      {
                        '--wire-flow-duration': `${visual.flowDurationSec}s`,
                      } as React.CSSProperties
                    }
                    pointerEvents="none"
                  />
                )}
                {simRunning && visual.shouldAnimateFlow && isElectricalFlow && currentDirection && (
                  <g
                    data-testid={`wire-current-dot-${conn.id}`}
                    data-current-direction={currentDirection === 1 ? 'forward' : 'reverse'}
                    className="wire-current-dot"
                    pointerEvents="none"
                  >
                    <circle r={5.2} fill={visual.pulseStroke} opacity={0.42} />
                    <circle
                      r={2.8}
                      fill="#FFFFFF"
                      stroke={visual.baseStroke}
                      strokeWidth={1.15}
                    />
                    <animateMotion
                      dur={`${dotDurationSec.toFixed(2)}s`}
                      repeatCount="indefinite"
                      path={d}
                      keyPoints={currentDirection === 1 ? '0;1' : '1;0'}
                      keyTimes="0;1"
                      calcMode="linear"
                    />
                  </g>
                )}
                {simRunning && visual.shouldAnimateFlow && !isElectricalFlow && (
                  <>
                    <path
                      d={d}
                      fill="none"
                      stroke={visual.pulseStroke}
                      strokeWidth={Math.max(1.2, visual.strokeWidth * 0.55)}
                      strokeDasharray={visual.dashArray}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      className="wire-flow-active"
                      style={
                        {
                          '--wire-flow-duration': `${visual.flowDurationSec}s`,
                        } as React.CSSProperties
                      }
                      pointerEvents="none"
                    />
                    <path
                      d={d}
                      data-testid={`wire-electron-stream-${conn.id}`}
                      fill="none"
                      stroke={visual.electronPacketColor}
                      strokeWidth={Math.max(1.6, visual.strokeWidth * 0.72)}
                      strokeDasharray={visual.electronPacketDashArray}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      className="wire-electron-packets"
                      style={
                        {
                          '--wire-flow-duration': `${(visual.flowDurationSec * 1.15).toFixed(2)}s`,
                        } as React.CSSProperties
                      }
                      pointerEvents="none"
                    />
                  </>
                )}
                {flowMarkers.map((mk, mIdx) => (
                  <g
                    key={`flow_mk_${conn.id}_${mIdx}`}
                    data-testid="wire-flow-chevron"
                    transform={`translate(${mk.x}, ${mk.y}) rotate(${mk.angle})`}
                    pointerEvents="none"
                  >
                    <polygon
                      points="-2.8,-1.9 3.4,0 -2.8,1.9 -1.4,0"
                      fill={visual.pulseStroke}
                      stroke="#0F172A"
                      strokeWidth={0.65}
                    />
                  </g>
                ))}
                {simRunning &&
                  visual.shouldAnimateFlow &&
                  visual.currentBadgeText &&
                  !midpoint &&
                  geometricMidpoint && (
                    <g
                      data-testid={`wire-current-flow-badge-${conn.id}`}
                      transform={`translate(${geometricMidpoint.x}, ${geometricMidpoint.y - 11})`}
                      pointerEvents="none"
                    >
                      <rect
                        x={-23}
                        y={-7.5}
                        width={46}
                        height={13}
                        rx={6.5}
                        fill="#0F172A"
                        fillOpacity={0.88}
                        stroke={visual.baseStroke}
                        strokeWidth={0.95}
                      />
                      <text
                        x={0}
                        y={1.5}
                        textAnchor="middle"
                        fontSize={7.2}
                        fontFamily="IBM Plex Mono, monospace"
                        fontWeight={700}
                        fill={visual.pulseStroke}
                      >
                        {visual.currentBadgeText}
                      </text>
                    </g>
                  )}
                {highlightedSegs &&
                  Array.from(highlightedSegs).map((segIdx) => {
                    const segA = conn.points[segIdx];
                    const segB = conn.points[segIdx + 1];
                    if (!segA || !segB) return null;
                    return (
                      <g key={`seg_hl_${conn.id}_${segIdx}`} pointerEvents="none">
                        <line
                          x1={segA.x}
                          y1={segA.y}
                          x2={segB.x}
                          y2={segB.y}
                          stroke="#0EA5E9"
                          strokeWidth={visual.strokeWidth + 5}
                          strokeLinecap="round"
                          opacity={0.34}
                        />
                        <line
                          x1={segA.x}
                          y1={segA.y}
                          x2={segB.x}
                          y2={segB.y}
                          stroke="#38BDF8"
                          strokeWidth={1.6}
                          strokeDasharray="4 3"
                          strokeLinecap="round"
                        />
                        <rect
                          x={segA.x - 2.4}
                          y={segA.y - 2.4}
                          width={4.8}
                          height={4.8}
                          fill="#FFFFFF"
                          stroke="#0284C7"
                          strokeWidth={1.2}
                        />
                        <rect
                          x={segB.x - 2.4}
                          y={segB.y - 2.4}
                          width={4.8}
                          height={4.8}
                          fill="#FFFFFF"
                          stroke="#0284C7"
                          strokeWidth={1.2}
                        />
                      </g>
                    );
                  })}
                {midpoint && visual.telemetryText && (
                  <g
                    transform={`translate(${midpoint.x}, ${midpoint.y - 14})`}
                    pointerEvents="none"
                  >
                    <rect
                      x={isFault ? -68 : -54}
                      y={-11}
                      width={isFault ? 136 : 108}
                      height={18}
                      rx={4}
                      fill={isFault ? '#7F1D1D' : '#0F172A'}
                      fillOpacity={0.94}
                      stroke={visual.baseStroke}
                      strokeWidth={isFault ? 1.3 : 1}
                    />
                    <text
                      x={0}
                      y={1}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={700}
                      fill={isFault ? '#FECACA' : '#F8FAFC'}
                    >
                      {visual.telemetryText}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* 1b. Shared Node Junction Dots (distinguishes electrical/fluid tees from bridge crossings) */}
          {wireTopology.junctionDots.map((dot) => (
            <circle
              key={`junc_${dot.key}`}
              cx={dot.x}
              cy={dot.y}
              r={1.85}
              fill="#0F172A"
              stroke="#FFFFFF"
              strokeWidth={0.7}
              pointerEvents="none"
            />
          ))}

          {/* 2. Live Multi-Waypoint Wire Preview & Wire-Tap Target Ring */}
          {wireCommittedPoints && wireCommittedPoints.length >= 2 && (
            <path
              d={wireCommittedPoints
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                .join(' ')}
              fill="none"
              stroke="#0284C7"
              strokeWidth={2.4}
              strokeLinejoin="round"
              strokeLinecap="round"
              pointerEvents="none"
            />
          )}

          {wireSession?.fromJunction && (
            <circle
              cx={wireSession.fromJunction.x}
              cy={wireSession.fromJunction.y}
              r={3.2}
              fill="#0284C7"
              stroke="#FFFFFF"
              strokeWidth={1.1}
              pointerEvents="none"
            />
          )}

          {wireSession &&
            wireSession.waypoints.map((wp, idx) => (
              <circle
                key={`wp_${idx}_${wp.x}_${wp.y}`}
                cx={wp.x}
                cy={wp.y}
                r={2.8}
                fill="#FFFFFF"
                stroke="#0284C7"
                strokeWidth={1.6}
                pointerEvents="none"
              />
            ))}

          {wireActiveLegPoints && wireActiveLegPoints.length >= 2 && (
            <path
              d={wireActiveLegPoints
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                .join(' ')}
              fill="none"
              stroke={wirePreviewFault ? '#EF4444' : hoverPort || hoverWireTarget ? '#10B981' : '#0284C7'}
              strokeWidth={wirePreviewFault ? 2.8 : 2.2}
              strokeDasharray="6 4"
              strokeLinejoin="round"
              pointerEvents="none"
            />
          )}

          {hoverWireTarget && (wireSession || activeTool === 'wire') && (
            <g pointerEvents="none">
              <circle
                cx={hoverWireTarget.pos.x}
                cy={hoverWireTarget.pos.y}
                r={5.8}
                fill="rgba(16, 185, 129, 0.2)"
                stroke="#10B981"
                strokeWidth={1.1}
              />
              <circle
                cx={hoverWireTarget.pos.x}
                cy={hoverWireTarget.pos.y}
                r={2.8}
                fill="#10B981"
                stroke="#FFFFFF"
                strokeWidth={1.0}
              />
            </g>
          )}

          {/* 3. Components */}
          {components.map((comp) => {
            const isSel =
              comp.id === selectedCompId ||
              activeCompSet.has(comp.id) ||
              marqueePreviewCompSet.has(comp.id);
            const simState = simRunning ? simSnapshot?.componentStates[comp.id] : undefined;
            const ports = getComponentPorts(comp);
            const cx = comp.x + comp.width / 2;
            const cy = comp.y + comp.height / 2;
            const rot = comp.rotation || 0;
            const canvasLabel = CANVAS_COMPONENT_LABELS[comp.name] ?? comp.name;
            const clickableValve = isActuatable(comp.type);
            const sensorStatus = getSensorConnectionStatus(comp, connections, simState);
            const heatComp = heatMapEnabled ? heatAnalysis.compMap[comp.id] : undefined;

            return (
              <g
                key={comp.id}
                onContextMenu={(e) => handleComponentContextMenu(e, comp)}
                onPointerUp={(e) => {
                  if (
                    e.button !== 0 ||
                    (comp.type !== 'text_label' && comp.type !== 'sticky_note') ||
                    annotationPointerMovedRef.current
                  ) return;
                  setAnnotationDraft(String(comp.properties.text ?? ''));
                  setEditingAnnotationId(comp.id);
                }}
              >
                <g
                  data-testid={`canvas-component-${comp.id}`}
                  data-component-id={comp.id}
                  transform={`rotate(${rot}, ${cx}, ${cy}) translate(${comp.x}, ${comp.y})`}
                  onPointerDown={(e) => handleComponentPointerDown(e, comp)}
                  onClick={(e) => {
                    if (activeTool !== 'select') return;
                    if (isActuatable(comp.type)) {
                      e.stopPropagation();
                      onToggleActuation(comp.id);
                    }
                  }}
                  onDoubleClick={(e) => handleComponentDoubleClick(e, comp)}
                  className={
                    activeTool === 'delete'
                      ? 'cursor-pointer'
                      : activeTool === 'toggle' && clickableValve
                        ? 'cursor-pointer transition-[filter] hover:drop-shadow-[0_0_8px_rgba(34,197,94,0.8)]'
                        : activeTool === 'select'
                          ? 'cursor-move'
                          : ''
                  }
                >
                  <rect
                    x={0}
                    y={0}
                    width={comp.width}
                    height={comp.height}
                    fill="transparent"
                    pointerEvents="all"
                    aria-hidden="true"
                  />
                  {heatComp &&
                    (heatComp.score >= 0.16 ||
                      heatTierFilter === heatComp.severity ||
                      hoveredHeatCompId === comp.id) && (() => {
                      const matchesTier = !heatTierFilter || heatComp.severity === heatTierFilter;
                      const isLegendHovered = hoveredHeatCompId === comp.id;
                      return (
                        <g pointerEvents="none" opacity={matchesTier || isLegendHovered ? 1 : 0.2}>
                          <rect
                            x={-9}
                            y={-9}
                            width={comp.width + 18}
                            height={comp.height + 18}
                            rx={8}
                            fill={heatComp.haloColor}
                            stroke={heatComp.color}
                            strokeWidth={isLegendHovered ? 2.8 : 1.6 + heatComp.score * 1.4}
                            className={
                              heatComp.severity === 'critical' ? 'heatmap-critical-pulse' : undefined
                            }
                          />
                          {isLegendHovered && (
                            <rect
                              x={-14}
                              y={-14}
                              width={comp.width + 28}
                              height={comp.height + 28}
                              rx={10}
                              fill="none"
                              stroke="#F8FAFC"
                              strokeWidth={1.6}
                              strokeDasharray="4 3"
                            />
                          )}
                        </g>
                      );
                    })()}
                  {sensorStatus.shouldGlowPulse && (
                    <g pointerEvents="none">
                      <rect
                        x={-7}
                        y={-7}
                        width={comp.width + 14}
                        height={comp.height + 14}
                        rx={8}
                        fill="rgba(16, 185, 129, 0.14)"
                        stroke="#10B981"
                        strokeWidth={2.2}
                        filter="url(#sensor-detect-glow-filter)"
                        className="sensor-glow-aura"
                      />
                      <rect
                        x={-4}
                        y={-4}
                        width={comp.width + 8}
                        height={comp.height + 8}
                        rx={6}
                        fill="none"
                        stroke="#34D399"
                        strokeWidth={1.8}
                        className="sensor-glow-ripple"
                      />
                      {sensorStatus.isIndustrial && (
                        <>
                          <path
                            d={`M ${comp.width + 3} ${comp.height * 0.28} Q ${comp.width + 10} ${comp.height * 0.5} ${comp.width + 3} ${comp.height * 0.72}`}
                            fill="none"
                            stroke="#10B981"
                            strokeWidth={1.8}
                            strokeLinecap="round"
                            className="sensor-beacon-pulse"
                          />
                          <path
                            d={`M ${comp.width + 8} ${comp.height * 0.18} Q ${comp.width + 17} ${comp.height * 0.5} ${comp.width + 8} ${comp.height * 0.82}`}
                            fill="none"
                            stroke="#34D399"
                            strokeWidth={1.4}
                            strokeLinecap="round"
                            className="sensor-beacon-pulse"
                          />
                        </>
                      )}
                    </g>
                  )}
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
                  {(comp.type === 'text_label' || comp.type === 'sticky_note') && editingAnnotationId === comp.id && (
                    <foreignObject
                      x={comp.type === 'sticky_note' ? 8 : 0}
                      y={comp.type === 'sticky_note' ? 28 : 0}
                      width={comp.type === 'sticky_note' ? comp.width - 16 : comp.width}
                      height={comp.type === 'sticky_note' ? comp.height - 34 : comp.height}
                      data-testid="annotation-inline-editor"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => event.stopPropagation()}
                      onDoubleClick={(event) => event.stopPropagation()}
                    >
                      {comp.type === 'sticky_note' ? (
                        <textarea
                          ref={(element) => { annotationInputRef.current = element; }}
                          aria-label="Edit sticky note content in place"
                          value={annotationDraft}
                          onChange={(event) => setAnnotationDraft(event.target.value)}
                          onBlur={commitAnnotationEdit}
                          onKeyDown={(event) => {
                            event.stopPropagation();
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              closeAnnotationEdit(false);
                            } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                              event.preventDefault();
                              commitAnnotationEdit();
                            }
                          }}
                          className="h-full w-full resize-none select-text rounded border border-sky-400 bg-slate-950/95 p-1 text-[10px] leading-tight text-white shadow-lg outline-none focus:ring-2 focus:ring-sky-400/60"
                        />
                      ) : (
                        <input
                          ref={(element) => { annotationInputRef.current = element; }}
                          type="text"
                          aria-label="Edit text label in place"
                          autoComplete="off"
                          value={annotationDraft}
                          onChange={(event) => setAnnotationDraft(event.target.value)}
                          onBlur={commitAnnotationEdit}
                          onKeyDown={(event) => {
                            event.stopPropagation();
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              commitAnnotationEdit();
                            } else if (event.key === 'Escape') {
                              event.preventDefault();
                              closeAnnotationEdit(false);
                            }
                          }}
                          className="h-full w-full select-text rounded border border-sky-400 bg-slate-950/95 px-2 text-xs font-medium text-white shadow-lg outline-none focus:ring-2 focus:ring-sky-400/60"
                        />
                      )}
                    </foreignObject>
                  )}
                </g>

                {heatComp && heatComp.badgeText && (() => {
                  const glyph =
                    heatComp.severity === 'critical'
                      ? '✖ '
                      : heatComp.severity === 'elevated'
                        ? '▲ '
                        : '';
                  const label = `${glyph}${heatComp.badgeText}`;
                  const badgeY = cy - (Math.abs(rot) % 180 !== 0 ? comp.width : comp.height) / 2 - 22;
                  const badgeW = Math.max(66, label.length * 5.7 + 12);
                  return (
                    <g pointerEvents="none">
                      <rect
                        x={cx - badgeW / 2}
                        y={badgeY}
                        width={badgeW}
                        height={15}
                        rx={3}
                        fill="#0F172A"
                        fillOpacity={0.94}
                        stroke={heatComp.color}
                        strokeWidth={1.2}
                      />
                      <text
                        x={cx}
                        y={badgeY + 10.5}
                        textAnchor="middle"
                        fontSize={8.5}
                        fontWeight={700}
                        fontFamily="IBM Plex Mono, monospace"
                        fill={heatComp.color}
                      >
                        {label}
                      </text>
                    </g>
                  );
                })()}

                {sensorStatus.shouldGlowPulse && (() => {
                  const topY = cy - (Math.abs(rot) % 180 !== 0 ? comp.width : comp.height) / 2 - 22;
                  const badgeText = sensorStatus.isIndustrial
                    ? `TARGET · ${Number(comp.properties.target_distance_mm ?? 0).toFixed(0)}mm`
                    : 'TARGET · TRIP';
                  const badgeW = Math.max(82, badgeText.length * 5.6 + 18);
                  return (
                    <g pointerEvents="none">
                      <rect
                        x={cx - badgeW / 2}
                        y={topY}
                        width={badgeW}
                        height={15}
                        rx={2}
                        fill="#064E3B"
                        stroke="#10B981"
                        strokeWidth={1.1}
                        className="sensor-glow-aura"
                      />
                      <circle
                        cx={cx - badgeW / 2 + 8}
                        cy={topY + 7.5}
                        r={3}
                        fill="#34D399"
                        className="sensor-beacon-pulse"
                      />
                      <text
                        x={cx - badgeW / 2 + 15}
                        y={topY + 10.5}
                        fontSize={8.5}
                        fontWeight={700}
                        fontFamily="IBM Plex Mono, monospace"
                        fill="#D1FAE5"
                      >
                        {badgeText}
                      </text>
                    </g>
                  );
                })()}

                {(() => {
                  const faultMode = getComponentFaultMode(comp);
                  if (faultMode === 'none') return null;
                  const faultBadge = getFaultShortBadge(faultMode);
                  const topY =
                    cy -
                    (Math.abs(rot) % 180 !== 0 ? comp.width : comp.height) / 2 -
                    (sensorStatus.shouldGlowPulse ? 39 : 21);
                  const badgeW = Math.max(78, faultBadge.length * 5.6 + 14);
                  return (
                    <g pointerEvents="none">
                      <rect
                        x={cx - badgeW / 2}
                        y={topY}
                        width={badgeW}
                        height={15}
                        rx={2}
                        fill="#7F1D1D"
                        stroke="#EF4444"
                        strokeWidth={1.1}
                      />
                      <text
                        x={cx}
                        y={topY + 10.5}
                        textAnchor="middle"
                        fontSize={8.5}
                        fontWeight={700}
                        fontFamily="IBM Plex Mono, monospace"
                        fill="#FECACA"
                      >
                        {faultBadge}
                      </text>
                    </g>
                  );
                })()}

                {/* World-space Ports with magnetic hover feedback & real-time signal flow indicator nodes */}
                {ports.map((port) => {
                  const pBar = simState?.portPressures?.[port.label] ?? 0;
                  const portKey = `${port.compId}::${port.label}`;
                  const portSignal = connectedPortNodes[portKey];
                  const isHovered =
                    hoverPort?.compId === port.compId && hoverPort?.key === port.key;
                  const isStart =
                    !wireSession?.fromJunction &&
                    wireSession?.startPort.compId === port.compId &&
                    wireSession?.startPort.key === port.key;
                  const isValidTarget = Boolean(
                    wireSession && wireSession.startPort.compId !== port.compId
                  );
                  const isDetectingSensorPort =
                    sensorStatus.shouldGlowPulse && sensorStatus.connectedPorts.has(port.label);
                  const isPressurizedPort = pBar > 0.5;
                  const dotFill = isHovered || isStart || isDetectingSensorPort
                    ? '#10B981'
                    : portSignal
                      ? portSignal.nodeFill
                      : isPressurizedPort
                        ? '#0284C7'
                        : '#334155';

                  const sideOrder: Array<'top' | 'right' | 'bottom' | 'left'> = ['top', 'right', 'bottom', 'left'];
                  const sideIdx = sideOrder.indexOf(port.side);
                  const rotSteps = ((Math.round(rot / 90) % 4) + 4) % 4;
                  const worldSide = sideIdx >= 0 ? sideOrder[(sideIdx + rotSteps) % 4] : port.side;
                  const isMcuBoard = MCU_TYPES.has(comp.type);
                  const isPlcPin = comp.type === 'plc_8i8o' && (worldSide === 'top' || worldSide === 'bottom');
                  const isDenseTopBotPin = (isPlcPin || isMcuBoard) && (worldSide === 'top' || worldSide === 'bottom');
                  const showPortLabel = showPinLabels
                    ? !isMcuBoard || isHovered || isStart || isDetectingSensorPort || Boolean(portSignal?.traced)
                    : Boolean(wireSession && (isHovered || isStart)) || Boolean(portSignal?.traced);
                  const labelX = isDenseTopBotPin
                    ? port.pos.x
                    : worldSide === 'left'
                      ? port.pos.x - 5.5
                      : port.pos.x + 5.5;
                  const labelY = isDenseTopBotPin
                    ? worldSide === 'top'
                      ? port.pos.y - 6.5
                      : port.pos.y + 11.5
                    : worldSide === 'bottom'
                      ? port.pos.y + 10.5
                      : port.pos.y - 4;
                  const labelAnchor: 'start' | 'middle' | 'end' = isDenseTopBotPin
                    ? 'middle'
                    : worldSide === 'left'
                      ? 'end'
                      : 'start';

                  return (
                    <g
                      key={port.key}
                      data-testid={`canvas-port-${port.compId}-${port.label}`}
                      onPointerDown={(e) => handlePortPointerDown(e, port)}
                      className="cursor-crosshair"
                    >
                      {spiceProbeMode && activeTool === 'select' && (
                        <title>{`Probe pin ${port.label} voltage V(node)`}</title>
                      )}
                      {spiceProbeMode && activeTool === 'select' && isHovered && (
                        <circle
                          cx={port.pos.x}
                          cy={port.pos.y}
                          r={isMcuBoard ? 4.5 : 5.5}
                          fill="rgba(56, 189, 248, 0.18)"
                          stroke="#38bdf8"
                          strokeWidth={1.1}
                          pointerEvents="none"
                        />
                      )}
                      <circle cx={port.pos.x} cy={port.pos.y} r={isMcuBoard ? 8.5 : 11} fill="transparent" />
                      {portSignal && (
                        <g
                          data-testid={`port-signal-node-${port.compId}-${port.label}`}
                          data-port-key={portSignal.portKey}
                          data-flowing={portSignal.flowing ? 'true' : 'false'}
                          data-energized={portSignal.energized ? 'true' : 'false'}
                          data-traced={portSignal.traced ? 'true' : 'false'}
                          pointerEvents="none"
                        >
                          <circle
                            cx={port.pos.x}
                            cy={port.pos.y}
                            r={portSignal.traced ? (isMcuBoard ? 2.0 : 2.3) : isMcuBoard ? 1.45 : 1.7}
                            fill={
                              portSignal.traced
                                ? 'rgba(217, 70, 239, 0.22)'
                                : 'none'
                            }
                            stroke={portSignal.ringStroke}
                            strokeWidth={portSignal.traced ? 0.95 : 0.7}
                            className={
                              portSignal.traced
                                ? 'sensor-beacon-pulse'
                                : undefined
                            }
                          />
                        </g>
                      )}
                      {isDetectingSensorPort && (
                        <circle
                          cx={port.pos.x}
                          cy={port.pos.y}
                          r={3.2}
                          fill="rgba(16, 185, 129, 0.22)"
                          stroke="#10B981"
                          strokeWidth={0.85}
                          className="sensor-beacon-pulse"
                          pointerEvents="none"
                        />
                      )}
                      {(isHovered || isStart) && (
                        <circle
                          cx={port.pos.x}
                          cy={port.pos.y}
                          r={3.8}
                          fill="rgba(16, 185, 129, 0.18)"
                          stroke="#10B981"
                          strokeWidth={0.9}
                          pointerEvents="none"
                        />
                      )}
                      <circle
                        data-testid={`port-terminal-dot-${port.compId}-${port.label}`}
                        cx={port.pos.x}
                        cy={port.pos.y}
                        r={
                          isHovered || isStart
                            ? 2.2
                            : portSignal?.traced
                              ? 1.85
                              : isValidTarget || isDetectingSensorPort
                                ? 1.75
                                : isMcuBoard
                                  ? 1.15
                                  : portSignal
                                    ? 1.25
                                    : 1.35
                        }
                        fill={dotFill}
                        stroke="#FFFFFF"
                        strokeWidth={isMcuBoard ? 0.5 : 0.6}
                      />
                      {showPortLabel && (() => {
                        const isSpwmBridge =
                          comp.type === 'vfd_drive' &&
                          String(comp.properties?.inverter_mode ?? '') === 'spwm_full_bridge';
                        const displayPinLabel = isSpwmBridge
                          ? port.label === 'L1'
                            ? '+Vdc'
                            : port.label === 'N'
                              ? '-Vdc'
                              : port.label === 'IN'
                                ? 'EN'
                                : port.label
                          : port.label;
                        return (
                          <text
                            data-testid="pin-label"
                            data-pin-label={displayPinLabel}
                            x={labelX}
                            y={labelY}
                            textAnchor={labelAnchor}
                            fontSize={isMcuBoard ? 8.5 : isPlcPin ? 8 : 9}
                            fontWeight={portSignal?.traced ? 700 : 600}
                            fontFamily="IBM Plex Mono, monospace"
                            fill={
                              portSignal?.traced
                                ? '#A21CAF'
                                : isHovered || isStart || isDetectingSensorPort
                                  ? '#047857'
                                  : isPressurizedPort
                                    ? '#0369A1'
                                    : '#475569'
                            }
                            stroke="#F8FAFC"
                            strokeWidth={2.5}
                            paintOrder="stroke"
                            pointerEvents="none"
                          >
                            {displayPinLabel}
                          </text>
                        );
                      })()}
                    </g>
                  );
                })}

                {/* Component Label positioned cleanly below rotated visual bounds */}
                {showPinLabels && comp.type !== 'text_label' && comp.type !== 'sticky_note' && (
                  <>
                    <rect
                      x={cx - canvasLabel.length * 3.2 - 4}
                      y={cy + (Math.abs(rot) % 180 !== 0 ? comp.width : comp.height) / 2 + (comp.type === 'plc_8i8o' ? 24 : MCU_TYPES.has(comp.type) ? 19 : 16) - 12}
                      width={canvasLabel.length * 6.4 + 8}
                      height={16}
                      rx={4}
                      fill="#F8FAFC"
                      stroke="#CBD5E1"
                      strokeWidth={0.6}
                      pointerEvents="none"
                    />
                    <text
                    data-testid="component-name-label"
                    x={cx}
                    y={cy + (Math.abs(rot) % 180 !== 0 ? comp.width : comp.height) / 2 + (comp.type === 'plc_8i8o' ? 24 : MCU_TYPES.has(comp.type) ? 19 : 16)}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontWeight={500}
                    fill={sensorStatus.shouldGlowPulse ? '#047857' : isSel ? '#0369A1' : '#334155'}
                    stroke="#F8FAFC"
                    strokeWidth={6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {canvasLabel}
                    </text>
                  </>
                )}
              </g>
            );
          })}

          {/* 4. Ghost Placement Preview (Snapped to Nearest Grid Intersection) */}
          {/* 6.5 Smart Component Alignment Snap-Guide Lines */}
          {(() => {
            const ghostGuides =
              ghostDef && activeGhostCursor
                ? computeGhostPlacementSnap(activeGhostCursor, ghostW, ghostH, components, {
                    gridSize,
                    snapToGrid,
                    threshold: Math.max(6, Math.min(16, 10 / zoom)),
                  }).guides
                : [];
            const activeGuides =
              alignmentGuides.length > 0 ? alignmentGuides : ghostGuides;
            if (activeGuides.length === 0) return null;

            return (
              <g data-testid="canvas-snap-guides" pointerEvents="none">
                {activeGuides.map((guide, idx) => {
                  const isVert = guide.axis === 'vertical';
                  const x1 = isVert ? guide.coord : guide.spanStart;
                  const y1 = isVert ? guide.spanStart : guide.coord;
                  const x2 = isVert ? guide.coord : guide.spanEnd;
                  const y2 = isVert ? guide.spanEnd : guide.coord;
                  const tick = 4.5 / zoom;
                  const midX = (x1 + x2) / 2;
                  const midY = (y1 + y2) / 2;
                  const label = formatSnapGuideLabel(guide.kind);
                  const pillW = Math.max(46, label.length * 5.8 + 10);

                  return (
                    <g
                      key={`${guide.axis}-${guide.kind}-${idx}`}
                      data-testid="canvas-snap-guide-line"
                      data-guide-axis={guide.axis}
                      data-guide-kind={guide.kind}
                    >
                      {/* High-contrast halo underlay */}
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#FFFFFF"
                        strokeOpacity={0.75}
                        strokeWidth={2.8 / zoom}
                      />
                      {/* Primary crisp dashed snap-guide line */}
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#10B981"
                        strokeWidth={1.35 / zoom}
                        strokeDasharray={`${5 / zoom} ${3.5 / zoom}`}
                      />
                      {/* End-cap perpendicular ticks */}
                      {isVert ? (
                        <>
                          <line x1={x1 - tick} y1={y1} x2={x1 + tick} y2={y1} stroke="#10B981" strokeWidth={1.3 / zoom} />
                          <line x1={x2 - tick} y1={y2} x2={x2 + tick} y2={y2} stroke="#10B981" strokeWidth={1.3 / zoom} />
                        </>
                      ) : (
                        <>
                          <line x1={x1} y1={y1 - tick} x2={x1} y2={y1 + tick} stroke="#10B981" strokeWidth={1.3 / zoom} />
                          <line x1={x2} y1={y2 - tick} x2={x2} y2={y2 + tick} stroke="#10B981" strokeWidth={1.3 / zoom} />
                        </>
                      )}
                      {/* Compact alignment kind badge */}
                      <g
                        transform={`translate(${midX}, ${midY}) scale(${1 / zoom})`}
                      >
                        <rect
                          x={-pillW / 2}
                          y={isVert ? -8 : -18}
                          width={pillW}
                          height={15}
                          rx={3}
                          fill="#064E3B"
                          fillOpacity={0.92}
                          stroke="#10B981"
                          strokeWidth={1}
                        />
                        <text
                          x={0}
                          y={isVert ? 2.5 : -7.5}
                          textAnchor="middle"
                          fontSize={8.5}
                          fontWeight={600}
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#ECFDF5"
                        >
                          {label}
                        </text>
                      </g>
                    </g>
                  );
                })}
              </g>
            );
          })()}

          {ghostDef && ghostPlacement && (() => {
            const { x: gx, y: gy, rotation: gRot, bounds, ghostPorts, overlapsExisting } =
              ghostPlacement;
            const accentStroke = overlapsExisting ? '#D97706' : '#0284C7';
            const accentFill = overlapsExisting
              ? 'rgba(245, 158, 11, 0.10)'
              : 'rgba(14, 165, 233, 0.08)';
            const alignedPortKeys = new Set(
              ghostPlacement.alignmentGuides
                .filter((g) => g.kind === 'port' && g.fromPortPos)
                .map((g) => `${Math.round(g.fromPortPos!.x)}_${Math.round(g.fromPortPos!.y)}`)
            );
            const cornerLen = 6;
            const hudText = `${ghostLabel ?? ghostDef.shortName} · ${Math.round(gx)}, ${Math.round(gy)}${
              gRot ? ` · ${gRot}°` : ''
            }${overlapsExisting ? ' · Overlap' : ''}`;
            const hudW = Math.max(82, hudText.length * 6.1 + 14);
            return (
              <g
                data-testid="ghost-placement-preview"
                data-snap-x={gx}
                data-snap-y={gy}
                data-snap-rotation={gRot}
                pointerEvents="none"
              >
                {/* Bounding frame around visual bounds (respects 90°/270° rotation) */}
                <rect
                  x={bounds.minX - 4}
                  y={bounds.minY - 4}
                  width={bounds.visualW + 8}
                  height={bounds.visualH + 8}
                  rx={4}
                  fill={accentFill}
                  stroke={accentStroke}
                  strokeWidth={1.3}
                  strokeDasharray="4 3"
                />
                {/* Crisp CAD corner alignment brackets */}
                <path
                  d={`M ${bounds.minX - 4} ${bounds.minY - 4 + cornerLen} L ${bounds.minX - 4} ${bounds.minY - 4} L ${bounds.minX - 4 + cornerLen} ${bounds.minY - 4}
                      M ${bounds.maxX + 4 - cornerLen} ${bounds.minY - 4} L ${bounds.maxX + 4} ${bounds.minY - 4} L ${bounds.maxX + 4} ${bounds.minY - 4 + cornerLen}
                      M ${bounds.minX - 4} ${bounds.maxY + 4 - cornerLen} L ${bounds.minX - 4} ${bounds.maxY + 4} L ${bounds.minX - 4 + cornerLen} ${bounds.maxY + 4}
                      M ${bounds.maxX + 4 - cornerLen} ${bounds.maxY + 4} L ${bounds.maxX + 4} ${bounds.maxY + 4} L ${bounds.maxX + 4} ${bounds.maxY + 4 - cornerLen}`}
                  fill="none"
                  stroke={accentStroke}
                  strokeWidth={1.6}
                  strokeLinecap="round"
                />
                {/* Faint translucent ghost symbol */}
                <g
                  data-testid={isPointerDraggingOver ? "canvas-drag-ghost" : "canvas-place-ghost"}
                  transform={`translate(${gx}, ${gy})${
                    gRot ? ` rotate(${gRot}, ${ghostW / 2}, ${ghostH / 2})` : ''
                  }`}
                  opacity={isCanvasDragActive ? 0.62 : 0.5}
                >
                  <SymbolGraphic
                    type={ghostDef.id}
                    width={ghostW}
                    height={ghostH}
                    properties={ghostProps}
                  />
                </g>
                {/* Micro port indicators on the ghost for accurate pin-to-pin alignment */}
                {ghostPorts.map((port) => {
                  const key = `${Math.round(port.pos.x)}_${Math.round(port.pos.y)}`;
                  const isAligned = alignedPortKeys.has(key);
                  return (
                    <circle
                      key={`ghost_port_${port.label}`}
                      cx={port.pos.x}
                      cy={port.pos.y}
                      r={isAligned ? 2.6 : 1.7}
                      fill={isAligned ? '#10B981' : '#FFFFFF'}
                      stroke={isAligned ? '#047857' : accentStroke}
                      strokeWidth={isAligned ? 1.1 : 0.9}
                      opacity={0.9}
                    />
                  );
                })}
                {/* Monospace snap coordinate & status pill */}
                <g
                  data-testid="ghost-snap-hud"
                  transform={`translate(${bounds.cx}, ${bounds.maxY + 18})`}
                >
                  <rect
                    x={-hudW / 2}
                    y={-9.5}
                    width={hudW}
                    height={17}
                    rx={3.5}
                    fill={overlapsExisting ? 'rgba(255, 251, 235, 0.94)' : 'rgba(248, 250, 252, 0.94)'}
                    stroke={accentStroke}
                    strokeWidth={0.9}
                  />
                  <text
                    x={0}
                    y={2.5}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight={600}
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    fill={overlapsExisting ? '#B45309' : '#0369A1'}
                  >
                    {hudText}
                  </text>
                </g>
              </g>
            );
          })()}

          {/* 5. Multi-Selection / Marquee-Preview Outlines & Single-Selection Resize Handles */}
          {components
            .filter((c) => {
              const inActiveMulti = activeCompSet.has(c.id) && (activeCompIds.length > 1 || activeConnIds.length > 0);
              const inMarqueeOnly = marqueePreviewCompSet.has(c.id);
              return inActiveMulti || inMarqueeOnly;
            })
            .map((c) => {
              const rot = c.rotation || 0;
              const cx = c.x + c.width / 2;
              const cy = c.y + c.height / 2;
              const isConfirmed = activeCompSet.has(c.id);
              return (
                <rect
                  key={`sel_${c.id}`}
                  transform={rot ? `rotate(${rot}, ${cx}, ${cy})` : undefined}
                  x={c.x - 5}
                  y={c.y - 5}
                  width={c.width + 10}
                  height={c.height + 10}
                  fill={isConfirmed ? 'rgba(2, 132, 199, 0.08)' : 'rgba(14, 165, 233, 0.05)'}
                  stroke="#0284C7"
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  pointerEvents="none"
                />
              );
            })}

          {/* 5b. Unified Multi-Selection Group Resize & Rotation Box */}
          {selectedGroupBounds && selectedGroupComps.length > 1 && !marqueePreview && (() => {
            const visualBounds = groupRotatePreview?.origBounds ?? selectedGroupBounds;
            const pad = 8;
            const bx = visualBounds.minX - pad;
            const by = visualBounds.minY - pad;
            const bw = visualBounds.maxX - visualBounds.minX + pad * 2;
            const bh = visualBounds.maxY - visualBounds.minY + pad * 2;
            const midX = bx + bw / 2;
            const midY = by + bh / 2;
            const cornerSize = 8 / zoom;
            const edgeSize = 7 / zoom;
            const stemLen = 26 / zoom;
            const rotateKnobR = 5.5 / zoom;
            const rotTransform = groupRotatePreview
              ? `rotate(${groupRotatePreview.rawDeg}, ${groupRotatePreview.pivot.x}, ${groupRotatePreview.pivot.y})`
              : undefined;

            const groupHandles: Array<{
              dir: GroupHandleDir;
              hx: number;
              hy: number;
              size: number;
              cursor: string;
              title: string;
            }> = [
              { dir: 'nw', hx: bx, hy: by, size: cornerSize, cursor: 'cursor-nwse-resize', title: 'Drag to scale group uniformly (Shift: free aspect)' },
              { dir: 'n', hx: midX, hy: by, size: edgeSize, cursor: 'cursor-ns-resize', title: 'Drag to scale group vertically (Shift: uniform)' },
              { dir: 'ne', hx: bx + bw, hy: by, size: cornerSize, cursor: 'cursor-nesw-resize', title: 'Drag to scale group uniformly (Shift: free aspect)' },
              { dir: 'e', hx: bx + bw, hy: midY, size: edgeSize, cursor: 'cursor-ew-resize', title: 'Drag to scale group horizontally (Shift: uniform)' },
              { dir: 'se', hx: bx + bw, hy: by + bh, size: cornerSize, cursor: 'cursor-nwse-resize', title: 'Drag to scale group uniformly (Shift: free aspect)' },
              { dir: 's', hx: midX, hy: by + bh, size: edgeSize, cursor: 'cursor-ns-resize', title: 'Drag to scale group vertically (Shift: uniform)' },
              { dir: 'sw', hx: bx, hy: by + bh, size: cornerSize, cursor: 'cursor-nesw-resize', title: 'Drag to scale group uniformly (Shift: free aspect)' },
              { dir: 'w', hx: bx, hy: midY, size: edgeSize, cursor: 'cursor-ew-resize', title: 'Drag to scale group horizontally (Shift: uniform)' },
            ];

            return (
              <g data-testid="group-transform-box">
                <g transform={rotTransform}>
                  <rect
                    data-testid="group-transform-frame"
                    x={bx}
                    y={by}
                    width={bw}
                    height={bh}
                    rx={2 / zoom}
                    fill="rgba(2, 132, 199, 0.035)"
                    stroke="#0284C7"
                    strokeWidth={1.6 / zoom}
                    strokeDasharray={`${6 / zoom} ${3 / zoom}`}
                    pointerEvents="none"
                  />

                  {(activeTool === 'select' || activeTool === 'lasso') && (
                    <>
                      {/* Top-Center Group Rotation Stem & Handle */}
                      <line
                        x1={midX}
                        y1={by}
                        x2={midX}
                        y2={by - stemLen}
                        stroke="#0284C7"
                        strokeWidth={1.5 / zoom}
                        pointerEvents="none"
                      />
                      <g
                        data-testid="group-rotate-handle"
                        className={groupRotatePreview ? 'cursor-grabbing' : 'cursor-grab'}
                        onPointerDown={(e) =>
                          handleGroupRotatePointerDown(e, selectedGroupBounds, selectedGroupComps)
                        }
                      >
                        <title>Drag to rotate group around center (90° increments) · Click for 90° CW</title>
                        <circle
                          cx={midX}
                          cy={by - stemLen}
                          r={11 / zoom}
                          fill="transparent"
                        />
                        <circle
                          cx={midX}
                          cy={by - stemLen}
                          r={rotateKnobR}
                          fill={groupRotatePreview ? '#0284C7' : '#FFFFFF'}
                          stroke={groupRotatePreview ? '#FFFFFF' : '#0284C7'}
                          strokeWidth={1.8 / zoom}
                        />
                        <circle
                          cx={midX}
                          cy={by - stemLen}
                          r={1.8 / zoom}
                          fill={groupRotatePreview ? '#FFFFFF' : '#0284C7'}
                          pointerEvents="none"
                        />
                      </g>

                      {/* 8 Corner & Edge Group Scaling Handles */}
                      {groupHandles.map(({ dir, hx, hy, size, cursor, title }) => (
                        <rect
                          key={dir}
                          data-testid={`group-resize-handle-${dir}`}
                          x={hx - size / 2}
                          y={hy - size / 2}
                          width={size}
                          height={size}
                          rx={1.5 / zoom}
                          fill="#0284C7"
                          stroke="#FFFFFF"
                          strokeWidth={1.5 / zoom}
                          className={cursor}
                          onPointerDown={(e) =>
                            handleGroupResizePointerDown(
                              e,
                              dir,
                              selectedGroupBounds,
                              selectedGroupComps
                            )
                          }
                        >
                          <title>{title}</title>
                        </rect>
                      ))}
                    </>
                  )}
                </g>

                {/* Live Pivot Crosshair & Transform HUD Badge during active Scaling or Rotation */}
                {(groupScaleHud || groupRotatePreview) && (() => {
                  const pivotPt = groupRotatePreview
                    ? groupRotatePreview.pivot
                    : {
                        x: (selectedGroupBounds.minX + selectedGroupBounds.maxX) / 2,
                        y: (selectedGroupBounds.minY + selectedGroupBounds.maxY) / 2,
                      };
                  const hudText = groupRotatePreview
                    ? `Rotate: ${groupRotatePreview.snappedDeg >= 0 ? `+${groupRotatePreview.snappedDeg}` : groupRotatePreview.snappedDeg}°`
                    : groupScaleHud
                      ? Math.abs(groupScaleHud.scaleX - groupScaleHud.scaleY) < 0.01
                        ? `Scale: ${groupScaleHud.scaleX.toFixed(2)}×`
                        : `Scale: ${groupScaleHud.scaleX.toFixed(2)}× · ${groupScaleHud.scaleY.toFixed(2)}×`
                      : '';
                  const hudW = Math.max(76, hudText.length * 6.4 + 14);
                  const hudAnchorX = selectedGroupBounds.maxX + pad;
                  const hudAnchorY = selectedGroupBounds.maxY + pad + 6 / zoom;
                  return (
                    <g pointerEvents="none">
                      <line
                        x1={pivotPt.x - 6 / zoom}
                        y1={pivotPt.y}
                        x2={pivotPt.x + 6 / zoom}
                        y2={pivotPt.y}
                        stroke="#0284C7"
                        strokeWidth={1.3 / zoom}
                      />
                      <line
                        x1={pivotPt.x}
                        y1={pivotPt.y - 6 / zoom}
                        x2={pivotPt.x}
                        y2={pivotPt.y + 6 / zoom}
                        stroke="#0284C7"
                        strokeWidth={1.3 / zoom}
                      />
                      <circle
                        cx={pivotPt.x}
                        cy={pivotPt.y}
                        r={2.5 / zoom}
                        fill="#0284C7"
                      />
                      <g
                        data-testid="group-transform-hud"
                        transform={`translate(${hudAnchorX}, ${hudAnchorY}) scale(${1 / zoom})`}
                      >
                        <rect
                          x={-hudW}
                          y={0}
                          width={hudW}
                          height={18}
                          rx={3}
                          fill="#0F172A"
                          fillOpacity={0.94}
                          stroke="#0284C7"
                          strokeWidth={1}
                        />
                        <text
                          x={-hudW / 2}
                          y={12}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontWeight={600}
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#E0F2FE"
                        >
                          {hudText}
                        </text>
                      </g>
                    </g>
                  );
                })()}
              </g>
            );
          })()}

          {selectedComp && activeCompIds.length <= 1 && activeConnIds.length === 0 && !marqueePreview && (() => {
            const rot = selectedComp.rotation || 0;
            const cx = selectedComp.x + selectedComp.width / 2;
            const cy = selectedComp.y + selectedComp.height / 2;
            const swapDiag = Math.abs(rot) % 180 !== 0;
            const nwse = swapDiag ? 'cursor-nesw-resize' : 'cursor-nwse-resize';
            const nesw = swapDiag ? 'cursor-nwse-resize' : 'cursor-nesw-resize';
            return (
              <g transform={rot ? `rotate(${rot}, ${cx}, ${cy})` : undefined}>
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
                    ['nw', selectedComp.x - 5, selectedComp.y - 5, nwse],
                    ['ne', selectedComp.x + selectedComp.width + 5, selectedComp.y - 5, nesw],
                    ['sw', selectedComp.x - 5, selectedComp.y + selectedComp.height + 5, nesw],
                    ['se', selectedComp.x + selectedComp.width + 5, selectedComp.y + selectedComp.height + 5, nwse],
                  ] as Array<[HandleDir, number, number, string]>
                ).map(([dir, hx, hy, curClass]) => (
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
                    className={curClass}
                    onPointerDown={(e) => handleResizePointerDown(e, selectedComp, dir)}
                  />
                ))}
              </g>
            );
          })()}

          {/* 5b. Selected Wire Manual Bend-Point Handles */}
          {selectedConn &&
            activeCompIds.length === 0 &&
            activeConnIds.length <= 1 &&
            !marqueePreview &&
            !wireSession &&
            selectedConn.waypoints &&
            selectedConn.waypoints.length > 0 && (
              <g data-testid="wire-bend-handles">
                {selectedConn.waypoints.map((wp, idx) => {
                  const handleR = 5.2 / zoom;
                  const hitR = 11 / zoom;
                  const strokeW = 1.8 / zoom;
                  return (
                    <g
                      key={`bend_handle_${selectedConn.id}_${idx}`}
                      data-testid={`wire-bend-handle-${idx}`}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        if (e.button !== 0 || spaceHeldRef.current) return;
                        e.stopPropagation();
                        if (e.altKey) {
                          handleRemoveWireBend(selectedConn, idx);
                          return;
                        }
                        try {
                          svgRef.current?.setPointerCapture(e.pointerId);
                        } catch {
                          // Ignore capture errors in synthetic test environments
                        }
                        const cloned = selectedConn.waypoints!.map((p) => ({ ...p }));
                        wireBendDragRef.current = {
                          active: true,
                          connId: selectedConn.id,
                          index: idx,
                          origWaypoints: cloned,
                          lastWaypoints: cloned.map((p) => ({ ...p })),
                          moved: false,
                        };
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        handleRemoveWireBend(selectedConn, idx);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleRemoveWireBend(selectedConn, idx);
                      }}
                    >
                      <title>{`Drag bend point #${idx + 1} to reroute wire · Alt+Click, Double-Click, or Right-Click to remove`}</title>
                      <circle cx={wp.x} cy={wp.y} r={hitR} fill="transparent" />
                      <circle
                        cx={wp.x}
                        cy={wp.y}
                        r={handleR}
                        fill="#FFFFFF"
                        stroke="#0284C7"
                        strokeWidth={strokeW}
                      />
                      <circle
                        cx={wp.x}
                        cy={wp.y}
                        r={handleR * 0.4}
                        fill="#0284C7"
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </g>
            )}

          {/* 6. Active Marquee Selection Box or Freehand Lasso Overlay */}
          {marqueeRect && (marqueeRect.w > 2 || marqueeRect.h > 2) && (() => {
            const pCount = marqueePreview?.compIds.length ?? 0;
            const sCount = marqueePreview?.wireSegments.length ?? 0;
            const hudParts: string[] = [];
            if (pCount > 0) hudParts.push(`${pCount} ${pCount === 1 ? 'part' : 'parts'}`);
            if (sCount > 0) hudParts.push(`${sCount} ${sCount === 1 ? 'seg' : 'segs'}`);
            const hudLabel = hudParts.join(' · ');
            const hudW = Math.max(58, hudLabel.length * 6.2 + 12);
            return (
              <g pointerEvents="none">
                <rect
                  data-testid="selection-marquee"
                  x={marqueeRect.x}
                  y={marqueeRect.y}
                  width={marqueeRect.w}
                  height={marqueeRect.h}
                  fill="rgba(14, 165, 233, 0.14)"
                  stroke="#0284C7"
                  strokeWidth={1.35 / zoom}
                  strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                />
                {hudLabel && (
                  <g
                    transform={`translate(${marqueeRect.x + marqueeRect.w}, ${marqueeRect.y + marqueeRect.h + 4 / zoom}) scale(${1 / zoom})`}
                  >
                    <rect
                      x={-hudW}
                      y={0}
                      width={hudW}
                      height={17}
                      rx={3}
                      fill="#0F172A"
                      fillOpacity={0.92}
                      stroke="#0284C7"
                      strokeWidth={1}
                    />
                    <text
                      x={-hudW / 2}
                      y={11.5}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={600}
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#E0F2FE"
                    >
                      {hudLabel}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}

          {lassoPoints && lassoPoints.length >= 2 && (() => {
            const polyStr = lassoPoints.map((p) => `${p.x},${p.y}`).join(' ');
            const firstPt = lassoPoints[0];
            const lastPt = lassoPoints[lassoPoints.length - 1];
            const pCount = marqueePreview?.compIds.length ?? 0;
            const sCount = marqueePreview?.wireSegments.length ?? 0;
            const hudParts: string[] = [];
            if (pCount > 0) hudParts.push(`${pCount} ${pCount === 1 ? 'part' : 'parts'}`);
            if (sCount > 0) hudParts.push(`${sCount} ${sCount === 1 ? 'seg' : 'segs'}`);
            const hudLabel = hudParts.join(' · ');
            const hudW = Math.max(58, hudLabel.length * 6.2 + 12);
            return (
              <g pointerEvents="none" data-testid="selection-lasso-overlay">
                {lassoPoints.length >= 3 && (
                  <polygon
                    data-testid="selection-lasso"
                    points={polyStr}
                    fill="rgba(14, 165, 233, 0.14)"
                    stroke="none"
                  />
                )}
                <polyline
                  data-testid="selection-lasso-path"
                  points={polyStr}
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth={1.6 / zoom}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <line
                  x1={lastPt.x}
                  y1={lastPt.y}
                  x2={firstPt.x}
                  y2={firstPt.y}
                  stroke="#38BDF8"
                  strokeWidth={1.2 / zoom}
                  strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                  strokeOpacity={0.8}
                />
                <circle
                  cx={firstPt.x}
                  cy={firstPt.y}
                  r={3.2 / zoom}
                  fill="#38BDF8"
                  stroke="#0F172A"
                  strokeWidth={1 / zoom}
                />
                {hudLabel && (
                  <g
                    transform={`translate(${lastPt.x + 8 / zoom}, ${lastPt.y + 8 / zoom}) scale(${1 / zoom})`}
                  >
                    <rect
                      x={0}
                      y={0}
                      width={hudW}
                      height={17}
                      rx={3}
                      fill="#0F172A"
                      fillOpacity={0.92}
                      stroke="#0284C7"
                      strokeWidth={1}
                    />
                    <text
                      x={hudW / 2}
                      y={11.5}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={600}
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#E0F2FE"
                    >
                      {hudLabel}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}

          {/* 7. Wire Probe Snap Ring + Draggable Scope Probe Markers (CH1..CH4) */}
          {probeSnapPreview && (
            <g pointerEvents="none">
              <circle
                cx={probeSnapPreview.target.pos.x}
                cy={probeSnapPreview.target.pos.y}
                r={11}
                fill="rgba(34, 197, 94, 0.18)"
                stroke="#22c55e"
                strokeWidth={1.6}
              />
            </g>
          )}

          {scopeProbes.map((probe) => {
            const PROBE_COLORS = ['#22c55e', '#38bdf8', '#f59e0b', '#f43f5e'] as const;
            const color = PROBE_COLORS[probe.channelSlot] ?? PROBE_COLORS[0];
            const snappedConn = probe.connId
              ? connections.find((c) => c.id === probe.connId)
              : undefined;
            const projected = snappedConn
              ? findNearestPointOnConnections(
                  { x: probe.x, y: probe.y },
                  [snappedConn],
                  1e6,
                  gridSize,
                  false
                )
              : null;
            const ax = projected ? projected.pos.x : probe.x;
            const ay = projected ? projected.pos.y : probe.y;

            const cState = snappedConn ? simSnapshot?.connectionStates[snappedConn.id] : undefined;
            let valText = snappedConn ? 'Clipped' : 'Drag to wire';
            if (snappedConn && cState) {
              if (probe.metric === 'voltage') {
                valText = `${(cState.voltage ?? 0).toFixed(1)}V`;
              } else if (probe.metric === 'current') {
                valText = `${(cState.currentA ?? 0).toFixed(2)}A`;
              } else if (probe.metric === 'pressure') {
                valText = `${(cState.pressureBar ?? 0).toFixed(1)}bar`;
              } else if (probe.metric === 'flow') {
                valText = `${(cState.flowLpm ?? 0).toFixed(1)}L/m`;
              }
            }
            const tagText = `CH${probe.channelSlot + 1} · ${valText}`;
            const tagW = Math.max(68, tagText.length * 5.8 + 20);

            return (
              <g
                key={probe.id}
                onPointerDown={(e) => {
                  if (e.button !== 0 || spaceHeldRef.current) return;
                  e.stopPropagation();
                  probeDragRef.current = { active: true, probeId: probe.id };
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onCycleProbeMetric?.(probe.id);
                }}
                className="cursor-grab active:cursor-grabbing"
              >
                <title>{`Drag CH${probe.channelSlot + 1} probe onto any wire · Double-click to switch metric (V/A/bar)`}</title>
                <circle cx={ax} cy={ay} r={14} fill="transparent" />
                <circle
                  cx={ax}
                  cy={ay}
                  r={snappedConn ? 5.5 : 4.5}
                  fill={color}
                  stroke="#0f172a"
                  strokeWidth={1.6}
                />
                <circle cx={ax} cy={ay} r={1.8} fill="#ffffff" pointerEvents="none" />
                <line
                  x1={ax}
                  y1={ay}
                  x2={ax + 10}
                  y2={ay - 15}
                  stroke={color}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                />
                <g transform={`translate(${ax + 10}, ${ay - 28})`}>
                  <rect
                    x={0}
                    y={0}
                    width={tagW}
                    height={19}
                    rx={4}
                    fill="#0b111a"
                    fillOpacity={0.94}
                    stroke={color}
                    strokeWidth={1.4}
                  />
                  <text
                    x={7}
                    y={12.5}
                    fontSize={9}
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight={700}
                    fill="#f8fafc"
                    pointerEvents="none"
                  >
                    {tagText}
                  </text>
                  {onRemoveProbe && (
                    <g
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onRemoveProbe(probe.id);
                      }}
                      className="cursor-pointer"
                    >
                      <rect x={tagW - 15} y={2} width={13} height={15} fill="transparent" />
                      <text
                        x={tagW - 9}
                        y={12.5}
                        fontSize={10}
                        fontFamily="IBM Plex Mono, monospace"
                        fontWeight={700}
                        fill="#94a3b8"
                      >
                        ×
                      </text>
                    </g>
                  )}
                </g>
              </g>
            );
          })}
        </g>
      </svg>

      {/* CircuitCanvas Header Bar (top-right, keeps top-left marquee drag unobstructed) */}
      <div
        data-testid="circuit-canvas-header"
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-3 right-3 z-20 flex items-center gap-1.5"
      >
        {(onAutoLayoutComps || onCommitMoves) && (
          <button
            type="button"
            data-testid="canvas-auto-layout-btn"
            onClick={() => autoLayoutTargetComps(activeCompIds)}
            disabled={activeCompIds.length < 2}
            title={
              activeCompIds.length < 2
                ? 'Select 2 or more components to Auto-Layout'
                : 'Auto-Layout selected components to minimize wire crossovers and overlaps'
            }
            aria-label="Auto-Layout selected components"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[11px] font-medium text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] hover:border-[var(--fs-accent-border)] shadow-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
            <span>Auto-Layout</span>
          </button>
        )}
        <div
          data-testid="selection-mode-toggle"
          role="group"
          aria-label="Selection Drag Shape"
          className="flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] shadow-lg"
        >
          <button
            type="button"
            data-testid="canvas-select-box-btn"
            onClick={() => handleSetSelectionMode('box')}
            aria-pressed={effectiveSelectionMode === 'box' && activeTool !== 'lasso'}
            title="Selection Box (Marquee) — Click & drag rectangle to select multiple components & wires (Shift adds, Alt toggles)"
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              effectiveSelectionMode === 'box' && activeTool !== 'lasso'
                ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)]'
                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] border border-transparent'
            }`}
          >
            <BoxSelect className="w-3.5 h-3.5 shrink-0" />
            <span>Box</span>
          </button>
          <button
            type="button"
            data-testid="canvas-select-lasso-btn"
            onClick={() => handleSetSelectionMode('lasso')}
            aria-pressed={effectiveSelectionMode === 'lasso'}
            title="Freehand Lasso Selection — Draw a loop around multiple components & wires (Shift adds, Alt toggles)"
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              effectiveSelectionMode === 'lasso'
                ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)]'
                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] border border-transparent'
            }`}
          >
            <LassoSelect className="w-3.5 h-3.5 shrink-0" />
            <span>Lasso</span>
          </button>
        </div>

        <button
          type="button"
          data-testid="export-png-btn"
          onClick={handleExportPngClick}
          disabled={exportingPng}
          title="Export current schematic view as a high-resolution PNG image"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[11px] font-medium text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] hover:border-[var(--fs-accent-border)] shadow-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-wait"
        >
          {exportingPng ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--fs-accent-text)]" />
          ) : (
            <ImageDown className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
          )}
          <span>{exportingPng ? 'Exporting...' : 'Export to PNG'}</span>
        </button>
      </div>

      {/* Contextual Quick Action Bar for Single Component (hidden while circuit is running) */}
      {!simRunning && selectedComp && activeCompIds.length <= 1 && activeConnIds.length === 0 && !wireSession && (() => {
        const isSelectedSensor = SENSOR_TYPES.has(selectedComp.type);
        const isSelectedIndustrial = INDUSTRIAL_SENSOR_TYPES.has(selectedComp.type);
        const isSelectedLimit = LIMIT_SWITCH_TYPES.has(selectedComp.type);
        const selectedSimState = simRunning ? simSnapshot?.componentStates[selectedComp.id] : undefined;
        const selectedSensorStatus = isSelectedSensor
          ? getSensorConnectionStatus(selectedComp, connections, selectedSimState)
          : null;
        const maxDistSlider = Math.max(
          20,
          Math.round(Number(selectedComp.properties.sensing_range_mm ?? 8) * 2.5)
        );
        const curTargetDist = Number(selectedComp.properties.target_distance_mm ?? 25);

        return (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-14 lg:top-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[94%] lg:max-w-[calc(100%-340px)]"
          >
            <div className="flex items-center gap-1 px-2 py-1.5 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-lg text-xs text-[var(--fs-text-2)]">
              <span className="text-[11px] font-medium text-[var(--fs-text-2)] px-1.5 truncate max-w-[140px]">
                {selectedComp.name}
              </span>
              <div className="h-4 w-px bg-[var(--fs-border)]" />

              {isActuatable(selectedComp.type) &&
                (THREE_POS_VALVE_TYPES.has(selectedComp.type) && onUpdateProperties ? (
                  <div className="flex items-center gap-0.5 bg-[var(--fs-input)] p-0.5 rounded border border-[var(--fs-border)]">
                    {[
                      { val: 1, label: 'Extend' },
                      { val: 0, label: 'Center' },
                      { val: -1, label: 'Retract' },
                    ].map((opt) => {
                      const active = Number(selectedComp.properties.valve_pos ?? 0) === opt.val;
                      return (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() =>
                            onUpdateProperties(selectedComp.id, {
                              valve_pos: opt.val,
                              actuated: opt.val !== 0,
                            })
                          }
                          className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-amber-600 text-white'
                              : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onToggleActuation(selectedComp.id)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      selectedComp.properties.actuated
                        ? selectedComp.type === 'estop_nc'
                          ? 'bg-rose-600 text-white hover:bg-rose-500'
                          : 'bg-amber-600 text-white hover:bg-amber-500'
                        : 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] hover:opacity-90 border border-[var(--fs-accent-border)]'
                    }`}
                  >
                    <Zap className="w-3 h-3" />
                    <span>
                      {selectedComp.type === 'estop_nc'
                        ? selectedComp.properties.actuated
                          ? 'Reset E-Stop'
                          : 'Press E-Stop'
                        : selectedComp.type === 'switch_push_nc'
                          ? selectedComp.properties.actuated
                            ? 'Release Switch'
                            : 'Open Switch'
                          : INDUSTRIAL_SENSOR_TYPES.has(selectedComp.type)
                            ? selectedComp.properties.actuated
                              ? 'Remove Target'
                              : 'Simulate Target'
                          : selectedComp.type === 'ssr_module'
                            ? selectedComp.properties.actuated
                              ? 'Release Gate Test'
                              : 'Test SSR Gate'
                            : selectedComp.type === 'switch_toggle' || selectedComp.type === 'switch_push'
                              ? selectedComp.properties.actuated
                                ? 'Open Switch'
                                : 'Close Switch'
                              : selectedComp.properties.actuated
                                ? 'Release'
                                : 'Actuate'}
                    </span>
                  </button>
                ))}

              {isSelectedSensor && (
                <button
                  type="button"
                  onClick={() => setSensorEditorOpen((o) => !o)}
                  aria-expanded={sensorEditorOpen}
                  title="Edit sensor type, wiring parameters, and live data"
                  className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap border ${
                    sensorEditorOpen
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-emerald-500/15 text-[var(--fs-ok-text)] hover:bg-emerald-500/25 border-emerald-500/40'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Sensor Data</span>
                </button>
              )}

              {selectedComp.type === 'plc_8i8o' && onOpenPlcEditor && (
                <button
                  type="button"
                  onClick={() => onOpenPlcEditor(selectedComp.id)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] hover:opacity-90 border border-[var(--fs-accent-border)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>Edit PLC Logic</span>
                </button>
              )}

              {MCU_TYPES.has(selectedComp.type) && onOpenMcuIde && (
                <button
                  type="button"
                  onClick={() => onOpenMcuIde(selectedComp.id)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 border border-cyan-500/40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>Upload Code</span>
                </button>
              )}

              {onOpenInstrumentGraph && (
                <>
                  <button
                    type="button"
                    data-testid="canvas-open-instrument-graph-btn"
                    onClick={() => onOpenInstrumentGraph(selectedComp.id, 'scope')}
                    title="Open live time-domain waveform in 4-Channel Oscilloscope"
                    className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 border border-sky-500/40 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <AudioWaveform className="w-3.5 h-3.5" />
                    <span>Wave</span>
                  </button>
                  <button
                    type="button"
                    data-testid="canvas-open-instrument-fft-btn"
                    onClick={() => onOpenInstrumentGraph(selectedComp.id, 'fft')}
                    title="Open live Harmonic FFT Spectrum & THD analysis for this component"
                    className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-violet-500/15 text-violet-300 hover:bg-violet-500/25 border border-violet-500/40 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>FFT</span>
                  </button>
                </>
              )}

              {onRotateComp && (
                <button
                  type="button"
                  onClick={() => onRotateComp(selectedComp.id, 90)}
                  title="Rotate 90° CW (R) · Shift+R for CCW"
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Rotate</span>
                </button>
              )}
              {onDuplicateComp && (
                <button
                  type="button"
                  onClick={() => onDuplicateComp(selectedComp.id)}
                  title="Duplicate (Ctrl+D)"
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Copy</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onDeleteComp(selectedComp.id)}
                title="Delete (Del)"
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--fs-err-text)] hover:bg-rose-500/20 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Delete</span>
              </button>
            </div>

            {isSelectedSensor && sensorEditorOpen && (
              <div className="w-[380px] max-w-[92vw] bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl p-3 text-[var(--fs-text-1)] space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--fs-border)]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fs-ok-text)]">
                        Sensor &amp; Data Editor
                      </span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                          selectedSensorStatus?.shouldGlowPulse
                            ? 'bg-emerald-500/15 text-[var(--fs-ok-text)] border-emerald-500/40'
                            : selectedSensorStatus?.isConnected
                              ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent-border)]'
                              : 'bg-[var(--fs-elevated)] text-[var(--fs-text-3)] border-[var(--fs-border)]'
                        }`}
                      >
                        {selectedSensorStatus?.shouldGlowPulse
                          ? 'CONNECTED · DETECTING'
                          : selectedSensorStatus?.isConnected
                            ? `WIRED (${Array.from(selectedSensorStatus.connectedPorts).join(',')})`
                            : 'UNWIRED'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSensorEditorOpen(false)}
                    title="Close Sensor Data Editor"
                    className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {onChangeComponentType && (
                  <div>
                    <span className="block text-[10px] font-medium text-[var(--fs-text-3)] mb-1">
                      {isSelectedIndustrial ? 'Sensor Model' : 'Switch Contact Polarity'}
                    </span>
                    {isSelectedIndustrial ? (
                      <div className="grid grid-cols-5 gap-1 bg-[var(--fs-input)] p-1 rounded border border-[var(--fs-border)]">
                        {[
                          { id: 'inductive_sensor', label: 'Induct' },
                          { id: 'capacitive_sensor', label: 'Capac' },
                          { id: 'optical_sensor', label: 'Optical' },
                          { id: 'laser_sensor', label: 'Laser' },
                          { id: 'ir_sensor', label: 'IR' },
                          { id: 'ultrasonic_sensor', label: 'Sonar' },
                          { id: 'pir_sensor', label: 'PIR' },
                          { id: 'ldr_sensor', label: 'LDR' },
                          { id: 'temp_sensor', label: 'LM35' },
                          { id: 'hall_sensor', label: 'Hall' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangeComponentType(selectedComp.id, opt.id)}
                            className={`py-1 px-1 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                              selectedComp.type === opt.id
                                ? 'bg-[var(--fs-accent)] text-white'
                                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-1 bg-[var(--fs-input)] p-1 rounded border border-[var(--fs-border)]">
                        {[
                          { id: 'limit_switch_no', label: 'Reed NO (Normally Open)' },
                          { id: 'limit_switch_nc', label: 'Reed NC (Normally Closed)' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangeComponentType(selectedComp.id, opt.id)}
                            className={`py-1 px-1.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                              selectedComp.type === opt.id
                                ? 'bg-[var(--fs-accent)] text-white'
                                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <label className="block col-span-1">
                    <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Sensor Tag</span>
                    <input
                      type="text"
                      value={String(selectedComp.properties.tag ?? 'B1')}
                      onChange={(e) => onUpdateProperty?.(selectedComp.id, 'tag', e.target.value)}
                      className="w-full px-2 py-1 text-xs font-mono bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                  <label className="block col-span-1">
                    <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Label</span>
                    <input
                      type="text"
                      value={selectedComp.name}
                      onChange={(e) => onUpdateField?.(selectedComp.id, 'name', e.target.value)}
                      className="w-full px-2 py-1 text-xs bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                  <label className="block col-span-1">
                    <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">PLC Input</span>
                    <select
                      value={String(selectedComp.properties.plc_input ?? '')}
                      onChange={(e) =>
                        onUpdateProperty?.(selectedComp.id, 'plc_input', e.target.value)
                      }
                      className="w-full px-1.5 py-1 text-xs font-mono bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    >
                      <option value="">Auto</option>
                      {['I0.0', 'I0.1', 'I0.2', 'I0.3', 'I0.4', 'I0.5', 'I0.6', 'I0.7'].map((addr) => (
                        <option key={addr} value={addr}>
                          {addr}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {isSelectedIndustrial && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Output Stage</span>
                        <select
                          value={String(selectedComp.properties.output_type ?? 'PNP')}
                          onChange={(e) =>
                            onUpdateProperty?.(selectedComp.id, 'output_type', e.target.value)
                          }
                          className="w-full px-2 py-1 text-xs bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                        >
                          <option value="PNP">PNP (Sourcing)</option>
                          <option value="NPN">NPN (Sinking)</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Contact Logic</span>
                        <select
                          value={String(selectedComp.properties.contact_mode ?? 'NO')}
                          onChange={(e) =>
                            onUpdateProperty?.(selectedComp.id, 'contact_mode', e.target.value)
                          }
                          className="w-full px-2 py-1 text-xs bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                        >
                          <option value="NO">NO (Normally Open)</option>
                          <option value="NC">NC (Normally Closed)</option>
                        </select>
                      </label>
                    </div>

                    <div className="bg-[var(--fs-input)] border border-[var(--fs-border)] rounded p-2 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--fs-text-3)]">Target Distance</span>
                        <span className="font-mono tabular-nums text-[var(--fs-accent-text)] font-semibold">
                          {curTargetDist.toFixed(1)} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={maxDistSlider}
                        step={0.5}
                        value={Math.min(maxDistSlider, Math.max(0, curTargetDist))}
                        onChange={(e) => {
                          const dist = Number(e.target.value);
                          const range = Number(selectedComp.properties.sensing_range_mm ?? 8);
                          if (onUpdateProperties) {
                            onUpdateProperties(selectedComp.id, {
                              target_distance_mm: dist,
                              actuated: dist <= range,
                            });
                          } else {
                            onUpdateProperty?.(selectedComp.id, 'target_distance_mm', dist);
                          }
                        }}
                        className="w-full accent-emerald-500 cursor-pointer"
                      />
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <label className="block">
                          <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Sn (mm)</span>
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            value={Number(selectedComp.properties.sensing_range_mm ?? 8)}
                            onChange={(e) =>
                              onUpdateProperty?.(
                                selectedComp.id,
                                'sensing_range_mm',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-surface)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                          />
                        </label>
                        <label className="block">
                          <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Dist (mm)</span>
                          <input
                            type="number"
                            min={0}
                            step={0.5}
                            value={curTargetDist}
                            onChange={(e) =>
                              onUpdateProperty?.(
                                selectedComp.id,
                                'target_distance_mm',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-surface)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                          />
                        </label>
                        <label className="block">
                          <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Hyst (mm)</span>
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={Number(selectedComp.properties.hysteresis_mm ?? 0.5)}
                            onChange={(e) =>
                              onUpdateProperty?.(
                                selectedComp.id,
                                'hysteresis_mm',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-surface)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {(selectedComp.type === 'inductive_sensor' ||
                        selectedComp.type === 'capacitive_sensor') && (
                        <label className="block col-span-2">
                          <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Target Material</span>
                          <select
                            value={String(selectedComp.properties.target_material ?? 'steel')}
                            onChange={(e) =>
                              onUpdateProperty?.(selectedComp.id, 'target_material', e.target.value)
                            }
                            className="w-full px-1.5 py-1 text-xs bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                          >
                            <option value="steel">Steel (Fe360)</option>
                            <option value="aluminum">Aluminum</option>
                            <option value="brass">Brass</option>
                            <option value="plastic">Plastic / PVC</option>
                            <option value="water">Water / Fluid</option>
                            <option value="wood">Wood</option>
                          </select>
                        </label>
                      )}
                      {selectedComp.type === 'capacitive_sensor' && (
                        <label className="block col-span-1">
                          <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Sens (%)</span>
                          <input
                            type="number"
                            min={20}
                            max={200}
                            step={5}
                            value={Number(selectedComp.properties.sensitivity ?? 100)}
                            onChange={(e) =>
                              onUpdateProperty?.(
                                selectedComp.id,
                                'sensitivity',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                          />
                        </label>
                      )}
                      {selectedComp.type === 'optical_sensor' && (
                        <label className="block col-span-3">
                          <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Optical Mode</span>
                          <select
                            value={String(selectedComp.properties.optical_mode ?? 'diffuse')}
                            onChange={(e) =>
                              onUpdateProperty?.(selectedComp.id, 'optical_mode', e.target.value)
                            }
                            className="w-full px-2 py-1 text-xs bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                          >
                            <option value="diffuse">Diffuse Energetic (1.0x)</option>
                            <option value="retroreflective">Retro-Reflective (4.0x)</option>
                            <option value="through_beam">Through-Beam (10.0x)</option>
                          </select>
                        </label>
                      )}
                      {(selectedComp.type === 'laser_sensor' || selectedComp.type === 'ultrasonic_sensor') && (
                        <label className="block col-span-3">
                          <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">
                            Switch Setpoint (mm)
                          </span>
                          <input
                            type="number"
                            min={10}
                            step={10}
                            value={Number(selectedComp.properties.setpoint_mm ?? 300)}
                            onChange={(e) =>
                              onUpdateProperty?.(
                                selectedComp.id,
                                'setpoint_mm',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                          />
                        </label>
                      )}
                      {selectedComp.type === 'ldr_sensor' && (
                        <>
                          <label className="block col-span-2">
                            <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Ambient Light (Lux)</span>
                            <input
                              type="number"
                              min={0}
                              max={5000}
                              step={10}
                              value={Number(selectedComp.properties.light_lux ?? 150)}
                              onChange={(e) =>
                                onUpdateProperty?.(selectedComp.id, 'light_lux', Number(e.target.value))
                              }
                              className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)]"
                            />
                          </label>
                          <label className="block col-span-1">
                            <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Trip (Lux)</span>
                            <input
                              type="number"
                              min={1}
                              max={5000}
                              step={10}
                              value={Number(selectedComp.properties.lux_threshold ?? 400)}
                              onChange={(e) =>
                                onUpdateProperty?.(selectedComp.id, 'lux_threshold', Number(e.target.value))
                              }
                              className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)]"
                            />
                          </label>
                        </>
                      )}
                      {selectedComp.type === 'temp_sensor' && (
                        <>
                          <label className="block col-span-2">
                            <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Ambient Temp (°C)</span>
                            <input
                              type="number"
                              min={-40}
                              max={150}
                              step={1}
                              value={Number(selectedComp.properties.ambient_temp_c ?? 25)}
                              onChange={(e) =>
                                onUpdateProperty?.(selectedComp.id, 'ambient_temp_c', Number(e.target.value))
                              }
                              className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)]"
                            />
                          </label>
                          <label className="block col-span-1">
                            <span className="block text-[10px] text-[var(--fs-text-3)] mb-1">Trip (°C)</span>
                            <input
                              type="number"
                              min={-40}
                              max={150}
                              step={1}
                              value={Number(selectedComp.properties.temp_threshold_c ?? 60)}
                              onChange={(e) =>
                                onUpdateProperty?.(selectedComp.id, 'temp_threshold_c', Number(e.target.value))
                              }
                              className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)]"
                            />
                          </label>
                        </>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="block">
                        <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Min V</span>
                        <input
                          type="number"
                          min={2.5}
                          max={48}
                          step={0.5}
                          value={Number(selectedComp.properties.supply_min_v ?? 3.3)}
                          onChange={(e) =>
                            onUpdateProperty?.(selectedComp.id, 'supply_min_v', Number(e.target.value))
                          }
                          className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Max V</span>
                        <input
                          type="number"
                          min={5}
                          max={60}
                          value={Number(selectedComp.properties.supply_max_v ?? 30)}
                          onChange={(e) =>
                            onUpdateProperty?.(selectedComp.id, 'supply_max_v', Number(e.target.value))
                          }
                          className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Load mA</span>
                        <input
                          type="number"
                          min={10}
                          max={1000}
                          step={10}
                          value={Number(selectedComp.properties.load_max_ma ?? 200)}
                          onChange={(e) =>
                            onUpdateProperty?.(selectedComp.id, 'load_max_ma', Number(e.target.value))
                          }
                          className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                        />
                      </label>
                    </div>
                  </>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <label className="block col-span-1">
                    <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Cylinder Link</span>
                    <select
                      value={String(selectedComp.properties.cylinder_tag ?? '')}
                      onChange={(e) =>
                        onUpdateProperty?.(selectedComp.id, 'cylinder_tag', e.target.value)
                      }
                      className="w-full px-1.5 py-1 text-xs bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    >
                      <option value="">Manual</option>
                      {components
                        .filter((c) => c.type.startsWith('cylinder_'))
                        .map((cyl) => (
                          <option key={cyl.id} value={cyl.name}>
                            {cyl.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="block col-span-1">
                    <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Trigger %</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={5}
                      value={Number(
                        selectedComp.properties.trigger_pos ?? (isSelectedLimit ? 100 : 95)
                      )}
                      onChange={(e) =>
                        onUpdateProperty?.(selectedComp.id, 'trigger_pos', Number(e.target.value))
                      }
                      className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                  <label className="block col-span-1">
                    <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Tol %</span>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      step={1}
                      value={Number(selectedComp.properties.tolerance ?? 6)}
                      onChange={(e) =>
                        onUpdateProperty?.(selectedComp.id, 'tolerance', Number(e.target.value))
                      }
                      className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                </div>

                <label className="block">
                  <span className="block text-[10px] text-[var(--fs-text-3)] mb-0.5">Spec / Notes</span>
                  <input
                    type="text"
                    placeholder="e.g. M12 shielded 24VDC 200mA"
                    value={String(selectedComp.properties.spec_note ?? '')}
                    onChange={(e) =>
                      onUpdateProperty?.(selectedComp.id, 'spec_note', e.target.value)
                    }
                    className="w-full px-2 py-1 text-xs bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </label>
              </div>
            )}
          </div>
        );
      })()}

      {selectedConn && activeCompIds.length === 0 && activeConnIds.length <= 1 && !wireSession && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-14 lg:top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-2.5 py-1.5 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-lg text-xs text-[var(--fs-text-2)] max-w-[94%] lg:max-w-[calc(100%-340px)] overflow-x-auto"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[var(--fs-text-2)]">
            {selectedConn.color && (
              <span
                className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                style={{ backgroundColor: selectedConn.color }}
                title={`Custom wire color: ${selectedConn.color.toUpperCase()}`}
              />
            )}
            Wire {selectedConn.from_port} → {selectedConn.to_port}
          </span>
          {signalTrace.active && (
            <>
              <div className="h-4 w-px bg-[var(--fs-border)]" />
              <span
                data-testid="signal-trace-hud-badge"
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-fuchsia-500/15 border border-fuchsia-500/40 text-[10px] font-mono font-semibold text-fuchsia-300 whitespace-nowrap"
                title="Continuous Signal Trace path highlighted across connected wires and component ports"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: SIGNAL_TRACE_PATH_COLOR }}
                />
                SIGNAL TRACE · {signalTrace.tracedConnIds.size}{' '}
                {signalTrace.tracedConnIds.size === 1 ? 'WIRE' : 'WIRES'} ·{' '}
                {signalTrace.tracedPortKeys.size}{' '}
                {signalTrace.tracedPortKeys.size === 1 ? 'PORT' : 'PORTS'}
              </span>
            </>
          )}
          {selectedConnVisual?.telemetryText && (
            <>
              <div className="h-4 w-px bg-[var(--fs-border)]" />
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[var(--fs-text-1)]">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: selectedConnVisual.baseStroke }}
                />
                {selectedConnVisual.telemetryText}
              </span>
            </>
          )}
          {selectedConn.waypoints && selectedConn.waypoints.length > 0 && (
            <>
              <div className="h-4 w-px bg-[var(--fs-border)]" />
              <span className="text-[11px] font-mono tabular-nums text-[var(--fs-accent-text)] whitespace-nowrap">
                {selectedConn.waypoints.length}{' '}
                {selectedConn.waypoints.length === 1 ? 'bend' : 'bends'}
              </span>
              <button
                type="button"
                data-testid="reset-wire-bends-btn"
                onClick={() => handleResetWireBends(selectedConn)}
                title="Remove manual bend points and restore automatic routing"
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Route
              </button>
            </>
          )}
          {onAutoRouteConnection && (
            <>
              <div className="h-4 w-px bg-[var(--fs-border)]" />
              <button
                type="button"
                data-testid="auto-route-wire-btn"
                onClick={() => onAutoRouteConnection(selectedConn.id)}
                title="Auto-route wire using orthogonal Manhattan routing avoiding component obstacles"
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Route className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                Auto-Route
              </button>
            </>
          )}
          {onAddProbeOnConn && (
            <>
              <div className="h-4 w-px bg-[var(--fs-border)]" />
              <button
                type="button"
                onClick={() =>
                  onAddProbeOnConn(
                    selectedConn.id,
                    getPolylineMidpoint(selectedConn.points) ?? { x: 200, y: 200 }
                  )
                }
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 transition-colors cursor-pointer whitespace-nowrap"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                Probe Wire
              </button>
            </>
          )}
          {onUpdateConnectionZIndex && (
            <>
              <div className="h-4 w-px bg-[var(--fs-border)]" />
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  data-testid="wire-zindex-front-btn"
                  onClick={() => onUpdateConnectionZIndex(selectedConn.id, 'front')}
                  title="Bring wire to front above overlapping wires"
                  className="flex items-center gap-1 px-1.5 py-1 rounded text-[11px] font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Layers className="w-3 h-3" />
                  <span>Front</span>
                </button>
                <button
                  type="button"
                  data-testid="wire-zindex-back-btn"
                  onClick={() => onUpdateConnectionZIndex(selectedConn.id, 'back')}
                  title="Send wire to back below overlapping wires"
                  className="flex items-center gap-1 px-1.5 py-1 rounded text-[11px] font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Back</span>
                </button>
              </div>
            </>
          )}
          <div className="h-4 w-px bg-[var(--fs-border)]" />
          <button
            type="button"
            onClick={() => onDeleteConn(selectedConn.id)}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--fs-err-text)] hover:bg-rose-500/20 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Wire
          </button>
        </div>
      )}

      {/* Contextual Action Hint (bottom-left) */}
      {(wireSession ||
        isCanvasDragActive ||
        activeTool === 'toggle' ||
        (!simRunning &&
          (activeTool === 'wire' ||
            activeTool === 'place' ||
            activeTool === 'lasso' ||
            activeTool === 'annotate'))) && (
        <div
          data-testid={activeTool === 'toggle' ? 'actuate-mode-hint' : undefined}
          role={activeTool === 'toggle' ? 'status' : undefined}
          aria-live={activeTool === 'toggle' ? 'polite' : undefined}
          aria-label={activeTool === 'toggle'
            ? 'Actuate mode. Click a supported valve, switch, sensor, or source once to change its state. Press Escape to select.'
            : undefined}
          className={`absolute bottom-3 left-3 ${activeTool === 'toggle' ? 'max-w-[calc(100%-160px)]' : 'max-w-[calc(100%-320px)]'} truncate text-xs px-3 py-1.5 rounded-md border shadow-md pointer-events-none ${
            wirePreviewFault
              ? 'bg-rose-950/95 text-rose-100 border-rose-500/70'
              : 'bg-[var(--fs-surface)] text-[var(--fs-text-1)] border-[var(--fs-border-strong)]'
          }`}
        >
          {wireSession && wirePreviewFault && `⚠ ${wirePreviewFault.message}`}
          {wireSession &&
            !wirePreviewFault &&
            `Routing from ${wireSession.fromJunction ? 'wire junction' : `port ${wireSession.startPort.label}`}${
              wireSession.waypoints.length > 0
                ? ` (${wireSession.waypoints.length} bend${wireSession.waypoints.length === 1 ? '' : 's'})`
                : ''
            } — Click canvas to place bend · Click port or wire to finish · Backspace / Right-click to undo bend · Esc to cancel`}
          {!wireSession &&
            isCanvasDragActive &&
            ghostDef &&
            `Release to drop ${ghostLabel ?? ghostDef.shortName} onto the grid · R to rotate · Esc to cancel`}
          {!simRunning &&
            !wireSession &&
            !isCanvasDragActive &&
            activeTool === 'lasso' &&
            'Click and drag a freehand loop around parts and wires to select · Hold Shift to add · Esc to cancel'}
          {!simRunning &&
            !wireSession &&
            !isCanvasDragActive &&
            activeTool === 'wire' &&
            'Click any port dot or existing wire to start routing'}
          {!simRunning &&
            !wireSession &&
            !isCanvasDragActive &&
            activeTool === 'place' &&
            (ghostDef
              ? `Click on the grid to place ${ghostLabel ?? ghostDef.shortName} · R to rotate · Hold Shift for multiple · Esc to cancel`
              : 'Choose a part from the left library')}
          {!wireSession &&
            !isCanvasDragActive &&
            activeTool === 'toggle' &&
            'ACTUATE MODE · Click once · Esc to exit'}
          {!simRunning &&
            !wireSession &&
            !isCanvasDragActive &&
            activeTool === 'annotate' &&
            'Click anywhere on the canvas to place a text label or note annotation'}
        </div>
      )}

      {/* Interactive Heat Map Legend & Top 3 High-Stress Components Overlay */}
      {heatMapEnabled && (
        <HeatMapLegendOverlay
          simMode={simMode}
          simTime={simSnapshot ? simSnapshot.time : null}
          heatMapFocus={heatMapFocus}
          heatMapConfig={heatMapConfig}
          activeTierFilter={heatTierFilter}
          severityCounts={heatAnalysis.severityCounts}
          topComponents={heatAnalysis.topComponents}
          collapsed={heatLegendCollapsed}
          onToggleCollapse={() => setHeatLegendCollapsed((v) => !v)}
          onClose={onToggleHeatMap}
          onChangeFocus={onChangeHeatMapFocus}
          onToggleTierFilter={(sev) =>
            setHeatTierFilter((cur) => (cur === sev ? null : sev))
          }
          onSelectComponent={(compId) => onSelectComp(compId)}
          onHoverComponent={setHoveredHeatCompId}
        />
      )}

      {/* Floating Canvas Pin Labels + Grid-Snap + Heat + Zoom & Fit Controls (bottom-right) */}
      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5">
        {onTogglePinLabels && (
          <button
            type="button"
            data-testid="toggle-pin-labels-btn"
            onClick={onTogglePinLabels}
            aria-pressed={showPinLabels}
            title={
              showPinLabels
                ? 'Hide component names and pin labels (P, T, 1, 2) (L)'
                : 'Show component names and pin labels (P, T, 1, 2) (L)'
            }
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg transition-colors whitespace-nowrap cursor-pointer ${
              showPinLabels
                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                : 'bg-[var(--fs-surface)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Pins</span>
          </button>
        )}
        {onToggleHeatMap && (
          <button
            type="button"
            onClick={onToggleHeatMap}
            aria-pressed={heatMapEnabled}
            title="Toggle 2D Heat Map bottleneck overlay (H)"
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg transition-colors whitespace-nowrap cursor-pointer ${
              heatMapEnabled
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                : 'bg-[var(--fs-surface)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Heat</span>
          </button>
        )}
        {(onToggleSnapToGrid || onGridSizeChange) && (
          <div className="flex items-center gap-0.5 p-1 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-lg text-[var(--fs-text-2)]">
            {onToggleSnapToGrid && (
              <button
                type="button"
                onClick={onToggleSnapToGrid}
                aria-pressed={snapToGrid}
                title="Grid Snap (G): Aligns placed components, drags, and wire bends to the selected grid spacing (10px / 20px / 40px)"
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  snapToGrid
                    ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)]'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] border border-transparent'
                }`}
              >
                <Magnet className="w-3.5 h-3.5" />
                <span>Snap</span>
              </button>
            )}
            {onGridSizeChange && (
              <>
                <div className="h-4 w-px bg-[var(--fs-border)] mx-0.5" />
                {([10, 20, 40] as GridSizePx[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => onGridSizeChange(sz)}
                    title={`Set grid spacing to ${sz}px`}
                    className={`px-1.5 py-1 rounded text-[10px] font-mono tabular-nums transition-colors cursor-pointer ${
                      gridSize === sz
                        ? 'bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] font-semibold'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </>
            )}
          </div>
        )}

        {(onZoomIn || onZoomOut || onFitView) && (
          <div className="flex items-center gap-0.5 p-1 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-lg text-[var(--fs-text-2)]">
            {onZoomOut && (
              <button
                type="button"
                onClick={onZoomOut}
                title="Zoom Out"
                className="p-1.5 rounded hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)] transition-colors cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
            )}
            <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-2)] w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            {onZoomIn && (
              <button
                type="button"
                onClick={onZoomIn}
                title="Zoom In"
                className="p-1.5 rounded hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)] transition-colors cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            )}
            {onFitView && (
              <>
                <div className="h-4 w-px bg-[var(--fs-border)] mx-0.5" />
                <button
                  type="button"
                  data-testid="canvas-fit-view-btn"
                  onClick={onFitView}
                  title="Fit Circuit to Screen (F / Ctrl+0)"
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)] transition-colors cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Fit</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Bulk Multi-Selection Contextual Quick Action Bar (hidden while circuit is running) */}
      {!simRunning && activeCompIds.length + activeConnIds.length > 1 && !wireSession && (() => {
        const compCount = activeCompIds.length;
        const connCount = activeConnIds.length;
        const segCount = selectedWireSegments.length;
        const summaryParts: string[] = [];
        if (compCount > 0) summaryParts.push(`${compCount} ${compCount === 1 ? 'part' : 'parts'}`);
        if (connCount > 0) {
          summaryParts.push(
            segCount > 0
              ? `${connCount} ${connCount === 1 ? 'wire' : 'wires'} (${segCount} seg)`
              : `${connCount} ${connCount === 1 ? 'wire' : 'wires'}`
          );
        }

        return (
          <div
            data-testid="bulk-selection-bar"
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-14 lg:top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2.5 py-1.5 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-lg text-xs text-[var(--fs-text-2)] max-w-[94%] lg:max-w-[calc(100%-340px)] overflow-x-auto"
          >
            <span className="text-[11px] font-medium text-[var(--fs-text-2)] px-1 font-mono tabular-nums whitespace-nowrap shrink-0">
              {summaryParts.join(' · ')}
            </span>
            <div className="h-4 w-px bg-[var(--fs-border)] shrink-0" />
            {selectedConnIds.length > 0 && onAutoRouteWires && (
              <>
                <button
                  type="button"
                  onClick={() => onAutoRouteWires(selectedConnIds)}
                  title="Auto-route selected wires using orthogonal Manhattan routing avoiding obstacles"
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Route className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                  <span>Auto-Route ({selectedConnIds.length})</span>
                </button>
                <div className="h-4 w-px bg-[var(--fs-border)] shrink-0" />
              </>
            )}
            {compCount > 0 && (onRotateComps || onRotateComp) && (
              <>
                <button
                  type="button"
                  onClick={() => rotateTargetComps(activeCompIds, 90)}
                  title="Rotate selected components 90° CW (R)"
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Rotate 90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => rotateTargetComps(activeCompIds, -90)}
                  title="Rotate selected components 90° CCW (Shift+R)"
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">CCW</span>
                </button>
              </>
            )}
            {compCount >= 2 && (onAutoLayoutComps || onCommitMoves) && (
              <button
                type="button"
                data-testid="bulk-auto-layout-btn"
                onClick={() => autoLayoutTargetComps(activeCompIds)}
                title="Heuristically arrange selected components to minimize wire crossovers and overlaps"
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[var(--fs-accent-text)] hover:bg-[var(--fs-accent-soft)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Auto-Layout</span>
              </button>
            )}
            {compCount >= 2 && (
              <>
                <div className="h-4 w-px bg-[var(--fs-border)] shrink-0" />
                <div
                  data-testid="bulk-align-toolbar"
                  role="group"
                  aria-label="Align selected components"
                  className="flex items-center gap-0.5 shrink-0"
                >
                  {(
                    [
                      {
                        id: 'left' as const,
                        label: 'Align Left',
                        testId: 'align-left-btn',
                        Icon: AlignHorizontalJustifyStart,
                      },
                      {
                        id: 'center' as const,
                        label: 'Align Center',
                        testId: 'align-center-btn',
                        Icon: AlignHorizontalJustifyCenter,
                      },
                      {
                        id: 'right' as const,
                        label: 'Align Right',
                        testId: 'align-right-btn',
                        Icon: AlignHorizontalJustifyEnd,
                      },
                      {
                        id: 'top' as const,
                        label: 'Align Top',
                        testId: 'align-top-btn',
                        Icon: AlignVerticalJustifyStart,
                      },
                      {
                        id: 'bottom' as const,
                        label: 'Align Bottom',
                        testId: 'align-bottom-btn',
                        Icon: AlignVerticalJustifyEnd,
                      },
                    ] as const
                  ).map(({ id, label, testId, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      data-testid={testId}
                      onClick={() => alignTargetComps(activeCompIds, id)}
                      title={label}
                      aria-label={label}
                      className="p-1.5 rounded text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer shrink-0"
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              </>
            )}
            {compCount > 0 && (onDuplicateSelection || (compCount === 1 && onDuplicateComp)) && (
              <button
                type="button"
                onClick={() => {
                  if (onDuplicateSelection) {
                    onDuplicateSelection(activeCompIds, activeConnIds);
                  } else if (compCount === 1 && onDuplicateComp) {
                    onDuplicateComp(activeCompIds[0]);
                  }
                }}
                title="Duplicate selected (Ctrl+D)"
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Duplicate</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => deleteTargetSelection(activeCompIds, activeConnIds)}
              title="Delete selected components and wires (Del)"
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--fs-err-text)] hover:bg-rose-500/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (onClearSelection) onClearSelection();
                else applySelection([], [], []);
              }}
              title="Clear selection (Esc)"
              aria-label="Clear selection"
              className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })()}

      {/* Right-Click Canvas, Component & Wire Context Menu */}
      {contextMenu && (() => {
        const liveComps = contextMenu.targetCompIds.filter((id) =>
          components.some((c) => c.id === id)
        );
        const liveConns = contextMenu.targetConnIds.filter((id) =>
          connections.some((c) => c.id === id)
        );
        const primaryComp =
          (contextMenu.primaryCompId
            ? components.find((c) => c.id === contextMenu.primaryCompId)
            : null) ??
          (liveComps.length > 0 ? components.find((c) => c.id === liveComps[0]) ?? null : null);
        const singleConn =
          liveComps.length === 0 && liveConns.length === 1
            ? connections.find((c) => c.id === liveConns[0]) ?? null
            : null;
        const hasAnyTarget = liveComps.length > 0 || liveConns.length > 0;

        const headerLabel = (() => {
          if (liveComps.length === 1 && liveConns.length === 0) {
            return primaryComp?.name ?? 'Component';
          }
          if (singleConn) {
            return `Wire ${singleConn.from_port} → ${singleConn.to_port}`;
          }
          const parts: string[] = [];
          if (liveComps.length > 0) {
            parts.push(`${liveComps.length} ${liveComps.length === 1 ? 'Part' : 'Parts'}`);
          }
          if (liveConns.length > 0) {
            parts.push(`${liveConns.length} ${liveConns.length === 1 ? 'Wire' : 'Wires'}`);
          }
          return parts.join(' · ');
        })();

        return (
          <div
            ref={contextMenuRef}
            role="menu"
            data-testid="canvas-context-menu"
            aria-label="Circuit component actions"
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="absolute z-40 w-56 bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl py-1 text-xs text-[var(--fs-text-1)]"
          >
            {hasAnyTarget ? (
              <>
                <div className="px-3 py-1.5 border-b border-[var(--fs-border)] flex items-center justify-between gap-2 text-[11px] text-[var(--fs-text-3)]">
                  <span className="font-medium text-[var(--fs-text-2)] truncate">
                    {headerLabel}
                  </span>
                  {liveComps.length === 1 && liveConns.length === 0 && primaryComp && (
                    <span className="font-mono tabular-nums text-[10px] shrink-0">
                      {primaryComp.rotation || 0}°
                    </span>
                  )}
                </div>

                {liveComps.length > 0 && (onRotateComp || onRotateComps) && (
                  <div className="py-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        rotateTargetComps(liveComps, 90);
                        setContextMenu(null);
                      }}
                      className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        <RotateCw className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                        <span>Rotate 90° CW</span>
                      </span>
                      <kbd className="font-mono text-[10px] text-[var(--fs-text-4)]">R</kbd>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        rotateTargetComps(liveComps, -90);
                        setContextMenu(null);
                      }}
                      className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        <RotateCcw className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                        <span>Rotate 90° CCW</span>
                      </span>
                      <kbd className="font-mono text-[10px] text-[var(--fs-text-4)]">Shift+R</kbd>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        rotateTargetComps(liveComps, 180);
                        setContextMenu(null);
                      }}
                      className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        <RotateCw className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                        <span>Rotate 180°</span>
                      </span>
                    </button>
                  </div>
                )}

                {singleConn && (
                  <div className="py-1">
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="ctx-add-wire-bend"
                      onClick={() => {
                        const targetPt =
                          contextMenu.scenePt ??
                          getPolylineMidpoint(singleConn.points) ??
                          { x: 200, y: 200 };
                        handleAddWireBendAtPoint(singleConn, targetPt);
                        setContextMenu(null);
                      }}
                      className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                      <span>Add Bend Point Here</span>
                    </button>

                    {singleConn.waypoints && singleConn.waypoints.length > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="ctx-reset-wire-route"
                        onClick={() => {
                          handleResetWireBends(singleConn);
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                        <span>Reset Auto-Route</span>
                      </button>
                    )}

                    {onAddProbeOnConn && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onAddProbeOnConn(
                            singleConn.id,
                            getPolylineMidpoint(singleConn.points) ?? { x: 200, y: 200 }
                          );
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <LocateFixed className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Probe Wire</span>
                      </button>
                    )}
                  </div>
                )}

                {liveComps.length === 1 && primaryComp && (
                  <div className="py-1 border-t border-[var(--fs-border)]">
                    {isActuatable(primaryComp.type) && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onToggleActuation(primaryComp.id);
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>{primaryComp.properties.actuated ? 'Release / Deactivate' : 'Actuate / Toggle'}</span>
                      </button>
                    )}

                    {MCU_TYPES.has(primaryComp.type) && onOpenMcuIde && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onOpenMcuIde(primaryComp.id);
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FileCode2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>Upload Code</span>
                      </button>
                    )}

                    {primaryComp.type === 'plc_8i8o' && onOpenPlcEditor && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onOpenPlcEditor(primaryComp.id);
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Cpu className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                        <span>Edit PLC Logic</span>
                      </button>
                    )}
                  </div>
                )}

                {liveComps.length > 0 && (onDuplicateSelection || (liveComps.length === 1 && onDuplicateComp)) && (
                  <div className="py-1 border-t border-[var(--fs-border)]">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        if (onDuplicateSelection) {
                          onDuplicateSelection(liveComps, liveConns);
                        } else if (liveComps.length === 1 && onDuplicateComp) {
                          onDuplicateComp(liveComps[0]);
                        }
                        setContextMenu(null);
                      }}
                      className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        <Copy className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                        <span>{liveComps.length > 1 ? `Duplicate (${liveComps.length})` : 'Duplicate'}</span>
                      </span>
                      <kbd className="font-mono text-[10px] text-[var(--fs-text-4)]">Ctrl+D</kbd>
                    </button>
                  </div>
                )}

                <div className="py-1 border-t border-[var(--fs-border)]">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      deleteTargetSelection(liveComps, liveConns);
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left text-[var(--fs-err-text)] hover:bg-rose-500/15 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {liveComps.length + liveConns.length > 1
                          ? `Delete Selected (${liveComps.length + liveConns.length})`
                          : 'Delete'}
                      </span>
                    </span>
                    <kbd className="font-mono text-[10px] opacity-75">Del</kbd>
                  </button>
                </div>
              </>
            ) : (
              <div className="py-1">
                {(components.length > 0 || connections.length > 0) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      applySelection(
                        components.map((c) => c.id),
                        connections.map((c) => c.id),
                        []
                      );
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <Layers className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                      <span>Select All</span>
                    </span>
                    <kbd className="font-mono text-[10px] text-[var(--fs-text-4)]">Ctrl+A</kbd>
                  </button>
                )}
                {onFitView && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onFitView();
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <Maximize2 className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                      <span>Fit Circuit to View</span>
                    </span>
                    <kbd className="font-mono text-[10px] text-[var(--fs-text-4)]">Ctrl+0</kbd>
                  </button>
                )}
                {onToggleSnapToGrid && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleSnapToGrid();
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <Magnet className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                      <span>{snapToGrid ? 'Disable Grid Snap' : 'Enable Grid Snap'}</span>
                    </span>
                    <kbd className="font-mono text-[10px] text-[var(--fs-text-4)]">G</kbd>
                  </button>
                )}
                {onTogglePinLabels && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onTogglePinLabels();
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <Tag className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                      <span>{showPinLabels ? 'Hide Pins & Names' : 'Show Pins & Names'}</span>
                    </span>
                    <kbd className="font-mono text-[10px] text-[var(--fs-text-4)]">L</kbd>
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
};
