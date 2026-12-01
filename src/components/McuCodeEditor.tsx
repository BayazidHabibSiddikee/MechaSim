import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { McuFirmwareDiagnostic } from '../engine/mcuFirmwareCompiler';

interface McuCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  errors?: McuFirmwareDiagnostic[];
  onVerifyShortcut?: () => void;
  onFlashShortcut?: () => void;
  onFormatShortcut?: () => void;
  readOnly?: boolean;
  languageLabel?: string;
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

export const McuCodeEditor: React.FC<McuCodeEditorProps> = ({
  value,
  onChange,
  errors = [],
  onVerifyShortcut,
  onFlashShortcut,
  onFormatShortcut,
  readOnly = false,
  languageLabel = 'Arduino C++',
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const [cursor, setCursor] = useState<{ line: number; col: number }>({ line: 1, col: 1 });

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
  };

  const updateCursor = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const pos = ta.selectionStart ?? 0;
    const before = value.slice(0, pos);
    const parts = before.split('\n');
    setCursor({
      line: parts.length,
      col: (parts[parts.length - 1]?.length ?? 0) + 1,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      onVerifyShortcut?.();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onFlashShortcut?.();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
      e.preventDefault();
      onFormatShortcut?.();
      return;
    }
    if (readOnly) return;

    const ta = e.currentTarget;
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      requestAnimationFrame(() => {
        ta.selectionStart = start + 2;
        ta.selectionEnd = start + 2;
        updateCursor();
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
      requestAnimationFrame(() => {
        const nextPos = start + insertion.length;
        ta.selectionStart = nextPos;
        ta.selectionEnd = nextPos;
        updateCursor();
      });
    }
  };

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

        {/* Synchronized Highlight Layer + Transparent Textarea Overlay */}
        <div className="flex-1 min-w-0 min-h-[200px] relative overflow-hidden bg-[#080d16]">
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
            onChange={(e) => {
              onChange(e.target.value);
              updateCursor();
            }}
            onScroll={syncScroll}
            onKeyDown={handleKeyDown}
            onClick={updateCursor}
            onKeyUp={updateCursor}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap="off"
            placeholder="// Write or load Arduino / ESP32 / STM32 / RP2040 C/C++ firmware here..."
            className="absolute inset-0 z-10 w-full h-full resize-none bg-transparent text-transparent caret-cyan-300 selection:bg-sky-500/30 font-mono text-xs leading-5 py-2.5 px-3 focus-visible:outline-2 focus-visible:outline-blue-500 overflow-auto whitespace-pre"
          />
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
          <span className="text-slate-700" aria-hidden="true">·</span>
          <span className="hidden sm:inline">Ctrl+T Format · Ctrl+B Verify · Ctrl+S Upload</span>
        </div>
      </div>
    </div>
  );
};
