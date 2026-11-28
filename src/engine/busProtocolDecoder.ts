import { McuBoardSpec } from './mcuEngine';
import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimulationSnapshot,
} from '../types/circuit';

export type BusProtocolType = 'I2C' | 'SPI';
export type BusDirection = 'WRITE' | 'READ' | 'FULL_DUPLEX';

export interface BusLineBinding {
  role: 'SDA' | 'SCL' | 'SCK' | 'MOSI' | 'MISO' | 'CS';
  pinLabel: string;
  connId: string | null;
  peerLabel: string | null;
  connected: boolean;
}

export interface McuBusTopology {
  i2c: {
    sda: BusLineBinding | null;
    scl: BusLineBinding | null;
    wiredCount: number;
  };
  spi: {
    sck: BusLineBinding | null;
    mosi: BusLineBinding | null;
    miso: BusLineBinding | null;
    cs: BusLineBinding | null;
    wiredCount: number;
  };
}

export interface BusPacket {
  id: number;
  timestampSec: number;
  protocol: BusProtocolType;
  sourceBus: string;
  peerSummary: string;
  addressHex: string;
  direction: BusDirection;
  ackStatus: 'ACK' | 'NACK' | 'OK';
  dataBytes: number[];
  misoBytes?: number[];
  hexSummary: string;
  asciiSummary: string;
  synthetic?: boolean;
}

export interface BusLineLevels {
  sda?: boolean | null;
  scl?: boolean | null;
  cs?: boolean | null;
  sck?: boolean | null;
  mosi?: boolean | null;
  miso?: boolean | null;
}

export interface I2cDecoderState {
  prevSda: boolean;
  prevScl: boolean;
  initialized: boolean;
  inFrame: boolean;
  bitShift: number;
  bitCount: number;
  expectingAck: boolean;
  bytes: number[];
  acks: boolean[];
}

export interface SpiDecoderState {
  prevCs: boolean;
  prevSck: boolean;
  initialized: boolean;
  inFrame: boolean;
  mosiShift: number;
  misoShift: number;
  bitCount: number;
  mosiBytes: number[];
  misoBytes: number[];
}

export interface BusDecoderState {
  nextPacketId: number;
  i2c: I2cDecoderState;
  spi: SpiDecoderState;
}

export function createBusDecoderState(): BusDecoderState {
  return {
    nextPacketId: 1,
    i2c: {
      prevSda: true,
      prevScl: true,
      initialized: false,
      inFrame: false,
      bitShift: 0,
      bitCount: 0,
      expectingAck: false,
      bytes: [],
      acks: [],
    },
    spi: {
      prevCs: true,
      prevSck: false,
      initialized: false,
      inFrame: false,
      mosiShift: 0,
      misoShift: 0,
      bitCount: 0,
      mosiBytes: [],
      misoBytes: [],
    },
  };
}

function matchPinRole(
  pin: { label: string; altFunction?: string },
  pattern: RegExp
): boolean {
  const hay = `${pin.altFunction ?? ''} ${pin.label}`;
  return pattern.test(hay);
}

function resolveBinding(
  role: BusLineBinding['role'],
  pinLabel: string | undefined,
  mcuId: string | undefined,
  compMap: Map<string, CircuitComponent>,
  connections: CircuitConnection[]
): BusLineBinding | null {
  if (!pinLabel) return null;
  if (!mcuId) {
    return {
      role,
      pinLabel,
      connId: null,
      peerLabel: null,
      connected: false,
    };
  }
  const conn = connections.find(
    (c) =>
      (c.from_component === mcuId && c.from_port === pinLabel) ||
      (c.to_component === mcuId && c.to_port === pinLabel)
  );
  if (!conn) {
    return {
      role,
      pinLabel,
      connId: null,
      peerLabel: null,
      connected: false,
    };
  }
  const peerId = conn.from_component === mcuId ? conn.to_component : conn.from_component;
  const peerPort = conn.from_component === mcuId ? conn.to_port : conn.from_port;
  const peerComp = compMap.get(peerId);
  return {
    role,
    pinLabel,
    connId: conn.id,
    peerLabel: peerComp ? `${peerComp.name}.${peerPort}` : `${peerId}.${peerPort}`,
    connected: true,
  };
}

