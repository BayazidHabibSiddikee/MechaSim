import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  History,
  Puzzle,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  FILE_SYSTEM_ADDONS,
  FileSystemAddon,
  FileSystemAddonId,
  ProjectSnapshotEntry,
  WorkspaceSettings,
  isFileSystemAccessSupported,
} from '../core/workspace/workspaceSettings';

type AddonFilterCategory =
  | 'all'
  | 'Core Formats'
  | 'Disk & Native FS'
  | '3D CAD Exchange'
  | 'Telemetry & Backups';

interface AddonsManagerModalProps {
  open: boolean;
  settings: WorkspaceSettings;
  snapshots: ProjectSnapshotEntry[];
  onClose: () => void;
  onToggleAddon: (addonId: FileSystemAddonId) => void;
  onEnableAllAddons: () => void;
  onMountLocalFolder: () => void;
  onSaveToDiskHandle: () => void;
  onCreateSnapshot: () => void;
  onRestoreSnapshot: (snapshotId: string) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
  onOpenFileSettings: () => void;
}

export const AddonsManagerModal: React.FC<AddonsManagerModalProps> = ({
  open,
  settings,
  snapshots,
  onClose,
  onToggleAddon,
  onEnableAllAddons,
  onMountLocalFolder,
  onSaveToDiskHandle,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onOpenFileSettings,
}) => {
  const [category, setCategory] = useState<AddonFilterCategory>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filteredAddons = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FILE_SYSTEM_ADDONS.filter((addon) => {
      if (category !== 'all' && addon.category !== category) return false;
      if (!q) return true;
      return (
        addon.name.toLowerCase().includes(q) ||
        addon.description.toLowerCase().includes(q) ||
        addon.planAlignment.toLowerCase().includes(q) ||
        addon.extensions.some((ext) => ext.includes(q))
      );
    });
  }, [category, query]);

  if (!open) return null;

  const fsApiReady = isFileSystemAccessSupported();
  const enabledCount = FILE_SYSTEM_ADDONS.filter((a) => settings.enabledAddons[a.id]).length;
  const activeExtensions = Array.from(
    new Set(
      FILE_SYSTEM_ADDONS.filter((a) => settings.enabledAddons[a.id]).flatMap((a) => a.extensions)
    )
  );

  return (
    <div role=\"button\" tabIndex={0}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div role=\"button\" tabIndex={0}
        role="dialog"
        aria-modal="true"
        aria-label="File System Add-ons Manager"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-[var(--fs-text-1)]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Puzzle className="w-4 h-4 shrink-0" style={{ color: 'var(--fs-accent-text)' }} />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold tracking-tight text-[var(--fs-text-1)]">
                Add-ons Manager — File System &amp; Exchange Support
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)] truncate">
                Modular file format, native disk bridge, and Phase 5 CAD exchange capabilities aligned with PLAN.md
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add-ons Manager"
            className="p-1.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Filter & Search */}
        <div className="px-5 py-2.5 bg-[var(--fs-surface-muted)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded-md overflow-x-auto">
            {(
              [
                ['all', 'All Add-ons'],
                ['Core Formats', 'Core Formats'],
                ['Disk & Native FS', 'Disk & Native'],
                ['3D CAD Exchange', '3D CAD'],
                ['Telemetry & Backups', 'Telemetry & Vault'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setCategory(id)}
                className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  category === id
                    ? 'bg-[var(--fs-accent)] text-white'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input aria-label="Input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search add-on or .ext..."
                className="pl-8 pr-3 py-1 w-44 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </div>
            <button
              type="button"
              onClick={onEnableAllAddons}
              className="px-2.5 py-1 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] border border-[var(--fs-border)] whitespace-nowrap cursor-pointer"
            >
              Enable All
            </button>
          </div>
        </div>

        {/* Main Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Active Capabilities Overview Strip */}
          <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="font-semibold text-[var(--fs-text-1)] font-mono tabular-nums">
                {enabledCount}/{FILE_SYSTEM_ADDONS.length} File System Modules Active
              </div>
              <div className="text-[11px] font-mono text-[var(--fs-text-3)] truncate max-w-xl">
                Extensions: {activeExtensions.join(' · ')}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!settings.enabledAddons.disk_fs_bridge}
                onClick={onMountLocalFolder}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--fs-accent-text)' }} />
                <span>Mount Folder</span>
              </button>
              <button
                type="button"
                disabled={!settings.enabledAddons.disk_fs_bridge}
                onClick={onSaveToDiskHandle}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] disabled:opacity-40 text-white cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{fsApiReady ? 'Save Direct to Disk' : 'Save File Copy'}</span>
              </button>
            </div>
          </div>

          {/* Add-on Modules List */}
          <div className="divide-y divide-[var(--fs-border)] rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] overflow-hidden">
            {filteredAddons.map((addon) => (
              <AddonRow
                key={addon.id}
                addon={addon}
                enabled={Boolean(settings.enabledAddons[addon.id])}
                fsApiReady={fsApiReady}
                onToggle={() => onToggleAddon(addon.id)}
              />
            ))}
          </div>

          {/* Revision Snapshot Vault Section (when Project Snapshots add-on enabled) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4" style={{ color: 'var(--fs-accent-text)' }} />
                <h3 className="text-xs font-semibold text-[var(--fs-text-1)]">
                  Revision Snapshot Vault ({snapshots.length}/5)
                </h3>
              </div>
              <button
                type="button"
                disabled={!settings.enabledAddons.project_snapshots}
                onClick={onCreateSnapshot}
                className="px-2.5 py-1 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
              >
                + Capture Snapshot
              </button>
            </div>

            {!settings.enabledAddons.project_snapshots ? (
              <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] text-[11px] text-[var(--fs-text-3)]">
                Enable the Workspace Revision Snapshots add-on above to store and restore rollback points.
              </div>
            ) : snapshots.length === 0 ? (
              <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] text-[11px] text-[var(--fs-text-3)]">
                No snapshots captured yet. Click Capture Snapshot to store an instant workspace restore point.
              </div>
            ) : (
              <div className="divide-y divide-[var(--fs-border)] rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] overflow-hidden">
                {snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--fs-text-1)] truncate">
                        {snap.label}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)]">
                        {snap.projectName} · {snap.nodeCount} nodes · {(snap.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                        {new Date(snap.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onRestoreSnapshot(snap.id)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSnapshot(snap.id)}
                        aria-label={`Delete snapshot ${snap.label}`}
                        className="p-1.5 rounded text-[var(--fs-text-3)] hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[var(--fs-surface-alt)] border-t border-[var(--fs-border)] flex items-center justify-between shrink-0 text-xs">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFileSettings();
            }}
            className="text-[var(--fs-accent-text)] hover:underline underline-offset-2 cursor-pointer"
          >
            Configure Default Formats &amp; Auto-Save in File Settings →
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

const AddonRow: React.FC<{
  addon: FileSystemAddon;
  enabled: boolean;
  fsApiReady: boolean;
  onToggle: () => void;
}> = ({ addon, enabled, fsApiReady, onToggle }) => (
  <div className="px-4 py-3 flex items-start justify-between gap-4 hover:bg-[var(--fs-elevated)]/40 transition-colors">
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-[var(--fs-text-1)]">{addon.name}</span>
        <span className="font-mono text-[10.5px] text-[var(--fs-text-3)]">
          v{addon.version} · {addon.planPhase}
        </span>
        {addon.required && (
          <span className="font-mono text-[10px] font-semibold text-emerald-400 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            CORE
          </span>
        )}
        {addon.id === 'disk_fs_bridge' && (
          <span className="font-mono text-[10px] text-[var(--fs-accent-text)]">
            {fsApiReady ? 'FS Access API Ready' : 'Download / Picker Fallback'}
          </span>
        )}
      </div>

      <p className="text-[11.5px] text-[var(--fs-text-2)] leading-snug">{addon.description}</p>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[var(--fs-text-3)]">
        <span className="font-mono text-[var(--fs-accent-text)]">
          {addon.extensions.join('  ')}
        </span>
        <span>·</span>
        <span>{addon.planAlignment}</span>
      </div>
    </div>

    <button
      type="button"
      disabled={addon.required}
      aria-pressed={enabled}
      onClick={onToggle}
      className={`px-3 py-1 rounded font-mono text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
        addon.required
          ? 'bg-emerald-600/80 text-white cursor-default'
          : enabled
            ? 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
            : 'bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-3)] border border-[var(--fs-border-strong)] cursor-pointer'
      }`}
    >
      {addon.required ? 'REQUIRED' : enabled ? 'ENABLED' : 'DISABLED'}
    </button>
  </div>
);
