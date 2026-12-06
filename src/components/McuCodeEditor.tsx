import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Sparkles } from 'lucide-react';
import type { McuFirmwareDiagnostic } from '../engine/mcuFirmwareCompiler';
import type { McuBoardType } from '../engine/mcuEngine';
import type { CircuitComponent, CircuitConnection } from '../types/circuit';
import {
  McuCompletionItem,
  McuCompletionKind,
  applyMcuCodeCompletion,
  getMcuCodeCompletions,
} from '../engine/mcuCodeCompletion';

interface McuCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  errors?: McuFirmwareDiagnostic[];
  onVerifyShortcut?: () => void;
  onFlashShortcut?: () => void;
  onFormatShortcut?: () => void;
  readOnly?: boolean;
  languageLabel?: string;
  boardType?: McuBoardType;
  mcuComponent?: CircuitComponent | null;
  components?: CircuitComponent[];
  connections?: CircuitConnection[];
  enableAutocomplete?: boolean;
}

interface HighlightToken {
  text: string;
  className: string;
}

const C_KEYWORDS = new Set([
  'void',
  'int',
  'long',
  'unsigned',
  'float',
  'double',
  'bool',
  'boolean',
  'char',
  'byte',
  'uint8_t',
  'uint16_t',
  'uint32_t',
  'size_t',
  'String',
  'Servo',
  'LiquidCrystal',
  'LiquidCrystal_I2C',
  'Adafruit_SSD1306',
  'const',
  'static',
  'if',
  'else',
  'for',
  'while',
  'return',
  'break',
  'continue',
  'true',
  'false',
  'HIGH',
  'LOW',
  'INPUT',
  'INPUT_PULLUP',
  'OUTPUT',
  'LED_BUILTIN',
  'A0',
  'A1',
  'A2',
  'A3',
  'A4',
  'A5',
]);

const ARDUINO_APIS = new Set([
  'setup',
  'loop',
  'pinMode',
  'digitalWrite',
  'digitalRead',
  'analogWrite',
  'analogRead',
  'ledcWrite',
  'ledcSetup',
  'ledcAttachPin',
  'attach',
  'write',
  'read',
  'tone',
  'noTone',
  'pulseIn',
  'shiftOut',
  'attachInterrupt',
  'digitalPinToInterrupt',
  'delay',
  'delayMicroseconds',
  'millis',
  'micros',
  'map',
  'constrain',
  'min',
  'max',
  'abs',
  'Serial',
  'Wire',
  'EEPROM',
  'update',
  'length',
  'begin',
  'clear',
  'clearDisplay',
  'display',
  'setCursor',
  'setTextSize',
  'setTextColor',
  'backlight',
  'print',
  'println',
]);

