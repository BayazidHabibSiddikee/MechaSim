import { CircuitData, SimMode } from '../../types/circuit';
import { ImportedCadModel } from '../cad/types';

export type FsNodeKind = 'folder' | 'circuit' | 'cad' | 'telemetry';

export interface FsNode {
  id: string;
  parentId: string | null;
  name: string;
  kind: FsNodeKind;
  extension?: string; // '.ct', '.json', '.FCStd', '.f3d', '.sldprt', '.step', '.csv', etc.
  createdAt?: string;
  updatedAt: string;
  sizeBytes?: number;
  simMode?: SimMode;
  /** Optional cached mini-map thumbnail SVG/PNG data URL */
  thumbnailDataUrl?: string;
  /** Stored circuit schematic for kind === 'circuit' (.ct / .json) */
  circuitData?: CircuitData;
  /** Stored parsed CAD asset for kind === 'cad' */
  cadModel?: ImportedCadModel;
  /** Stored plain text (CSV telemetry, notes, SVG) for kind === 'telemetry' */
  textContent?: string;
}

export interface FluidSimProject {
  id: string;
  name: string;
  fileName: string; // e.g. 'Hydraulics_Lab.prj'
  version: string;
  createdAt: string;
  updatedAt: string;
  nodes: Record<string, FsNode>;
  openTabIds: string[];
  activeTabId: string | null;
  /** Most recently opened circuit node IDs, ordered newest-first (max 5). */
  recentCircuitIds?: string[];
}
