import React, { useState, useMemo } from 'react';
import {
  Terminal,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Trash2,
  Download,
  ChevronUp,
  ChevronDown,
  Filter,
  Search,
} from 'lucide-react';

export interface SimLogEntry {
  id: string;
  timestamp: number;
  level: 'status' | 'warning' | 'error';
  category: 'solver' | 'electrical' | 'fluid' | 'plc' | 'mcu' | 'system';
  message: string;
  componentId?: string;
}

interface SimulationLogsConsoleProps {
  open: boolean;
  onToggleOpen: () => void;
  logs: SimLogEntry[];
  onClearLogs: () => void;
  onExportLogs: () => void;
}

type LogFilterLevel = 'all' | 'status' | 'warning' | 'error';

export const SimulationLogsConsole: React.FC<SimulationLogsConsoleProps> = ({
  open,
  onToggleOpen,
  logs,
  onClearLogs,
  onExportLogs,
}) => {
  const [filterLevel, setFilterLevel] = useState<LogFilterLevel>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (filterLevel !== 'all' && log.level !== filterLevel) return false;
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        return (
          log.message.toLowerCase().includes(q) ||
          log.category.toLowerCase().includes(q) ||
          log.level.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [logs, filterLevel, searchQuery]);

  const counts = useMemo(() => {
    let status = 0;
    let warning = 0;
    let error = 0;
    for (const l of logs) {
      if (l.level === 'status') status++;
      else if (l.level === 'warning') warning++;
      else if (l.level === 'error') error++;
    }
    return { status, warning, error, total: logs.length };
  }, [logs]);

  return (
    <div className="bg-[var(--fs-surface)] border-t border-[var(--fs-border)] flex flex-col shadow-xl transition-all select-none">
      {/* Console Header Bar */}
      <div role=\"button\" tabIndex={0}
        onClick={onToggleOpen}
        className="px-3 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--fs-surface)] transition-colors"
      >
        <div className="flex items-center gap-2.5">
          <Terminal className="w-4 h-4 text-[var(--fs-accent)]" />
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fs-text)]">
            Simulation Logs Console
          </span>
          <div className="flex items-center gap-1.5 ml-2">
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-sky-500/10 text-sky-400 border border-sky-500/20">
              {counts.status} Status
            </span>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-amber-500/10 text-amber-400 border border-amber-500/20">
              {counts.warning} Warn
            </span>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-rose-500/10 text-rose-400 border border-rose-500/20">
              {counts.error} Err
            </span>
          </div>
        </div>

        <div role=\"button\" tabIndex={0} className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          {open && (
            <>
              {/* Filter Buttons */}
              <div className="flex items-center bg-[var(--fs-surface)] rounded border border-[var(--fs-border)] p-0.5 text-[11px]">
                <button
                  onClick={() => setFilterLevel('all')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    filterLevel === 'all'
                      ? 'bg-[var(--fs-accent)] text-white font-medium'
                      : 'text-[var(--fs-text-muted)] hover:text-[var(--fs-text)]'
                  }`}
                >
                  All ({counts.total})
                </button>
                <button
                  onClick={() => setFilterLevel('status')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    filterLevel === 'status'
                      ? 'bg-[var(--fs-accent)] text-white font-medium'
                      : 'text-[var(--fs-text-muted)] hover:text-[var(--fs-text)]'
                  }`}
                >
                  Status
                </button>
                <button
                  onClick={() => setFilterLevel('warning')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    filterLevel === 'warning'
                      ? 'bg-[var(--fs-accent)] text-white font-medium'
                      : 'text-[var(--fs-text-muted)] hover:text-[var(--fs-text)]'
                  }`}
                >
                  Warn
                </button>
                <button
                  onClick={() => setFilterLevel('error')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    filterLevel === 'error'
                      ? 'bg-[var(--fs-accent)] text-white font-medium'
                      : 'text-[var(--fs-text-muted)] hover:text-[var(--fs-text)]'
                  }`}
                >
                  Error
                </button>
              </div>

              {/* Search box */}
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 absolute left-2 text-[var(--fs-text-muted)]" />
                <input aria-label="Input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter logs..."
                  className="bg-[var(--fs-surface)] text-[var(--fs-text)] text-xs rounded pl-7 pr-2.5 py-1 border border-[var(--fs-border)] focus:outline-none focus:border-[var(--fs-accent)] w-36 font-mono"
                />
              </div>

              {/* Clear logs */}
              <button
                onClick={onClearLogs}
                title="Clear all simulation logs"
                className="p-1 rounded text-[var(--fs-text-muted)] hover:text-rose-400 hover:bg-[var(--fs-surface-alt)] transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>

              {/* Export logs */}
              <button
                onClick={onExportLogs}
                title="Export simulation logs to file"
                className="p-1 rounded text-[var(--fs-text-muted)] hover:text-[var(--fs-text)] hover:bg-[var(--fs-surface-alt)] transition-colors flex items-center gap-1 text-xs font-mono"
              >
                <Download className="w-4 h-4" />
                <span>Export</span>
              </button>
            </>
          )}

          <button
            onClick={onToggleOpen}
            className="p-1 rounded text-[var(--fs-text-muted)] hover:text-[var(--fs-text)] hover:bg-[var(--fs-surface-alt)] transition-colors"
            title={open ? 'Collapse logs console' : 'Expand logs console'}
          >
            {open ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Console Log Body */}
      {open && (
        <div className="h-44 overflow-y-auto font-mono text-xs divide-y divide-[var(--fs-border)] bg-[#121418] select-text">
          {filteredLogs.length === 0 ? (
            <div className="flex items-center justify-center h-full text-[var(--fs-text-muted)] italic text-xs">
              No simulation log events recorded yet. Start simulation or trigger circuit actions to view live events.
            </div>
          ) : (
            filteredLogs.map((log) => {
              const timeStr = new Date(log.timestamp).toLocaleTimeString();
              const levelColor =
                log.level === 'error'
                  ? 'text-rose-400 bg-rose-500/10 border-rose-500/30'
                  : log.level === 'warning'
                  ? 'text-amber-400 bg-amber-500/10 border-amber-500/30'
                  : 'text-sky-400 bg-sky-500/10 border-sky-500/30';

              const IconCmp =
                log.level === 'error'
                  ? AlertCircle
                  : log.level === 'warning'
                  ? AlertTriangle
                  : CheckCircle2;

              return (
                <div
                  key={log.id}
                  className="px-3 py-1.5 flex items-start gap-2.5 hover:bg-[var(--fs-surface-alt)] transition-colors"
                >
                  <span className="text-[var(--fs-text-muted)] shrink-0 select-none">
                    [{timeStr}]
                  </span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] uppercase font-bold shrink-0 border ${levelColor} flex items-center gap-1`}
                  >
                    <IconCmp className="w-3 h-3" />
                    {log.level}
                  </span>
                  <span className="px-1.5 py-0.2 rounded text-[10px] uppercase font-bold shrink-0 bg-[var(--fs-surface-alt)] text-[var(--fs-text-muted)] border border-[var(--fs-border)]">
                    {log.category}
                  </span>
                  <span className="text-[var(--fs-text)] break-all flex-1 leading-relaxed">
                    {log.message}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
