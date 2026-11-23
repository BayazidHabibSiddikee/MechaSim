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
    <div className="h-8 shrink-0 bg-[#161A20] border-b border-[#2B313C] flex items-center overflow-x-auto select-none">
      <div role="tablist" aria-label="Open circuits" className="flex items-center h-full min-w-0">
        {openNodes.map((node) => {
          const active = project.activeTabId === node.id;
          const dirty = dirtyTabIds.has(node.id);
          return (
            <div
              key={node.id}
              role="tab"
              aria-selected={active}
              onClick={() => onSelectTab(node.id)}
              title={dirty ? `${node.name} (unsaved changes)` : node.name}
              className={`group flex items-center gap-1.5 h-full px-3 border-r border-[#2B313C] text-xs cursor-pointer transition-colors shrink-0 max-w-[210px] ${
                active
                  ? 'bg-[#1F252F] text-white border-t-2 border-t-sky-500'
                  : 'text-slate-400 hover:bg-[#1C212A] hover:text-slate-200 border-t-2 border-t-transparent'
              }`}
            >
              <FileCode2
                className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-sky-400' : 'text-slate-500'}`}
              />
              <span className="truncate font-mono text-[11px]">{node.name}</span>
              {dirty && (
                <span aria-label="Unsaved changes" className="shrink-0 font-mono text-[11px] text-amber-400">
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
                  className="ml-1 p-0.5 rounded text-slate-500 hover:text-white hover:bg-[#2F3746] opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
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
          title="New FluidSIM .ct circuit tab"
          className="flex items-center justify-center h-full px-2.5 text-slate-400 hover:text-white hover:bg-[#1F252F] transition-colors shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
