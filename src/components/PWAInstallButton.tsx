import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install FluidSim Studio as a standalone desktop/mobile app"
        className={
          compact
            ? 'flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] hover:brightness-110 text-[11px] font-semibold text-[var(--fs-accent-text)] whitespace-nowrap cursor-pointer transition-all'
            : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white text-xs font-medium cursor-pointer transition-colors'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] text-[11px] font-medium text-[var(--fs-text-2)] whitespace-nowrap cursor-pointer'
              : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] text-xs font-medium cursor-pointer'
          }
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Install on Apple iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-lg bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] p-5 shadow-2xl text-[var(--fs-text-1)]"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-sm font-semibold">Install FluidSim Studio on iPhone / iPad</h3>
              <p className="mt-2 text-xs text-[var(--fs-text-2)] leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded bg-[var(--fs-accent)] py-1.5 text-xs font-medium text-white hover:bg-[var(--fs-accent-hover)] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
