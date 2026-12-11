import React, { useState } from 'react';
import { Download, CheckCircle2, Monitor, Apple, Terminal } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, promptInstall } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) {
    return (
      <span
        data-testid="pwa-installed-badge"
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-emerald-500/15 text-[var(--fs-ok-text)] border border-emerald-500/30"
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Installed App Ready</span>
      </span>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {isInstallable && !isInIframe ? (
          <button
            type="button"
            data-testid="pwa-install-btn"
            onClick={() => void promptInstall()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Install MechaSim Desktop / App</span>
          </button>
        ) : (
          <button
            type="button"
            data-testid="pwa-install-btn"
            onClick={() => setGuideOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>
              {compact ? 'Install App' : 'Install for Windows, Linux & Apple'}
            </span>
          </button>
        )}
      </div>

      {guideOpen && (
        <div
          data-testid="pwa-install-guide"
          className="p-3 rounded-lg bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] text-xs space-y-2"
        >
          <div className="font-semibold text-[var(--fs-text-1)]">
            Install MechaSim on Windows, Linux, or Apple (macOS &amp; iOS):
          </div>
          {isInIframe && (
            <div className="text-[11px] text-[var(--fs-warn-text)]">
              Tip: Open MechaSim in a full browser tab first (browsers disable one-click OS app installation inside preview frames).
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
            <div className="p-2 rounded bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1">
              <div className="font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-[var(--fs-accent)]" />
                <span>Windows 10 / 11</span>
              </div>
              <p className="text-[var(--fs-text-3)]">
                Click the <strong>Install MechaSim</strong> icon in the Chrome/Edge address bar, or run <code className="font-mono">run-windows.bat</code> with <code className="font-mono">icons/robosim.ico</code>.
              </p>
            </div>
            <div className="p-2 rounded bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1">
              <div className="font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-emerald-600" />
                <span>Linux Desktop</span>
              </div>
              <p className="text-[var(--fs-text-3)]">
                Install via Chromium/Brave address bar, or run <code className="font-mono">./install.sh &amp;&amp; ./run.sh</code> with <code className="font-mono">robosim.desktop</code> &amp; <code className="font-mono">icons/robosim.png</code>.
              </p>
            </div>
            <div className="p-2 rounded bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1">
              <div className="font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                <Apple className="w-3.5 h-3.5 text-[var(--fs-text-1)]" />
                <span>Apple macOS &amp; iOS</span>
              </div>
              <p className="text-[var(--fs-text-3)]">
                {isIOS
                  ? 'Tap Share in Safari and choose "Add to Home Screen".'
                  : 'In macOS Safari choose File → Add to Dock, or run ./run-macos.command with icons/robosim.icns.'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
