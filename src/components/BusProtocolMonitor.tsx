import React, { useMemo, useState } from 'react';
import { Activity, Network, Trash2 } from 'lucide-react';
import {
  BusLineBinding,
  BusLineLevels,
  BusPacket,
  BusProtocolType,
  McuBusTopology,
} from '../engine/busProtocolDecoder';

export type BusMonitorFilter = 'all' | BusProtocolType;

export interface BusProtocolMonitorProps {
  targetLabel: string;
  topology: McuBusTopology;
  liveLevels: BusLineLevels;
  packets: BusPacket[];
  onInjectSamplePacket?: (protocol: BusProtocolType) => void;
  onClearPackets: () => void;
}

export function filterBusPackets(
  packets: BusPacket[],
  filter: BusMonitorFilter
): BusPacket[] {
  if (filter === 'all') return packets;
  return packets.filter((p) => p.protocol === filter);
}

const renderBindingChip = (
  binding: BusLineBinding | null,
  level: boolean | null | undefined
) => {
  if (!binding) return null;
  const levelText = level === true ? 'H' : level === false ? 'L' : '·';
  const levelClass =
    level === true
      ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50'
      : level === false
        ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
        : 'bg-slate-800 text-slate-500 border-slate-700';

  return (
    <span
      key={binding.role}
      title={
        binding.connected
          ? `${binding.role} (${binding.pinLabel}) -> ${binding.peerLabel}`
          : `${binding.role} (${binding.pinLabel}) — unwired`
      }
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-mono ${
        binding.connected
          ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
          : 'border-slate-800 bg-slate-900 text-slate-500'
      }`}
    >
      <span className="font-semibold">{binding.role}</span>
      <span>{binding.pinLabel}</span>
      <span className={`px-1 rounded border text-[8px] font-bold ${levelClass}`}>
        {levelText}
      </span>
    </span>
  );
};

export const BusProtocolMonitor: React.FC<BusProtocolMonitorProps> = ({
  targetLabel,
  topology,
  liveLevels,
  packets,
  onInjectSamplePacket,
  onClearPackets,
}) => {
  const [filter, setFilter] = useState<BusMonitorFilter>('all');

  const counts = useMemo(() => {
    let i2c = 0;
    let spi = 0;
    for (const p of packets) {
      if (p.protocol === 'I2C') i2c += 1;
      else if (p.protocol === 'SPI') spi += 1;
    }
    return { all: packets.length, i2c, spi };
  }, [packets]);

  const filteredPackets = useMemo(
    () => filterBusPackets(packets, filter),
    [packets, filter]
  );

  return (
    <div
      data-testid="bus-protocol-monitor"
      className="flex-1 min-h-0 flex flex-col bg-[#080d16]"
    >
      {/* Header: Title, Protocol Filters, Sample Decode Triggers, Clear */}
      <div className="px-2.5 py-1.5 bg-[#0b1220] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 text-[10px] font-mono">
          <span className="inline-flex items-center gap-1 text-slate-200 font-semibold shrink-0">
            <Network className="w-3 h-3 text-violet-400" />
            <span>Bus Protocol Monitor</span>
          </span>
          <span className="text-slate-500 truncate max-w-[140px]" title={targetLabel}>
            {targetLabel}
          </span>
          <span className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-900 text-slate-400 text-[9px] shrink-0">
            I2C {topology.i2c.wiredCount}/2 · SPI {topology.spi.wiredCount}/4
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 shrink-0 text-[10px] font-mono">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'I2C', label: `I2C (${counts.i2c})` },
              { id: 'SPI', label: `SPI (${counts.spi})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                filter === f.id
                  ? 'border-violet-500/50 bg-violet-500/20 text-violet-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}

          {onInjectSamplePacket && (
            <>
              <button
                type="button"
                data-testid="bus-capture-sample-i2c"
                onClick={() => onInjectSamplePacket('I2C')}
                title="Decode a clocked I2C START -> Address -> ACK -> Payload -> STOP waveform"
                className="px-1.5 py-0.5 rounded border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 cursor-pointer"
              >
                + I2C Frame
              </button>
              <button
                type="button"
                data-testid="bus-capture-sample-spi"
                onClick={() => onInjectSamplePacket('SPI')}
                title="Decode a clocked SPI Mode-0 CS-LOW -> MOSI/MISO -> CS-HIGH transfer"
                className="px-1.5 py-0.5 rounded border border-violet-500/40 bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 cursor-pointer"
              >
                + SPI Frame
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onClearPackets}
            title="Clear decoded bus packets"
            className="p-1 rounded text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Live Wired Bus Lines Strip */}
      <div className="px-2.5 py-1 bg-[#0a101d] border-b border-slate-800/80 flex flex-wrap items-center gap-2 shrink-0 text-[10px]">
        <div className="flex items-center gap-1">
          <span className="font-mono text-cyan-400 font-semibold">I2C:</span>
          {renderBindingChip(topology.i2c.sda, liveLevels.sda)}
          {renderBindingChip(topology.i2c.scl, liveLevels.scl)}
        </div>
        <div className="flex items-center gap-1">
          <span className="font-mono text-violet-400 font-semibold">SPI:</span>
          {renderBindingChip(topology.spi.sck, liveLevels.sck)}
          {renderBindingChip(topology.spi.mosi, liveLevels.mosi)}
          {renderBindingChip(topology.spi.miso, liveLevels.miso)}
          {renderBindingChip(topology.spi.cs, liveLevels.cs)}
        </div>
      </div>

      {/* Decoded Packets Table */}
      <div className="flex-1 overflow-auto">
        {filteredPackets.length === 0 ? (
          <div className="p-3 text-[11px] font-mono text-slate-500 flex items-start gap-2">
            <Activity className="w-3.5 h-3.5 mt-0.5 text-slate-600 shrink-0" />
            <span>
              Monitoring simulated digital connections on I2C (SDA/SCL) and SPI (SCK/MOSI/MISO/CS). Run circuit transitions or trigger a test frame to inspect decoded protocol packets.
            </span>
          </div>
        ) : (
          <table
            data-testid="bus-protocol-monitor-table"
            className="w-full border-collapse text-left font-mono text-[11px]"
          >
            <thead className="sticky top-0 bg-[#0d1526] text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-800 z-10">
              <tr>
                <th className="py-1.5 px-2 font-semibold">#</th>
                <th className="py-1.5 px-2 font-semibold">Time</th>
                <th className="py-1.5 px-2 font-semibold">Bus</th>
                <th className="py-1.5 px-2 font-semibold">Addr / CS</th>
                <th className="py-1.5 px-2 font-semibold">Dir / Status</th>
                <th className="py-1.5 px-2 font-semibold">Decoded Payload</th>
                <th className="py-1.5 px-2 font-semibold">ASCII</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredPackets.map((pkt) => (
                <tr
                  key={pkt.id}
                  data-bus-protocol={pkt.protocol}
                  className="hover:bg-slate-800/40 transition-colors text-slate-200"
                >
                  <td className="py-1.5 px-2 text-slate-500">{pkt.id}</td>
                  <td className="py-1.5 px-2 text-slate-400 tabular-nums">
                    {pkt.timestampSec.toFixed(3)}s
                  </td>
                  <td className="py-1.5 px-2">
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                        pkt.protocol === 'I2C'
                          ? 'border-cyan-500/45 bg-cyan-500/20 text-cyan-200'
                          : 'border-violet-500/45 bg-violet-500/20 text-violet-200'
                      }`}
                    >
                      {pkt.protocol}
                    </span>
                  </td>
                  <td className="py-1.5 px-2 font-semibold text-amber-200">
                    <div>{pkt.addressHex}</div>
                    <div className="text-[9px] text-slate-500 font-normal truncate max-w-[110px]">
                      {pkt.peerSummary}
                    </div>
                  </td>
                  <td className="py-1.5 px-2">
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-300">{pkt.direction}</span>
                      <span
                        className={`px-1 py-0 rounded text-[9px] font-semibold ${
                          pkt.ackStatus === 'NACK'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {pkt.ackStatus}
                      </span>
                    </div>
                  </td>
                  <td className="py-1.5 px-2 text-emerald-300 break-all">{pkt.hexSummary}</td>
                  <td className="py-1.5 px-2 text-slate-400">{pkt.asciiSummary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
