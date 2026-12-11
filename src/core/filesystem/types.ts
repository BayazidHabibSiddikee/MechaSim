import { CircuitData, SimMode } from '../../types/circuit';
import { PLCProgram } from '../../plc/types';
import { ImportedCadModel } from '../cad/types';
import { PcbDocument } from '../ecad/pcbDocument';

export type FsNodeKind = 'folder' | 'circuit' | 'plc' | 'cad' | 'telemetry';

export interface FsNode {
  thumbnailDataUrl?: string;
  id: string;
  parentId: string | null;
  name: string;
  kind: FsNodeKind;
  extension?: string; // '.ct', '.plc', '.json', '.FCStd', '.f3d', '.sldprt', '.step', '.csv', etc.
  updatedAt: string;
  sizeBytes?: number;
  simMode?: SimMode;
  /** Stored circuit schematic for kind === 'circuit' (.ct / .json) */
  circuitData?: CircuitData;
  /** Stored IEC 61131-3 Ladder program for kind === 'plc' (.plc) */
  plcProgram?: PLCProgram;
  /** True when this PLC document has been saved/named in the PLC file system (false = blank draft) */
  plcSaved?: boolean;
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
  openPlcTabIds?: string[];
  activePlcTabId?: string | null;
  /** Most recently opened circuit node IDs, ordered newest-first (max 5). */
  recentCircuitIds?: string[];
  /** Board documents keyed by the schematic node that produced them. */
  pcbDocuments?: Record<string, PcbDocument>;
}
