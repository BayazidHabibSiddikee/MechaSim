import { RefObject, useCallback, useState } from 'react';
import { CircuitComponent, Point } from '../types/circuit';

export function useViewport(
  svgRef: RefObject<SVGSVGElement | null>,
  getComponents: () => CircuitComponent[]
) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 40, y: 20 });
  const [cursorPos, setCursorPos] = useState<Point>({ x: 0, y: 0 });

  const zoomIn = useCallback(() => {
    setZoom((z) => Math.min(3.5, z * 1.2));
  }, []);

  const zoomOut = useCallback(() => {
    setZoom((z) => Math.max(0.25, z / 1.2));
  }, []);

  const handleZoomChange = useCallback((nextZoom: number, nextPan: Point) => {
    setZoom(nextZoom);
    setPan(nextPan);
  }, []);

  const fitView = useCallback(() => {
    const svg = svgRef.current;
    const comps = getComponents();
    if (!svg || comps.length === 0) {
      setZoom(1);
      setPan({ x: 40, y: 20 });
      return;
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const xs = comps.map((c) => c.x);
    const ys = comps.map((c) => c.y);
    const maxXs = comps.map((c) => c.x + c.width);
    const maxYs = comps.map((c) => c.y + c.height);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...maxXs);
    const maxY = Math.max(...maxYs);
    const cw = Math.max(200, maxX - minX + 140);
    const ch = Math.max(200, maxY - minY + 140);
    const nextZoom = Math.max(0.35, Math.min(1.5, Math.min(rect.width / cw, rect.height / ch)));
    setZoom(nextZoom);
    setPan({
      x: (rect.width - (minX + maxX) * nextZoom) / 2,
      y: (rect.height - (minY + maxY) * nextZoom) / 2,
    });
  }, [svgRef, getComponents]);

  return {
    zoom,
    pan,
    cursorPos,
    setPan,
    setCursorPos,
    zoomIn,
    zoomOut,
    handleZoomChange,
    fitView,
  };
}