const TOKEN_RE =
  /(\/\/.*$|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|^\s*#\w+|\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?(?:UL|L|u|f)?\b|\b[A-Za-z_]\w*\b)/;

function tokenizeCppLine(line: string): HighlightToken[] {
  if (!line) return [{ text: '', className: 'text-slate-200' }];
  const tokens: HighlightToken[] = [];
  let rest = line;

  while (rest.length > 0) {
    const match = TOKEN_RE.exec(rest);
    if (!match) {
      tokens.push({ text: rest, className: 'text-slate-200' });
      break;
    }
    if (match.index > 0) {
      tokens.push({ text: rest.slice(0, match.index), className: 'text-slate-300' });
    }
    const word = match[0];
    let cls = 'text-slate-100';
    if (word.startsWith('//') || word.startsWith('/*')) {
      cls = 'text-slate-500 italic';
    } else if (word.startsWith('"') || word.startsWith("'")) {
      cls = 'text-emerald-300';
    } else if (word.trimStart().startsWith('#')) {
      cls = 'text-violet-300 font-medium';
    } else if (/^(0x[0-9a-fA-F]+|\d)/.test(word)) {
      cls = 'text-orange-300';
    } else if (C_KEYWORDS.has(word)) {
      cls = 'text-sky-300 font-medium';
    } else if (ARDUINO_APIS.has(word)) {
      cls = 'text-amber-300';
    }
    tokens.push({ text: word, className: cls });
    rest = rest.slice(match.index + word.length);
  }

  return tokens;
}

const COMPLETION_KIND_BADGE: Record<
  McuCompletionKind,
  { tag: string; badgeCls: string }
> = {
  wire: {
    tag: 'WIRE',
    badgeCls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  pin: {
    tag: 'PIN',
    badgeCls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
  },
  function: {
    tag: 'FN',
    badgeCls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  },
  method: {
    tag: 'MTH',
    badgeCls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  },
  constant: {
    tag: 'VAL',
    badgeCls: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  },
  type: {
    tag: 'TYPE',
    badgeCls: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
  },
  snippet: {
    tag: 'SNP',
    badgeCls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
  },
};

export const McuCodeEditor: React.FC<McuCodeEditorProps> = ({
  value,
  onChange,
  errors = [],
  onVerifyShortcut,
  onFlashShortcut,
  onFormatShortcut,
  readOnly = false,
  languageLabel = 'Arduino C++',
  boardType,
  mcuComponent = null,
  components = [],
  connections = [],
  enableAutocomplete = true,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const codeViewportRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [cursor, setCursor] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [cursorOffset, setCursorOffset] = useState<number>(0);
  const [scrollPos, setScrollPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>({
    width: 640,
    height: 300,
  });
  const [completionOpen, setCompletionOpen] = useState<boolean>(false);
  const [forceOpen, setForceOpen] = useState<boolean>(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  const lines = useMemo(() => value.split(/\r?\n/), [value]);
  const errorMap = useMemo(() => {
    const map = new Map<number, McuFirmwareDiagnostic[]>();
    for (const err of errors) {
      const list = map.get(err.line) ?? [];
      list.push(err);
      map.set(err.line, list);
    }
    return map;
  }, [errors]);

  const highlightedLines = useMemo(() => lines.map((ln) => tokenizeCppLine(ln)), [lines]);

  const completionResult = useMemo(() => {
    if (!enableAutocomplete || readOnly || !completionOpen) {
      return null;
    }
    return getMcuCodeCompletions({
      code: value,
      cursorOffset,
      boardType,
      mcuComponent,
      components,
      connections,
      forceOpen,
    });
  }, [
    enableAutocomplete,
    readOnly,
    completionOpen,
    value,
    cursorOffset,
    boardType,
    mcuComponent,
    components,
    connections,
    forceOpen,
  ]);

  const completionItems = completionResult?.items ?? [];
  const activeCompletionIndex =
    completionItems.length > 0 ? Math.min(selectedIndex, completionItems.length - 1) : 0;
  const activeCompletionItem = completionItems[activeCompletionIndex] ?? null;

  useEffect(() => {
    if (!completionOpen || completionItems.length === 0) return;
    const el = optionRefs.current[activeCompletionIndex];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [completionOpen, activeCompletionIndex, completionItems.length]);

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = ta.scrollTop;
      highlightRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
    setScrollPos({ top: ta.scrollTop, left: ta.scrollLeft });
  };

  const syncViewportMeasure = () => {
    const vp = codeViewportRef.current;
    if (!vp) return;
    setViewportDims({ width: vp.clientWidth || 640, height: vp.clientHeight || 300 });
  };

  const computeCursorCoords = (text: string, pos: number) => {
    const before = text.slice(0, pos);
    const parts = before.split('\n');
    return {
      line: parts.length,
      col: (parts[parts.length - 1]?.length ?? 0) + 1,
    };
  };

  const updateCursor = (nextText = value) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const pos = ta.selectionStart ?? 0;
    setCursorOffset(pos);
    setCursor(computeCursorCoords(nextText, pos));
    syncViewportMeasure();
  };

  const triggerManualCompletion = () => {
    if (!enableAutocomplete || readOnly) return;
    const ta = textareaRef.current;
    const pos = ta ? (ta.selectionStart ?? cursorOffset) : cursorOffset;
    setCursorOffset(pos);
    setCursor(computeCursorCoords(value, pos));
    syncViewportMeasure();
    setForceOpen(true);
    setSelectedIndex(0);
    setCompletionOpen(true);
    ta?.focus();
  };

  const acceptCompletion = (item: McuCompletionItem) => {
    if (!completionResult) return;
    const { replaceStart, replaceEnd } = completionResult.context;
    const { nextCode, nextCursorOffset } = applyMcuCodeCompletion(
      value,
      item,
      replaceStart,
      replaceEnd
    );
    onChange(nextCode);
    setCompletionOpen(false);
    setForceOpen(false);
    setSelectedIndex(0);
    setCursorOffset(nextCursorOffset);
    setCursor(computeCursorCoords(nextCode, nextCursorOffset));

    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      ta.selectionStart = nextCursorOffset;
      ta.selectionEnd = nextCursorOffset;
    });
  };

  const handleEditorChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    const nextPos = e.target.selectionStart ?? nextVal.length;
    onChange(nextVal);
    setCursorOffset(nextPos);
    setCursor(computeCursorCoords(nextVal, nextPos));
    syncViewportMeasure();

    if (enableAutocomplete && !readOnly) {
      const preview = getMcuCodeCompletions({
        code: nextVal,
        cursorOffset: nextPos,
        boardType,
        mcuComponent,
        components,
        connections,
        forceOpen: false,
      });
      setForceOpen(false);
      setSelectedIndex(0);
      setCompletionOpen(preview.items.length > 0);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && (e.code === 'Space' || e.key === ' ')) {
      e.preventDefault();
      triggerManualCompletion();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      setCompletionOpen(false);
      onVerifyShortcut?.();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      setCompletionOpen(false);
      onFlashShortcut?.();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
      e.preventDefault();
      setCompletionOpen(false);
      onFormatShortcut?.();
      return;
    }
    if (readOnly) return;

    if (completionOpen && completionItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % completionItems.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + completionItems.length) % completionItems.length);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setCompletionOpen(false);
        setForceOpen(false);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        const chosen = completionItems[activeCompletionIndex];
        if (chosen) {
          acceptCompletion(chosen);
        }
        return;
      }
    } else if (completionOpen && e.key === 'Escape') {
      e.preventDefault();
      setCompletionOpen(false);
      setForceOpen(false);
      return;
    }

    const ta = e.currentTarget;
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      setCursorOffset(start + 2);
      setCursor(computeCursorCoords(next, start + 2));
      requestAnimationFrame(() => {
        ta.selectionStart = start + 2;
        ta.selectionEnd = start + 2;
        updateCursor(next);
      });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const currentLine = value.slice(lineStart, start);
      const baseIndent = /^(\s*)/.exec(currentLine)?.[1] ?? '';
      const extraIndent = currentLine.trimEnd().endsWith('{') ? '  ' : '';
      const insertion = `\n${baseIndent}${extraIndent}`;
      const next = `${value.slice(0, start)}${insertion}${value.slice(end)}`;
      onChange(next);
      const nextPos = start + insertion.length;
      setCursorOffset(nextPos);
      setCursor(computeCursorCoords(next, nextPos));
      requestAnimationFrame(() => {
        ta.selectionStart = nextPos;
        ta.selectionEnd = nextPos;
        updateCursor(next);
      });
    }
  };

  // Compute clamped popup coordinates anchored near the caret
  const popupCoords = useMemo(() => {
    const lineHeightPx = 20;
    const topPadPx = 10;
    const leftPadPx = 12;
    const charWidthPx = 7.25;
    const prefixLen = completionResult?.context.prefix.length ?? 0;

    const belowTop = cursor.line * lineHeightPx + topPadPx + 2 - scrollPos.top;
    const popupEstHeight = 208;
    const shouldFlipUp =
      belowTop + popupEstHeight > viewportDims.height && belowTop > popupEstHeight + 24;
    const top = shouldFlipUp
      ? Math.max(6, belowTop - lineHeightPx - popupEstHeight - 4)
      : Math.max(6, Math.min(Math.max(6, viewportDims.height - 120), belowTop));

    const anchorCol = Math.max(0, cursor.col - 1 - prefixLen);
    const rawLeft = anchorCol * charWidthPx + leftPadPx - scrollPos.left;
    const maxPopupWidth = Math.min(360, Math.max(220, viewportDims.width - 16));
    const left = Math.max(8, Math.min(Math.max(8, viewportDims.width - maxPopupWidth - 8), rawLeft));

    return { top, left, maxWidth: maxPopupWidth };
  }, [cursor, scrollPos, viewportDims, completionResult?.context.prefix.length]);

  return (
    <div className="flex-1 min-h-[240px] w-full flex flex-col rounded border border-[var(--fs-border-strong)] bg-[#080d16] overflow-hidden shadow-inner">
      <div className="flex-1 min-h-[200px] flex relative overflow-hidden">
        {/* Line Number Gutter */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-12 shrink-0 bg-[#0b1220] border-r border-slate-800/80 py-2.5 overflow-hidden select-none font-mono text-[11px] leading-5 tabular-nums"
        >
          {lines.map((_, idx) => {
            const lineNum = idx + 1;
            const lineErrs = errorMap.get(lineNum);
            const isCursorLine = cursor.line === lineNum;
            return (
              <div
                key={lineNum}
                title={lineErrs ? lineErrs.map((e) => e.message).join('; ') : undefined}
                className={`px-2 flex items-center justify-end gap-1 h-5 ${
                  lineErrs
                    ? 'bg-rose-500/20 text-rose-300 font-semibold'
                    : isCursorLine
                      ? 'text-cyan-300 bg-white/[0.04]'
                      : 'text-slate-500'
                }`}
              >
                {lineErrs && <AlertCircle className="w-2.5 h-2.5 text-rose-400 shrink-0" />}
                <span>{lineNum}</span>
              </div>
            );
          })}
        </div>

        {/* Synchronized Highlight Layer + Transparent Textarea Overlay + IntelliSense Popup */}
        <div
          ref={codeViewportRef}
          className="flex-1 min-w-0 min-h-[200px] relative overflow-hidden bg-[#080d16]"
        >
          <div
            ref={highlightRef}
            aria-hidden="true"
            className="absolute inset-0 py-2.5 px-3 overflow-hidden pointer-events-none font-mono text-xs leading-5 whitespace-pre"
          >
            {highlightedLines.map((tokens, idx) => {
              const lineNum = idx + 1;
              const hasErr = errorMap.has(lineNum);
              const isCursorLine = cursor.line === lineNum;
              return (
                <div
                  key={lineNum}
                  className={`h-5 min-w-full ${
                    hasErr
                      ? 'bg-rose-500/12'
                      : isCursorLine
                        ? 'bg-white/[0.025]'
                        : ''
                  }`}
                >
                  {tokens.map((tok, tIdx) => (
                    <span key={tIdx} className={tok.className}>
                      {tok.text}
                    </span>
                  ))}
                  {tokens.length === 1 && tokens[0].text === '' ? '\u00A0' : null}
                </div>
              );
            })}
          </div>

          <textarea
            ref={textareaRef}
            aria-label="MCU C++ Firmware Code Editor"
            value={value}
            readOnly={readOnly}
            onChange={handleEditorChange}
            onScroll={syncScroll}
            onKeyDown={handleKeyDown}
            onClick={() => {
              updateCursor();
              setCompletionOpen(false);
              setForceOpen(false);
            }}
            onKeyUp={(e) => {
              if (
                e.key === 'ArrowLeft' ||
                e.key === 'ArrowRight' ||
                e.key === 'Home' ||
                e.key === 'End'
              ) {
                updateCursor();
                setCompletionOpen(false);
                setForceOpen(false);
              }
            }}
            onBlur={() => {
              setCompletionOpen(false);
              setForceOpen(false);
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap="off"
            placeholder="// Write or load Arduino / ESP32 / STM32 / RP2040 C/C++ firmware here..."
            className="absolute inset-0 z-10 w-full h-full resize-none bg-transparent text-transparent caret-cyan-300 selection:bg-sky-500/30 font-mono text-xs leading-5 py-2.5 px-3 focus-visible:outline-2 focus-visible:outline-blue-500 overflow-auto whitespace-pre"
          />

          {/* Context-Aware Hardware C++ & Pin IntelliSense Popup */}
          {completionOpen && completionItems.length > 0 && !readOnly && (
            <div
              data-testid="mcu-completion-menu"
              role="listbox"
              aria-label="MCU Code Completions"
              style={{
                top: `${popupCoords.top}px`,
                left: `${popupCoords.left}px`,
                width: `${popupCoords.maxWidth}px`,
              }}
              className="absolute z-30 rounded-md border border-slate-700/90 bg-[#0d1526] shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="max-h-40 overflow-y-auto py-1 divide-y divide-slate-800/40">
                {completionItems.map((item, idx) => {
                  const isActive = idx === activeCompletionIndex;
                  const badge = COMPLETION_KIND_BADGE[item.kind];
                  return (
                    <button
                      key={item.id}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        acceptCompletion(item);
                      }}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-xs font-mono transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-sky-500/20 text-white'
                          : 'text-slate-200 hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-1 py-0.5 rounded border text-[9px] font-bold tracking-wider shrink-0 ${badge.badgeCls}`}
                        >
                          {badge.tag}
                        </span>
                        <span className="font-semibold truncate text-slate-100">
                          {item.label}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 truncate max-w-[170px] shrink-0">
                        {item.connectedTarget ? `→ ${item.connectedTarget}` : item.detail}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeCompletionItem && (
                <div className="px-2.5 py-1.5 border-t border-slate-800 bg-[#080e1a] flex flex-col gap-0.5">
                  <div className="text-[10px] font-mono text-cyan-300 truncate">
                    {activeCompletionItem.detail}
                  </div>
                  {activeCompletionItem.documentation && (
                    <div className="text-[10px] text-slate-400 leading-snug line-clamp-2">
                      {activeCompletionItem.documentation}
                    </div>
                  )}
                  <div className="text-[9px] font-mono text-slate-500 pt-0.5 flex items-center justify-between">
                    <span>↑↓ navigate · Tab/Enter insert</span>
                    <span>Esc dismiss</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Editor Status Bar */}
      <div className="h-6 px-3 border-t border-slate-800/80 bg-[#0b1220] flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
        <div className="flex items-center gap-3">
          <span>
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span>{lines.length} lines</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span>{errors.length === 0 ? '0 errors' : `${errors.length} error(s)`}</span>
        </div>
        <div className="flex items-center gap-3 text-slate-400">
          <span>{languageLabel}</span>
          {enableAutocomplete && !readOnly && (
            <>
              <span className="text-slate-700" aria-hidden="true">·</span>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  triggerManualCompletion();
                }}
                title="Trigger code & pin suggestions (Ctrl+Space)"
                className="inline-flex items-center gap-1 text-cyan-300/90 hover:text-cyan-200 cursor-pointer"
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span>Ctrl+Space Complete</span>
              </button>
            </>
          )}
          <span className="text-slate-700" aria-hidden="true">·</span>
          <span className="hidden sm:inline">Ctrl+T Format · Ctrl+B Verify · Ctrl+S Upload</span>
        </div>
      </div>
    </div>
  );
};
