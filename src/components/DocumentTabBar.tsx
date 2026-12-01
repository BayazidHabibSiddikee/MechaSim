import React from 'react';
import { FileCode2, Plus, X } from 'lucide-react';
import { FluidSimProject } from '../core/filesystem/types';

interface DocumentTabBarProps {
  project: FluidSimProject;
  dirtyTabIds: Set<string>;
  onSelectTab: (nodeId: string) => void;
  onCloseTab: (nodeId: string) => void;
  onNewCircuitTab: () => void;
}

/**
 * Multi-document FluidSIM .ct circuit tab bar matching Festo FluidSIM MDI workflows.
 */
export const DocumentTabBar: React.FC<DocumentTabBarProps> = ({
  project,
  dirtyTabIds,
  onSelectTab,
  onCloseTab,
  onNewCircuitTab,
}) => {
  const openNodes = project.openTabIds
    .map((id) => project.nodes[id])
    .filter((n): n is NonNullable<typeof n> => Boolean(n && n.kind === 'circuit'));

  return (
    <div className="h-8 shrink-0 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center overflow-x-auto select-none">
      <div role="tablist" aria-label="Open circuits" className="flex items-center h-full min-w-0">
        {openNodes.map((node) => {
          const active = project.activeTabId === node.id;
          const dirty = dirtyTabIds.has(node.id);
          return (
            <div role=\"button\" tabIndex={0}
              key={node.id}
              role="tab"
              aria-selected={active}
              onClick={() => onSelectTab(node.id)}
              title={dirty ? `${node.name} (unsaved changes)` : node.name}
              style={active ? { borderTopColor: 'var(--fs-accent)' } : undefined}
              className={`group flex items-center gap-1.5 h-full px-3 border-r border-[var(--fs-border)] text-xs cursor-pointer transition-colors shrink-0 max-w-[210px] ${
                active
                  ? 'bg-[var(--fs-surface)] text-[var(--fs-text-1)] font-medium border-t-2'
                  : 'text-[var(--fs-text-3)] hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)] border-t-2 border-t-transparent'
              }`}
            >
              <FileCode2
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: active ? 'var(--fs-accent-text)' : 'var(--fs-text-4)' }}
              />
              <span className="truncate font-mono text-[11px]">{node.name}</span>
              {dirty && (
                <span aria-label="Unsaved changes" className="shrink-0 font-mono text-[11px]" style={{ color: 'var(--fs-warn-text)' }}>
                  *
                </span>
              )}
              {openNodes.length > 1 && (
                <button
                  type="button"
                  title="Close circuit tab"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(node.id);
                  }}
                  className="ml-1 p-0.5 rounded text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)] opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={onNewCircuitTab}
          title="New FluidSIM circuit tab"
          className="flex items-center justify-center h-full px-2.5 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