export function discoverMcuBusTopology(
  mcuComp: CircuitComponent | null,
  spec: McuBoardSpec,
  components: CircuitComponent[],
  connections: CircuitConnection[]
): McuBusTopology {
  const compMap = new Map<string, CircuitComponent>(components.map((c) => [c.id, c]));
  const mcuId = mcuComp?.id;

  const findPin = (regex: RegExp): string | undefined => {
    // Prefer pins that actually have a connection on the schematic first
    if (mcuId) {
      const wiredPin = spec.pins.find(
        (p) =>
          matchPinRole(p, regex) &&
          connections.some(
            (c) =>
              (c.from_component === mcuId && c.from_port === p.label) ||
              (c.to_component === mcuId && c.to_port === p.label)
          )
      );
      if (wiredPin) return wiredPin.label;
    }
    return spec.pins.find((p) => matchPinRole(p, regex))?.label;
  };

  const sdaPin = findPin(/\b(?:I2C\d*_)?SDA\b|\/SDA\b|\bSDA\//i);
  const sclPin = findPin(/\b(?:I2C\d*_)?SCL\b|\/SCL\b|\bSCL\//i);

  const sckPin = findPin(
    /\b[HVF]?SPI\d*_CLK\b|\b(?:[HVF]?SPI\d*_?)?(?:SCK|SPICLK)\d*\b|\/SCK\b|\bSCK\//i
  );
  const mosiPin = findPin(/(?:[HVF]?SPI\d*_?)?MOSI\d*\b|\bFSPID\b|\bSPI\d*_TX\b/i);
  const misoPin = findPin(/(?:[HVF]?SPI\d*_?)?MISO\d*\b|\bFSPIQ\b|\bSPI\d*_RX\b/i);
  const csPin = findPin(/(?:[HVF]?SPI\d*_?)?(?:CS|SS|NSS)\d*\b|\bFSPICS\b|\bSS~/i);

  const sda = resolveBinding('SDA', sdaPin, mcuId, compMap, connections);
  const scl = resolveBinding('SCL', sclPin, mcuId, compMap, connections);
  const sck = resolveBinding('SCK', sckPin, mcuId, compMap, connections);
  const mosi = resolveBinding('MOSI', mosiPin, mcuId, compMap, connections);
  const miso = resolveBinding('MISO', misoPin, mcuId, compMap, connections);
  const cs = resolveBinding('CS', csPin, mcuId, compMap, connections);

  return {
    i2c: {
      sda,
      scl,
      wiredCount: [sda, scl].filter((b) => b?.connected).length,
    },
    spi: {
      sck,
      mosi,
      miso,
      cs,
      wiredCount: [sck, mosi, miso, cs].filter((b) => b?.connected).length,
    },
  };
}

function formatHexBytes(bytes: number[]): string {
  return bytes.map((b) => `0x${(b & 0xff).toString(16).toUpperCase().padStart(2, '0')}`).join(' ');
}

function formatAsciiPreview(bytes: number[]): string {
  if (bytes.length === 0) return '—';
  const chars = bytes.map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'));
  return chars.join('');
}

function finalizeI2cFrame(
  state: BusDecoderState,
  topology: McuBusTopology,
  timestampSec: number,
  synthetic: boolean
): BusPacket | null {
  const i2c = state.i2c;
  if (i2c.bytes.length === 0) return null;

  const addrByte = i2c.bytes[0];
  const addr7 = (addrByte >> 1) & 0x7f;
  const isRead = (addrByte & 0x01) === 1;
  const payload = i2c.bytes.slice(1);
  const allAcked = i2c.acks.length > 0 && i2c.acks.every(Boolean);
  const ackStatus: BusPacket['ackStatus'] = i2c.acks.length === 0 ? 'NACK' : allAcked ? 'ACK' : 'NACK';

  const peers = [topology.i2c.sda?.peerLabel, topology.i2c.scl?.peerLabel].filter(Boolean);
  const peerSummary = peers.length > 0 ? Array.from(new Set(peers)).join(', ') : 'I2C Bus';
  const linesLabel = `${topology.i2c.sda?.pinLabel ?? 'SDA'}/${topology.i2c.scl?.pinLabel ?? 'SCL'}`;

  const packet: BusPacket = {
    id: state.nextPacketId++,
    timestampSec,
    protocol: 'I2C',
    sourceBus: linesLabel,
    peerSummary,
    addressHex: `0x${addr7.toString(16).toUpperCase().padStart(2, '0')}`,
    direction: isRead ? 'READ' : 'WRITE',
    ackStatus,
    dataBytes: payload,
    hexSummary: payload.length > 0 ? formatHexBytes(payload) : '(Addr Only)',
    asciiSummary: formatAsciiPreview(payload),
    synthetic,
  };
  return packet;
}

function finalizeSpiFrame(
  state: BusDecoderState,
  topology: McuBusTopology,
  timestampSec: number,
  synthetic: boolean
): BusPacket | null {
  const spi = state.spi;
  if (spi.mosiBytes.length === 0 && spi.misoBytes.length === 0) return null;

  const peers = [
    topology.spi.sck?.peerLabel,
    topology.spi.mosi?.peerLabel,
    topology.spi.miso?.peerLabel,
    topology.spi.cs?.peerLabel,
  ].filter(Boolean);
  const peerSummary = peers.length > 0 ? Array.from(new Set(peers)).join(', ') : 'SPI Bus';
  const csLabel = topology.spi.cs?.pinLabel ?? 'CS';

  return {
    id: state.nextPacketId++,
    timestampSec,
    protocol: 'SPI',
    sourceBus: `${topology.spi.sck?.pinLabel ?? 'SCK'}/${topology.spi.mosi?.pinLabel ?? 'MOSI'}`,
    peerSummary,
    addressHex: `${csLabel} LOW`,
    direction: 'FULL_DUPLEX',
    ackStatus: 'OK',
    dataBytes: [...spi.mosiBytes],
    misoBytes: [...spi.misoBytes],
    hexSummary: `MOSI: ${formatHexBytes(spi.mosiBytes)}${
      spi.misoBytes.length > 0 ? ` · MISO: ${formatHexBytes(spi.misoBytes)}` : ''
    }`,
    asciiSummary: formatAsciiPreview(spi.mosiBytes),
    synthetic,
  };
}

/**
 * Feeds one digital logic sample into the stateful I2C + SPI edge-triggered protocol decoders.
 * Emits any completed I2C or SPI transaction packets decoded on STOP / Repeated-START / CS rising edges.
 */
export function stepBusLogicSample(
  state: BusDecoderState,
  lines: BusLineLevels,
  topology: McuBusTopology,
  timestampSec: number,
  synthetic = false
): BusPacket[] {
  const emitted: BusPacket[] = [];

  // 1. Synchronous I2C edge state machine
  if (lines.sda !== undefined && lines.sda !== null && lines.scl !== undefined && lines.scl !== null) {
    const sda = lines.sda;
    const scl = lines.scl;
    const i2c = state.i2c;

    if (!i2c.initialized) {
      i2c.prevSda = sda;
      i2c.prevScl = scl;
      i2c.initialized = true;
    } else {
      const startCond = i2c.prevScl && scl && i2c.prevSda && !sda;
      const stopCond = i2c.prevScl && scl && !i2c.prevSda && sda;
      const sclRising = !i2c.prevScl && scl;

      if (startCond) {
        if (i2c.inFrame && i2c.bytes.length > 0) {
          const pkt = finalizeI2cFrame(state, topology, timestampSec, synthetic);
          if (pkt) emitted.push(pkt);
        }
        i2c.inFrame = true;
        i2c.bitShift = 0;
        i2c.bitCount = 0;
        i2c.expectingAck = false;
        i2c.bytes = [];
        i2c.acks = [];
      } else if (stopCond) {
        if (i2c.inFrame && i2c.bytes.length > 0) {
          const pkt = finalizeI2cFrame(state, topology, timestampSec, synthetic);
          if (pkt) emitted.push(pkt);
        }
        i2c.inFrame = false;
        i2c.bitShift = 0;
        i2c.bitCount = 0;
        i2c.expectingAck = false;
        i2c.bytes = [];
        i2c.acks = [];
      } else if (i2c.inFrame && sclRising) {
        if (i2c.expectingAck) {
          // I2C ACK is driven LOW on 9th clock cycle
          i2c.acks.push(!sda);
          i2c.expectingAck = false;
          i2c.bitShift = 0;
          i2c.bitCount = 0;
        } else {
          i2c.bitShift = ((i2c.bitShift << 1) | (sda ? 1 : 0)) & 0xff;
          i2c.bitCount += 1;
          if (i2c.bitCount === 8) {
            i2c.bytes.push(i2c.bitShift);
            i2c.bitShift = 0;
            i2c.bitCount = 0;
            i2c.expectingAck = true;
          }
        }
      }

      i2c.prevSda = sda;
      i2c.prevScl = scl;
    }
  }

  // 2. Synchronous SPI Mode-0 (CPOL=0, CPHA=0) edge state machine
  if (lines.sck !== undefined && lines.sck !== null && lines.mosi !== undefined && lines.mosi !== null) {
    const cs = lines.cs !== undefined && lines.cs !== null ? lines.cs : false;
    const sck = lines.sck;
    const mosi = lines.mosi;
    const miso = Boolean(lines.miso);
    const spi = state.spi;

    if (!spi.initialized) {
      spi.prevCs = cs;
      spi.prevSck = sck;
      spi.initialized = true;
      if (!cs) {
        spi.inFrame = true;
      }
    } else {
      const csFalling = spi.prevCs && !cs;
      const csRising = !spi.prevCs && cs;
      const sckRising = !spi.prevSck && sck;

      if (csFalling) {
        spi.inFrame = true;
        spi.mosiShift = 0;
        spi.misoShift = 0;
        spi.bitCount = 0;
        spi.mosiBytes = [];
        spi.misoBytes = [];
      } else if (csRising) {
        if (spi.inFrame && (spi.mosiBytes.length > 0 || spi.misoBytes.length > 0)) {
          const pkt = finalizeSpiFrame(state, topology, timestampSec, synthetic);
          if (pkt) emitted.push(pkt);
        }
        spi.inFrame = false;
        spi.mosiShift = 0;
        spi.misoShift = 0;
        spi.bitCount = 0;
        spi.mosiBytes = [];
        spi.misoBytes = [];
      } else if ((spi.inFrame || !cs) && sckRising) {
        spi.inFrame = true;
        spi.mosiShift = ((spi.mosiShift << 1) | (mosi ? 1 : 0)) & 0xff;
        spi.misoShift = ((spi.misoShift << 1) | (miso ? 1 : 0)) & 0xff;
        spi.bitCount += 1;
        if (spi.bitCount === 8) {
          spi.mosiBytes.push(spi.mosiShift);
          spi.misoBytes.push(spi.misoShift);
          spi.mosiShift = 0;
          spi.misoShift = 0;
          spi.bitCount = 0;
        }
      }

      spi.prevCs = cs;
      spi.prevSck = sck;
    }
  }

  return emitted;
}

function readDigitalSignal(
  binding: BusLineBinding | null,
  spec: McuBoardSpec,
  simSnapshot: SimulationSnapshot | null,
  simState?: ComponentSimState
): boolean | null {
  if (!binding) return null;
  if (binding.connId && simSnapshot?.connectionStates[binding.connId]) {
    const cst = simSnapshot.connectionStates[binding.connId];
    if (typeof cst.voltage === 'number') {
      return cst.voltage >= spec.logicHighThresholdV;
    }
    return Boolean(cst.energized);
  }
  const pv = simState?.portVoltages?.[binding.pinLabel];
  if (typeof pv === 'number') {
    return pv >= spec.logicHighThresholdV;
  }
  if (simState?.portLogic && binding.pinLabel in simState.portLogic) {
    return Boolean(simState.portLogic[binding.pinLabel]);
  }
  if (simState?.plcOutputs && binding.pinLabel in simState.plcOutputs) {
    return Boolean(simState.plcOutputs[binding.pinLabel]);
  }
  return null;
}

export function sampleBusLinesFromSnapshot(
  topology: McuBusTopology,
  spec: McuBoardSpec,
  simSnapshot: SimulationSnapshot | null,
  simState?: ComponentSimState
): BusLineLevels {
  return {
    sda: topology.i2c.wiredCount > 0 ? readDigitalSignal(topology.i2c.sda, spec, simSnapshot, simState) : null,
    scl: topology.i2c.wiredCount > 0 ? readDigitalSignal(topology.i2c.scl, spec, simSnapshot, simState) : null,
    sck: topology.spi.wiredCount > 0 ? readDigitalSignal(topology.spi.sck, spec, simSnapshot, simState) : null,
    mosi: topology.spi.wiredCount > 0 ? readDigitalSignal(topology.spi.mosi, spec, simSnapshot, simState) : null,
    miso: topology.spi.wiredCount > 0 ? readDigitalSignal(topology.spi.miso, spec, simSnapshot, simState) : null,
    cs: topology.spi.wiredCount > 0 ? readDigitalSignal(topology.spi.cs, spec, simSnapshot, simState) : null,
  };
}

/**
 * Generates an exact clocked I2C logic waveform (START -> Addr+R/W -> ACK -> Data+ACK... -> STOP)
 * for verification and interactive protocol decode diagnostics.
 */
export function generateI2cWaveformSamples(
  address7: number,
  isRead: boolean,
  dataBytes: number[],
  ack = true
): BusLineLevels[] {
  const frames: BusLineLevels[] = [];
  // Idle HIGH -> START (SDA falls while SCL HIGH)
  frames.push({ scl: true, sda: true });
  frames.push({ scl: true, sda: false });
  frames.push({ scl: false, sda: false });

  const allBytes = [((address7 & 0x7f) << 1) | (isRead ? 1 : 0), ...dataBytes];
  for (const byteVal of allBytes) {
    for (let bit = 7; bit >= 0; bit--) {
      const bitHigh = ((byteVal >> bit) & 1) === 1;
      frames.push({ scl: false, sda: bitHigh });
      frames.push({ scl: true, sda: bitHigh });
      frames.push({ scl: false, sda: bitHigh });
    }
    // 9th clock cycle: ACK (SDA=LOW) or NACK (SDA=HIGH)
    frames.push({ scl: false, sda: !ack });
    frames.push({ scl: true, sda: !ack });
    frames.push({ scl: false, sda: !ack });
  }

  // STOP (SDA rises while SCL HIGH)
  frames.push({ scl: false, sda: false });
  frames.push({ scl: true, sda: false });
  frames.push({ scl: true, sda: true });
  return frames;
}

/**
 * Generates an exact clocked SPI Mode-0 logic waveform (CS LOW -> MSB-first MOSI/MISO -> CS HIGH).
 */
export function generateSpiWaveformSamples(
  mosiBytes: number[],
  misoBytes: number[] = []
): BusLineLevels[] {
  const frames: BusLineLevels[] = [];
  frames.push({ cs: true, sck: false, mosi: false, miso: false });
  frames.push({ cs: false, sck: false, mosi: false, miso: false });

  for (let i = 0; i < mosiBytes.length; i++) {
    const tx = mosiBytes[i] & 0xff;
    const rx = (misoBytes[i] ?? 0x00) & 0xff;
    for (let bit = 7; bit >= 0; bit--) {
      const mosiBit = ((tx >> bit) & 1) === 1;
      const misoBit = ((rx >> bit) & 1) === 1;
      frames.push({ cs: false, sck: false, mosi: mosiBit, miso: misoBit });
      frames.push({ cs: false, sck: true, mosi: mosiBit, miso: misoBit });
      frames.push({ cs: false, sck: false, mosi: mosiBit, miso: misoBit });
    }
  }

  frames.push({ cs: true, sck: false, mosi: false, miso: false });
  return frames;
}

export function decodeWaveformBurst(
  state: BusDecoderState,
  samples: BusLineLevels[],
  topology: McuBusTopology,
  timestampSec: number,
  synthetic = true
): BusPacket[] {
  const packets: BusPacket[] = [];
  for (const s of samples) {
    const out = stepBusLogicSample(state, s, topology, timestampSec, synthetic);
    if (out.length > 0) packets.push(...out);
  }
  return packets;
}
