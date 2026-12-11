import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { MCU_BOARD_SPECS, McuBoardType, McuPinSpec } from './mcuEngine';

export type McuCompletionKind =
  | 'wire'
  | 'pin'
  | 'function'
  | 'method'
  | 'constant'
  | 'type'
  | 'snippet';

export interface McuCompletionItem {
  id: string;
  label: string;
  insertText: string;
  /** Number of characters to move cursor back from the end of insertText (e.g. 1 places caret inside `()`) */
  cursorBackstep?: number;
  kind: McuCompletionKind;
  detail: string;
  documentation?: string;
  connectedTarget?: string;
  pinRole?: string;
  /** Extra keywords matched during prefix filtering (e.g. connected component name or altFunction) */
  searchText?: string;
  /** Internal priority tier: higher ranks earlier on ties */
  baseScore: number;
}

export interface ConnectedMcuPinBinding {
  pinLabel: string;
  targets: string[];
  pinSpec?: McuPinSpec;
}

export interface McuCompletionContext {
  mode: 'identifier' | 'member' | 'argument';
  objectName?: string;
  prefix: string;
  replaceStart: number;
  replaceEnd: number;
  enclosingCall?: string;
  argIndex: number;
  inCommentOrString: boolean;
}

export interface McuCompletionQueryOptions {
  code: string;
  cursorOffset: number;
  boardType?: McuBoardType;
  mcuComponent?: CircuitComponent | null;
  components?: CircuitComponent[];
  connections?: CircuitConnection[];
  forceOpen?: boolean;
  maxResults?: number;
}

export interface McuCompletionResult {
  context: McuCompletionContext;
  items: McuCompletionItem[];
}

const PIN_FIRST_ARG_FUNCTIONS = new Set([
  'pinMode',
  'digitalWrite',
  'digitalRead',
  'analogRead',
  'analogWrite',
  'tone',
  'noTone',
  'pulseIn',
  'ledcAttachPin',
  'attach',
  'digitalPinToInterrupt',
]);

const MODE_SECOND_ARG_FUNCTIONS = new Set(['pinMode']);
const LOGIC_SECOND_ARG_FUNCTIONS = new Set(['digitalWrite']);

interface CatalogEntrySpec {
  label: string;
  insertText: string;
  cursorBackstep?: number;
  kind: McuCompletionKind;
  detail: string;
  documentation: string;
  baseScore?: number;
}

const HARDWARE_FUNCTION_CATALOG: readonly CatalogEntrySpec[] = [
  {
    label: 'pinMode',
    insertText: 'pinMode()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void pinMode(pin, mode)',
    documentation: 'Configure a GPIO pin as INPUT, INPUT_PULLUP, or OUTPUT.',
    baseScore: 95,
  },
  {
    label: 'digitalWrite',
    insertText: 'digitalWrite()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void digitalWrite(pin, value)',
    documentation: 'Write HIGH or LOW logic level to a digital output pin.',
    baseScore: 95,
  },
  {
    label: 'digitalRead',
    insertText: 'digitalRead()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'int digitalRead(pin)',
    documentation: 'Read logic level (HIGH or LOW) from a digital input pin.',
    baseScore: 94,
  },
  {
    label: 'analogRead',
    insertText: 'analogRead()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'int analogRead(pin)',
    documentation: 'Sample analog voltage from an ADC pin (0–1023 AVR / 0–4095 ESP32/STM32).',
    baseScore: 92,
  },
  {
    label: 'analogWrite',
    insertText: 'analogWrite()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void analogWrite(pin, duty)',
    documentation: 'Output PWM duty cycle (0–255) on a PWM-capable pin.',
    baseScore: 92,
  },
  {
    label: 'delay',
    insertText: 'delay()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void delay(ms)',
    documentation: 'Pause sketch execution for the specified milliseconds.',
    baseScore: 90,
  },
  {
    label: 'delayMicroseconds',
    insertText: 'delayMicroseconds()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void delayMicroseconds(us)',
    documentation: 'Pause execution for the specified microseconds.',
    baseScore: 76,
  },
  {
    label: 'millis',
    insertText: 'millis()',
    cursorBackstep: 0,
    kind: 'function',
    detail: 'unsigned long millis()',
    documentation: 'Milliseconds elapsed since MCU boot (non-blocking timing).',
    baseScore: 88,
  },
  {
    label: 'micros',
    insertText: 'micros()',
    cursorBackstep: 0,
    kind: 'function',
    detail: 'unsigned long micros()',
    documentation: 'Microseconds elapsed since MCU boot.',
    baseScore: 76,
  },
  {
    label: 'ledcSetup',
    insertText: 'ledcSetup()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'double ledcSetup(channel, freq, resolution_bits)',
    documentation: 'Configure ESP32 LEDC PWM timer channel frequency and resolution.',
    baseScore: 80,
  },
  {
    label: 'ledcAttachPin',
    insertText: 'ledcAttachPin()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void ledcAttachPin(pin, channel)',
    documentation: 'Route an ESP32 GPIO pin to an LEDC PWM channel.',
    baseScore: 80,
  },
  {
    label: 'ledcWrite',
    insertText: 'ledcWrite()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void ledcWrite(channel, duty)',
    documentation: 'Set PWM duty cycle on an ESP32 LEDC channel.',
    baseScore: 80,
  },
  {
    label: 'tone',
    insertText: 'tone()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void tone(pin, frequency)',
    documentation: 'Generate a square-wave tone (Hz) on a buzzer or speaker pin.',
    baseScore: 78,
  },
  {
    label: 'noTone',
    insertText: 'noTone()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void noTone(pin)',
    documentation: 'Stop tone square-wave generation on the given pin.',
    baseScore: 74,
  },
  {
    label: 'pulseIn',
    insertText: 'pulseIn()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'unsigned long pulseIn(pin, state)',
    documentation: 'Measure HIGH or LOW pulse width in microseconds (ultrasonic/PPM).',
    baseScore: 74,
  },
  {
    label: 'shiftOut',
    insertText: 'shiftOut()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void shiftOut(dataPin, clockPin, bitOrder, val)',
    documentation: 'Shift out a byte one bit at a time to a shift register.',
    baseScore: 70,
  },
  {
    label: 'attachInterrupt',
    insertText: 'attachInterrupt()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'void attachInterrupt(interrupt, isr, mode)',
    documentation: 'Attach an ISR callback on RISING, FALLING, or CHANGE edge.',
    baseScore: 78,
  },
  {
    label: 'digitalPinToInterrupt',
    insertText: 'digitalPinToInterrupt()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'int digitalPinToInterrupt(pin)',
    documentation: 'Convert a GPIO pin number to its external interrupt vector.',
    baseScore: 74,
  },
  {
    label: 'map',
    insertText: 'map()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'long map(value, fromLow, fromHigh, toLow, toHigh)',
    documentation: 'Linearly re-map a number from one range to another.',
    baseScore: 82,
  },
  {
    label: 'constrain',
    insertText: 'constrain()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'T constrain(amt, low, high)',
    documentation: 'Clamp a value between lower and upper bounds.',
    baseScore: 78,
  },
  {
    label: 'min',
    insertText: 'min()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'T min(a, b)',
    documentation: 'Return the smaller of two numbers.',
    baseScore: 72,
  },
  {
    label: 'max',
    insertText: 'max()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'T max(a, b)',
    documentation: 'Return the larger of two numbers.',
    baseScore: 72,
  },
  {
    label: 'abs',
    insertText: 'abs()',
    cursorBackstep: 1,
    kind: 'function',
    detail: 'T abs(x)',
    documentation: 'Return the absolute value of a number.',
    baseScore: 72,
  },
  {
    label: 'setup',
    insertText: 'setup() {\n  \n}',
    cursorBackstep: 2,
    kind: 'snippet',
    detail: 'void setup()',
    documentation: 'Arduino initialization entry point executed once on boot/reset.',
    baseScore: 84,
  },
  {
    label: 'loop',
    insertText: 'loop() {\n  \n}',
    cursorBackstep: 2,
    kind: 'snippet',
    detail: 'void loop()',
    documentation: 'Arduino main control loop executed repeatedly.',
    baseScore: 84,
  },
  {
    label: 'Serial',
    insertText: 'Serial',
    kind: 'constant',
    detail: 'HardwareSerial Serial',
    documentation: 'Primary UART serial interface (Serial.begin, Serial.println).',
    baseScore: 90,
  },
  {
    label: 'Serial.begin',
    insertText: 'Serial.begin(115200);',
    cursorBackstep: 0,
    kind: 'snippet',
    detail: 'void Serial.begin(baud)',
    documentation: 'Initialize UART serial port at 115200 baud.',
    baseScore: 88,
  },
  {
    label: 'Serial.println',
    insertText: 'Serial.println()',
    cursorBackstep: 1,
    kind: 'snippet',
    detail: 'size_t Serial.println(val)',
    documentation: 'Print value followed by newline over UART Serial Monitor.',
    baseScore: 89,
  },
  {
    label: 'Serial.print',
    insertText: 'Serial.print()',
    cursorBackstep: 1,
    kind: 'snippet',
    detail: 'size_t Serial.print(val)',
    documentation: 'Print value without trailing newline over UART.',
    baseScore: 85,
  },
  {
    label: 'Wire',
    insertText: 'Wire',
    kind: 'constant',
    detail: 'TwoWire Wire',
    documentation: 'Hardware I2C (TWI) master/slave bus controller.',
    baseScore: 82,
  },
  {
    label: 'EEPROM',
    insertText: 'EEPROM',
    kind: 'constant',
    detail: 'EEPROMClass EEPROM',
    documentation: 'Non-volatile onboard EEPROM storage controller.',
    baseScore: 76,
  },
  {
    label: '#define',
    insertText: '#define ',
    kind: 'snippet',
    detail: '#define SYMBOL value',
    documentation: 'Define a compile-time pin alias or constant macro.',
    baseScore: 80,
  },
  {
    label: '#include',
    insertText: '#include <>',
    cursorBackstep: 1,
    kind: 'snippet',
    detail: '#include <header.h>',
    documentation: 'Include a hardware peripheral library header.',
    baseScore: 79,
  },
];

const HARDWARE_CONSTANT_CATALOG: readonly CatalogEntrySpec[] = [
  {
    label: 'HIGH',
    insertText: 'HIGH',
    kind: 'constant',
    detail: 'Logic 1 (VCC / 3.3V or 5V)',
    documentation: 'Digital logic HIGH state.',
    baseScore: 91,
  },
  {
    label: 'LOW',
    insertText: 'LOW',
    kind: 'constant',
    detail: 'Logic 0 (0V / GND)',
    documentation: 'Digital logic LOW state.',
    baseScore: 91,
  },
  {
    label: 'OUTPUT',
    insertText: 'OUTPUT',
    kind: 'constant',
    detail: 'Pin mode: Digital / PWM output',
    documentation: 'Configure pin as active push-pull output.',
    baseScore: 90,
  },
  {
    label: 'INPUT',
    insertText: 'INPUT',
    kind: 'constant',
    detail: 'Pin mode: High-impedance input',
    documentation: 'Configure pin as floating digital/analog input.',
    baseScore: 90,
  },
  {
    label: 'INPUT_PULLUP',
    insertText: 'INPUT_PULLUP',
    kind: 'constant',
    detail: 'Pin mode: Input + internal pull-up',
    documentation: 'Enable internal pull-up resistor (~20–50 kOhm) for active-low switches.',
    baseScore: 88,
  },
  {
    label: 'LED_BUILTIN',
    insertText: 'LED_BUILTIN',
    kind: 'constant',
    detail: 'Onboard status LED pin',
    documentation: 'Default built-in board LED GPIO pin alias.',
    baseScore: 84,
  },
  {
    label: 'RISING',
    insertText: 'RISING',
    kind: 'constant',
    detail: 'Interrupt trigger: LOW -> HIGH',
    documentation: 'Trigger interrupt on rising signal edge.',
    baseScore: 74,
  },
  {
    label: 'FALLING',
    insertText: 'FALLING',
    kind: 'constant',
    detail: 'Interrupt trigger: HIGH -> LOW',
    documentation: 'Trigger interrupt on falling signal edge.',
    baseScore: 74,
  },
  {
    label: 'CHANGE',
    insertText: 'CHANGE',
    kind: 'constant',
    detail: 'Interrupt trigger: any edge',
    documentation: 'Trigger interrupt on any logic level transition.',
    baseScore: 74,
  },
  {
    label: 'MSBFIRST',
    insertText: 'MSBFIRST',
    kind: 'constant',
    detail: 'shiftOut bit order: MSB first',
    documentation: 'Shift most-significant bit first.',
    baseScore: 68,
  },
  {
    label: 'LSBFIRST',
    insertText: 'LSBFIRST',
    kind: 'constant',
    detail: 'shiftOut bit order: LSB first',
    documentation: 'Shift least-significant bit first.',
    baseScore: 68,
  },
  {
    label: 'true',
    insertText: 'true',
    kind: 'constant',
    detail: 'Boolean true',
    documentation: 'Boolean truth constant.',
    baseScore: 70,
  },
  {
    label: 'false',
    insertText: 'false',
    kind: 'constant',
    detail: 'Boolean false',
    documentation: 'Boolean false constant.',
    baseScore: 70,
  },
];

const CPP_TYPE_CATALOG: readonly CatalogEntrySpec[] = [
  { label: 'void', insertText: 'void ', kind: 'type', detail: 'Type: void', documentation: 'No return value.', baseScore: 75 },
  { label: 'int', insertText: 'int ', kind: 'type', detail: 'Type: int', documentation: 'Signed integer variable.', baseScore: 75 },
  { label: 'unsigned long', insertText: 'unsigned long ', kind: 'type', detail: 'Type: unsigned long', documentation: '32-bit unsigned integer (ideal for millis()).', baseScore: 72 },
  { label: 'float', insertText: 'float ', kind: 'type', detail: 'Type: float', documentation: 'Single-precision floating point.', baseScore: 72 },
  { label: 'bool', insertText: 'bool ', kind: 'type', detail: 'Type: bool', documentation: 'Boolean true/false type.', baseScore: 72 },
  { label: 'uint8_t', insertText: 'uint8_t ', kind: 'type', detail: 'Type: uint8_t', documentation: 'Unsigned 8-bit integer (0..255).', baseScore: 73 },
  { label: 'uint16_t', insertText: 'uint16_t ', kind: 'type', detail: 'Type: uint16_t', documentation: 'Unsigned 16-bit integer (0..65535).', baseScore: 71 },
  { label: 'uint32_t', insertText: 'uint32_t ', kind: 'type', detail: 'Type: uint32_t', documentation: 'Unsigned 32-bit integer.', baseScore: 70 },
  { label: 'const', insertText: 'const ', kind: 'type', detail: 'Qualifier: const', documentation: 'Read-only constant declaration.', baseScore: 74 },
  { label: 'String', insertText: 'String ', kind: 'type', detail: 'Class: String', documentation: 'Arduino text string object.', baseScore: 70 },
  { label: 'Servo', insertText: 'Servo ', kind: 'type', detail: 'Class: Servo', documentation: 'RC Servo motor PWM controller.', baseScore: 76 },
  { label: 'LiquidCrystal_I2C', insertText: 'LiquidCrystal_I2C ', kind: 'type', detail: 'Class: LiquidCrystal_I2C', documentation: 'I2C 16x2/20x4 character LCD driver.', baseScore: 74 },
  { label: 'Adafruit_SSD1306', insertText: 'Adafruit_SSD1306 ', kind: 'type', detail: 'Class: Adafruit_SSD1306', documentation: 'I2C/SPI 128x64 monochrome OLED driver.', baseScore: 74 },
];

const MEMBER_CATALOG: Record<string, readonly CatalogEntrySpec[]> = {
  Serial: [
    { label: 'begin', insertText: 'begin(115200);', cursorBackstep: 0, kind: 'method', detail: 'void begin(long speed)', documentation: 'Set UART baud rate (e.g. 9600 or 115200).', baseScore: 96 },
    { label: 'println', insertText: 'println()', cursorBackstep: 1, kind: 'method', detail: 'size_t println(val)', documentation: 'Write value followed by CR+LF newline.', baseScore: 95 },
    { label: 'print', insertText: 'print()', cursorBackstep: 1, kind: 'method', detail: 'size_t print(val)', documentation: 'Write value to serial stream without newline.', baseScore: 92 },
    { label: 'available', insertText: 'available()', cursorBackstep: 0, kind: 'method', detail: 'int available()', documentation: 'Number of unread bytes available in UART RX buffer.', baseScore: 86 },
    { label: 'read', insertText: 'read()', cursorBackstep: 0, kind: 'method', detail: 'int read()', documentation: 'Read next incoming byte from UART RX buffer (-1 if empty).', baseScore: 85 },
    { label: 'write', insertText: 'write()', cursorBackstep: 1, kind: 'method', detail: 'size_t write(byte)', documentation: 'Write raw binary byte over UART.', baseScore: 78 },
    { label: 'flush', insertText: 'flush()', cursorBackstep: 0, kind: 'method', detail: 'void flush()', documentation: 'Wait for outgoing serial data transmission to complete.', baseScore: 74 },
  ],
  Wire: [
    { label: 'begin', insertText: 'begin()', cursorBackstep: 0, kind: 'method', detail: 'void begin([address])', documentation: 'Join the I2C bus as controller (no arg) or peripheral.', baseScore: 95 },
    { label: 'beginTransmission', insertText: 'beginTransmission()', cursorBackstep: 1, kind: 'method', detail: 'void beginTransmission(uint8_t addr)', documentation: 'Start an I2C write transaction to 7-bit device address.', baseScore: 92 },
    { label: 'write', insertText: 'write()', cursorBackstep: 1, kind: 'method', detail: 'size_t write(uint8_t data)', documentation: 'Queue byte(s) for transmission to I2C slave.', baseScore: 90 },
    { label: 'endTransmission', insertText: 'endTransmission()', cursorBackstep: 0, kind: 'method', detail: 'uint8_t endTransmission([stop])', documentation: 'Transmit queued I2C bytes and release/restart bus.', baseScore: 90 },
    { label: 'requestFrom', insertText: 'requestFrom()', cursorBackstep: 1, kind: 'method', detail: 'uint8_t requestFrom(addr, quantity)', documentation: 'Request bytes from an I2C peripheral device.', baseScore: 86 },
    { label: 'available', insertText: 'available()', cursorBackstep: 0, kind: 'method', detail: 'int available()', documentation: 'Number of I2C bytes ready for Wire.read().', baseScore: 82 },
    { label: 'read', insertText: 'read()', cursorBackstep: 0, kind: 'method', detail: 'int read()', documentation: 'Read next byte received over I2C.', baseScore: 82 },
  ],
  EEPROM: [
    { label: 'read', insertText: 'read()', cursorBackstep: 1, kind: 'method', detail: 'uint8_t read(int address)', documentation: 'Read a byte from non-volatile EEPROM address.', baseScore: 92 },
    { label: 'write', insertText: 'write()', cursorBackstep: 1, kind: 'method', detail: 'void write(int address, uint8_t val)', documentation: 'Write a byte to EEPROM address.', baseScore: 90 },
    { label: 'update', insertText: 'update()', cursorBackstep: 1, kind: 'method', detail: 'void update(int address, uint8_t val)', documentation: 'Write byte only if value differs (saves EEPROM wear).', baseScore: 91 },
    { label: 'length', insertText: 'length()', cursorBackstep: 0, kind: 'method', detail: 'int length()', documentation: 'Total EEPROM capacity in bytes.', baseScore: 80 },
  ],
  Servo: [
    { label: 'attach', insertText: 'attach()', cursorBackstep: 1, kind: 'method', detail: 'uint8_t attach(int pin)', documentation: 'Attach Servo object to a PWM-capable GPIO pin.', baseScore: 96 },
    { label: 'write', insertText: 'write()', cursorBackstep: 1, kind: 'method', detail: 'void write(int angle)', documentation: 'Command servo target angle (0–180 degrees).', baseScore: 95 },
    { label: 'read', insertText: 'read()', cursorBackstep: 0, kind: 'method', detail: 'int read()', documentation: 'Read last commanded servo angle (0–180).', baseScore: 85 },
    { label: 'detach', insertText: 'detach()', cursorBackstep: 0, kind: 'method', detail: 'void detach()', documentation: 'Release PWM pin from Servo control.', baseScore: 76 },
  ],
  LiquidCrystal: [
    { label: 'begin', insertText: 'begin(16, 2);', cursorBackstep: 0, kind: 'method', detail: 'void begin(cols, rows)', documentation: 'Initialize LCD geometry (e.g. 16x2).', baseScore: 94 },
    { label: 'clear', insertText: 'clear()', cursorBackstep: 0, kind: 'method', detail: 'void clear()', documentation: 'Clear LCD screen and reset cursor to (0,0).', baseScore: 90 },
    { label: 'setCursor', insertText: 'setCursor()', cursorBackstep: 1, kind: 'method', detail: 'void setCursor(col, row)', documentation: 'Move LCD cursor to column and row.', baseScore: 92 },
    { label: 'print', insertText: 'print()', cursorBackstep: 1, kind: 'method', detail: 'size_t print(val)', documentation: 'Print text or number at current LCD cursor.', baseScore: 93 },
    { label: 'backlight', insertText: 'backlight()', cursorBackstep: 0, kind: 'method', detail: 'void backlight()', documentation: 'Turn on LCD backlight.', baseScore: 84 },
    { label: 'init', insertText: 'init()', cursorBackstep: 0, kind: 'method', detail: 'void init()', documentation: 'Initialize I2C LCD controller.', baseScore: 88 },
  ],
  Adafruit_SSD1306: [
    { label: 'begin', insertText: 'begin()', cursorBackstep: 1, kind: 'method', detail: 'bool begin(vcs, addr)', documentation: 'Initialize SSD1306 OLED display.', baseScore: 94 },
    { label: 'clearDisplay', insertText: 'clearDisplay()', cursorBackstep: 0, kind: 'method', detail: 'void clearDisplay()', documentation: 'Clear OLED framebuffer.', baseScore: 92 },
    { label: 'setTextSize', insertText: 'setTextSize()', cursorBackstep: 1, kind: 'method', detail: 'void setTextSize(size)', documentation: 'Set OLED font scale multiplier (1, 2, 3...).', baseScore: 88 },
    { label: 'setTextColor', insertText: 'setTextColor()', cursorBackstep: 1, kind: 'method', detail: 'void setTextColor(color)', documentation: 'Set OLED pixel color (WHITE / BLACK).', baseScore: 87 },
    { label: 'setCursor', insertText: 'setCursor()', cursorBackstep: 1, kind: 'method', detail: 'void setCursor(x, y)', documentation: 'Position OLED draw cursor in pixels.', baseScore: 90 },
    { label: 'print', insertText: 'print()', cursorBackstep: 1, kind: 'method', detail: 'size_t print(val)', documentation: 'Draw text into OLED framebuffer.', baseScore: 90 },
    { label: 'println', insertText: 'println()', cursorBackstep: 1, kind: 'method', detail: 'size_t println(val)', documentation: 'Draw text + newline into OLED framebuffer.', baseScore: 90 },
    { label: 'display', insertText: 'display()', cursorBackstep: 0, kind: 'method', detail: 'void display()', documentation: 'Flush framebuffer pixels to physical OLED panel.', baseScore: 95 },
  ],
};

function stripPortSidePrefix(port: string): string {
  const idx = port.indexOf(':');
  return idx >= 0 ? port.slice(idx + 1) : port;
}

const PROGRAMMABLE_PIN_ROLES = new Set(['gpio', 'adc', 'pwm', 'led']);

/**
 * Inspect circuit connections wired to `mcuComponent` and resolve human-readable
 * target labels (e.g. `Relay K1 (coil)`, `LED D1 (A)`) per MCU pin.
 */
export function buildConnectedMcuPinMap(
  mcuComponent: CircuitComponent | null | undefined,
  boardType: McuBoardType | undefined,
  components: CircuitComponent[] = [],
  connections: CircuitConnection[] = []
): Map<string, ConnectedMcuPinBinding> {
  const map = new Map<string, ConnectedMcuPinBinding>();
  const spec = boardType ? MCU_BOARD_SPECS[boardType] : undefined;
  const specByUpper = new Map<string, McuPinSpec>();
  if (spec) {
    for (const p of spec.pins) {
      specByUpper.set(p.label.toUpperCase(), p);
    }
  }

  if (!mcuComponent || connections.length === 0) {
    return map;
  }

  const compById = new Map<string, CircuitComponent>(components.map((c) => [c.id, c]));

  for (const conn of connections) {
    let mcuPortRaw: string | null = null;
    let peerId: string | null = null;
    let peerPortRaw: string | null = null;

    if (conn.from_component === mcuComponent.id) {
      mcuPortRaw = conn.from_port;
      peerId = conn.to_component;
      peerPortRaw = conn.to_port;
    } else if (conn.to_component === mcuComponent.id) {
      mcuPortRaw = conn.to_port;
      peerId = conn.from_component;
      peerPortRaw = conn.from_port;
    }

    if (!mcuPortRaw || !peerId || !peerPortRaw) continue;

    const cleanMcuPort = stripPortSidePrefix(mcuPortRaw).trim();
    const matchedPinSpec = specByUpper.get(cleanMcuPort.toUpperCase());
    const canonicalPinLabel = matchedPinSpec?.label ?? cleanMcuPort;
    const peerComp = compById.get(peerId);
    const cleanPeerPort = stripPortSidePrefix(peerPortRaw).trim();
    const targetDesc = peerComp
      ? `${peerComp.name} (${cleanPeerPort})`
      : `${peerId} (${cleanPeerPort})`;

    const existing = map.get(canonicalPinLabel);
    if (existing) {
      if (!existing.targets.includes(targetDesc)) {
        existing.targets.push(targetDesc);
      }
    } else {
      map.set(canonicalPinLabel, {
        pinLabel: canonicalPinLabel,
        targets: [targetDesc],
        pinSpec: matchedPinSpec,
      });
    }
  }

  return map;
}

interface ParsedSketchSymbols {
  globals: McuCompletionItem[];
  varTypes: Map<string, string>;
}

/**
 * Extract `#define` pin aliases, typed peripheral instances, variables, and helper
 * functions declared in the active firmware sketch so they participate in completion.
 */
export function extractSketchSymbols(code: string): ParsedSketchSymbols {
  const globals: McuCompletionItem[] = [];
  const seen = new Set<string>();
  const varTypes = new Map<string, string>();
  const lines = code.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.replace(/\/\/.*$/, '').trim();
    if (!line) continue;

    // #define NAME VAL
    const defMatch = /^#define\s+([A-Za-z_]\w*)\s+(.+)$/.exec(line);
    if (defMatch) {
      const name = defMatch[1];
      const val = defMatch[2].trim();
      if (!seen.has(name)) {
        seen.add(name);
        globals.push({
          id: `sym:define:${name}`,
          label: name,
          insertText: name,
          kind: 'constant',
          detail: `#define ${name} ${val}`,
          documentation: `User macro defined in current sketch (${val}).`,
          searchText: `${name} ${val}`,
          baseScore: 87,
        });
      }
      continue;
    }

    // Class / peripheral instances: Servo s; LiquidCrystal_I2C lcd(...); Adafruit_SSD1306 oled(...);
    const instMatch =
      /^(Servo|LiquidCrystal_I2C|LiquidCrystal|Adafruit_SSD1306)\s+([A-Za-z_]\w*)\b/.exec(line);
    if (instMatch) {
      const cls = instMatch[1];
      const name = instMatch[2];
      const normalizedType = cls === 'LiquidCrystal_I2C' ? 'LiquidCrystal' : cls;
      varTypes.set(name, normalizedType);
      if (!seen.has(name)) {
        seen.add(name);
        globals.push({
          id: `sym:inst:${name}`,
          label: name,
          insertText: name,
          kind: 'constant',
          detail: `${cls} ${name}`,
          documentation: `Peripheral object declared in sketch.`,
          searchText: `${name} ${cls}`,
          baseScore: 86,
        });
      }
      continue;
    }

    // Scalar variable declarations: const int ledPin = 13; / int sensorVal;
    const varMatch =
      /^(?:const\s+|static\s+)?(?:unsigned\s+)?(?:int|long|float|double|bool|boolean|byte|uint8_t|uint16_t|uint32_t|char|String)\s+([A-Za-z_]\w*)(?:\s*=\s*([^;]+))?\s*;/.exec(
        line
      );
    if (varMatch) {
      const name = varMatch[1];
      const initVal = varMatch[2]?.trim();
      if (!seen.has(name)) {
        seen.add(name);
        globals.push({
          id: `sym:var:${name}`,
          label: name,
          insertText: name,
          kind: 'constant',
          detail: initVal ? `var ${name} = ${initVal}` : `var ${name}`,
          documentation: 'Variable declared in current sketch.',
          searchText: initVal ? `${name} ${initVal}` : name,
          baseScore: 82,
        });
      }
      continue;
    }

    // User functions excluding setup/loop
    const fnMatch =
      /^(?:void|int|long|float|double|bool|boolean|uint8_t|uint16_t|uint32_t|String)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:\{.*)?$/.exec(
        line
      );
    if (fnMatch) {
      const name = fnMatch[1];
      const params = fnMatch[2].trim();
      if (name !== 'setup' && name !== 'loop' && !seen.has(name)) {
        seen.add(name);
        const hasParams = params.length > 0 && params !== 'void';
        globals.push({
          id: `sym:fn:${name}`,
          label: name,
          insertText: `${name}()`,
          cursorBackstep: hasParams ? 1 : 0,
          kind: 'function',
          detail: `fn ${name}(${params})`,
          documentation: 'User-defined helper function in current sketch.',
          baseScore: 84,
        });
      }
    }
  }

  return { globals, varTypes };
}

function isOffsetInsideCommentOrString(code: string, cursorOffset: number): boolean {
  const safeOffset = Math.max(0, Math.min(code.length, cursorOffset));
  let inLineComment = false;
  let inBlockComment = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < safeOffset; i++) {
    const ch = code[i];
    const next = code[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote || ch === '\n') {
        quote = null;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
    } else if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    }
  }

  return inLineComment || inBlockComment || quote !== null;
}

function detectEnclosingCall(beforeCursor: string): { enclosingCall?: string; argIndex: number } {
  let depth = 0;
  let commaCountAtDepth0 = 0;

  for (let i = beforeCursor.length - 1; i >= 0; i--) {
    const ch = beforeCursor[i];
    if (ch === ')') {
      depth++;
    } else if (ch === '(') {
      if (depth === 0) {
        const prefixBeforeParen = beforeCursor.slice(0, i);
        const fnMatch = /([A-Za-z_]\w*)\s*$/.exec(prefixBeforeParen);
        return {
          enclosingCall: fnMatch?.[1],
          argIndex: commaCountAtDepth0,
        };
      }
      depth--;
    } else if (ch === ',' && depth === 0) {
      commaCountAtDepth0++;
    } else if (ch === ';' || ch === '{' || ch === '}') {
      break;
    }
  }

  return { enclosingCall: undefined, argIndex: 0 };
}

/**
 * Inspect the text immediately preceding `cursorOffset` to determine whether
 * the user is typing a member access (`Serial.p`), an identifier (`dig`), or
 * inside a function call argument (`pinMode(|)`).
 */
export function extractCompletionContext(code: string, cursorOffset: number): McuCompletionContext {
  const safeOffset = Math.max(0, Math.min(code.length, cursorOffset));
  const before = code.slice(0, safeOffset);
  const inCommentOrString = isOffsetInsideCommentOrString(code, safeOffset);
  const { enclosingCall, argIndex } = detectEnclosingCall(before);

  const memberMatch = /([A-Za-z_]\w*)\.([A-Za-z0-9_]*)$/.exec(before);
  if (memberMatch) {
    const objectName = memberMatch[1];
    const prefix = memberMatch[2] ?? '';
    return {
      mode: 'member',
      objectName,
      prefix,
      replaceStart: safeOffset - prefix.length,
      replaceEnd: safeOffset,
      enclosingCall,
      argIndex,
      inCommentOrString,
    };
  }

  const identMatch = /(#[A-Za-z_]*|[A-Za-z_][A-Za-z0-9_]*)$/.exec(before);
  if (identMatch) {
    const prefix = identMatch[1];
    return {
      mode: 'identifier',
      prefix,
      replaceStart: safeOffset - prefix.length,
      replaceEnd: safeOffset,
      enclosingCall,
      argIndex,
      inCommentOrString,
    };
  }

  return {
    mode: 'argument',
    prefix: '',
    replaceStart: safeOffset,
    replaceEnd: safeOffset,
    enclosingCall,
    argIndex,
    inCommentOrString,
  };
}

function buildBoardAndCircuitPinItems(
  boardType: McuBoardType | undefined,
  mcuComponent: CircuitComponent | null | undefined,
  components: CircuitComponent[],
  connections: CircuitConnection[]
): McuCompletionItem[] {
  const targetBoard: McuBoardType = boardType ?? 'mcu_arduino';
  const spec = MCU_BOARD_SPECS[targetBoard];
  const connectedMap = buildConnectedMcuPinMap(mcuComponent, targetBoard, components, connections);
  const items: McuCompletionItem[] = [];
  const emittedLabels = new Set<string>();

  if (spec) {
    for (const pin of spec.pins) {
      const binding = connectedMap.get(pin.label);
      const isWired = Boolean(binding && binding.targets.length > 0);
      const isGpio = PROGRAMMABLE_PIN_ROLES.has(pin.role);
      if (!isWired && !isGpio) continue;

      emittedLabels.add(pin.label);
      const targetsText = binding ? binding.targets.join(', ') : '';
      const roleTags = [
        pin.role.toUpperCase(),
        pin.pwm ? 'PWM' : null,
        pin.adcChannel !== undefined ? `ADC${pin.adcChannel}` : null,
        pin.altFunction ? pin.altFunction : null,
      ]
        .filter(Boolean)
        .join(' · ');

      items.push({
        id: `pin:${pin.label}`,
        label: pin.label,
        insertText: pin.label,
        kind: isWired ? 'wire' : 'pin',
        detail: isWired
          ? `Wired -> ${targetsText}`
          : `Pin ${pin.physicalPin}${roleTags ? ` · ${roleTags}` : ''}`,
        documentation: isWired
          ? `${spec.modelName} pin ${pin.label} (phys #${pin.physicalPin}${roleTags ? `, ${roleTags}` : ''}) wired to ${targetsText}.`
          : `${spec.modelName} GPIO pin ${pin.label} (phys #${pin.physicalPin}${roleTags ? `, ${roleTags}` : ''}).`,
        connectedTarget: isWired ? targetsText : undefined,
        pinRole: pin.role,
        searchText: [pin.label, pin.altFunction ?? '', targetsText, pin.role, spec.modelName]
          .filter(Boolean)
          .join(' '),
        baseScore: isWired ? 115 : 88,
      });
    }
  }

  // Also include any wired MCU port not matched in spec.pins
  for (const [pinLabel, binding] of connectedMap.entries()) {
    if (emittedLabels.has(pinLabel)) continue;
    const targetsText = binding.targets.join(', ');
    items.push({
      id: `wire:${pinLabel}`,
      label: pinLabel,
      insertText: pinLabel,
      kind: 'wire',
      detail: `Wired -> ${targetsText}`,
      documentation: `Circuit connection on ${pinLabel} wired to ${targetsText}.`,
      connectedTarget: targetsText,
      searchText: `${pinLabel} ${targetsText}`,
      baseScore: 112,
    });
  }

  return items;
}

function scoreMatch(item: McuCompletionItem, prefix: string, context: McuCompletionContext): number | null {
  const pLower = prefix.toLowerCase();
  const labelLower = item.label.toLowerCase();
  const searchLower = (item.searchText ?? item.label).toLowerCase();

  let matchBonus = 0;
  if (prefix.length === 0) {
    matchBonus = 10;
  } else if (labelLower === pLower) {
    matchBonus = 120;
  } else if (labelLower.startsWith(pLower)) {
    matchBonus = 95 - Math.min(20, labelLower.length - pLower.length);
  } else if (searchLower.split(/[\s(),./:->]+/).some((part) => part.startsWith(pLower))) {
    matchBonus = 60;
  } else if (labelLower.includes(pLower)) {
    matchBonus = 45;
  } else if (searchLower.includes(pLower)) {
    matchBonus = 30;
  } else {
    return null;
  }

  // Context-aware call-site ranking boost
  let contextBonus = 0;
  if (context.enclosingCall) {
    if (context.argIndex === 0 && PIN_FIRST_ARG_FUNCTIONS.has(context.enclosingCall)) {
      if (item.kind === 'wire') contextBonus += 80;
      else if (item.kind === 'pin') contextBonus += 55;
      else if (item.label === 'LED_BUILTIN') contextBonus += 45;
      else if (item.detail.startsWith('#define')) contextBonus += 40;
    } else if (context.argIndex === 1 && MODE_SECOND_ARG_FUNCTIONS.has(context.enclosingCall)) {
      if (item.label === 'OUTPUT' || item.label === 'INPUT' || item.label === 'INPUT_PULLUP') {
        contextBonus += 90;
      }
    } else if (context.argIndex === 1 && LOGIC_SECOND_ARG_FUNCTIONS.has(context.enclosingCall)) {
      if (item.label === 'HIGH' || item.label === 'LOW') {
        contextBonus += 90;
      }
    }
  }

  return item.baseScore + matchBonus + contextBonus;
}

/**
 * Query ranked hardware C++ functions, board pins, wired circuit component pins,
 * peripheral object members, and sketch symbols at `cursorOffset`.
 */
export function getMcuCodeCompletions(options: McuCompletionQueryOptions): McuCompletionResult {
  const {
    code,
    cursorOffset,
    boardType,
    mcuComponent = null,
    components = [],
    connections = [],
    forceOpen = false,
    maxResults = 16,
  } = options;

  const context = extractCompletionContext(code, cursorOffset);

  if (context.inCommentOrString && !forceOpen) {
    return { context, items: [] };
  }

  if (context.mode === 'argument' && !forceOpen) {
    return { context, items: [] };
  }

  const { globals, varTypes } = extractSketchSymbols(code);

  // Member completions: `Serial.`, `Wire.`, `EEPROM.`, `myServo.`
  if (context.mode === 'member' && context.objectName) {
    const targetType = varTypes.get(context.objectName) ?? context.objectName;
    const rawMembers = MEMBER_CATALOG[targetType] ?? [];
    const mapped: McuCompletionItem[] = rawMembers.map((entry) => ({
      id: `member:${targetType}.${entry.label}`,
      label: entry.label,
      insertText: entry.insertText,
      cursorBackstep: entry.cursorBackstep,
      kind: entry.kind,
      detail: `${targetType}.${entry.label} — ${entry.detail}`,
      documentation: entry.documentation,
      baseScore: entry.baseScore ?? 85,
    }));

    const scored = mapped
      .map((item) => ({ item, score: scoreMatch(item, context.prefix, context) }))
      .filter((entry): entry is { item: McuCompletionItem; score: number } => entry.score !== null)
      .sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label))
      .slice(0, maxResults)
      .map((entry) => entry.item);

    return { context, items: scored };
  }

  // Identifier / argument completions
  const pinItems = buildBoardAndCircuitPinItems(boardType, mcuComponent, components, connections);
  const catalogItems: McuCompletionItem[] = [
    ...pinItems,
    ...globals,
    ...HARDWARE_FUNCTION_CATALOG.map((entry) => ({
      id: `fn:${entry.label}`,
      label: entry.label,
      insertText: entry.insertText,
      cursorBackstep: entry.cursorBackstep,
      kind: entry.kind,
      detail: entry.detail,
      documentation: entry.documentation,
      baseScore: entry.baseScore ?? 80,
    })),
    ...HARDWARE_CONSTANT_CATALOG.map((entry) => ({
      id: `const:${entry.label}`,
      label: entry.label,
      insertText: entry.insertText,
      cursorBackstep: entry.cursorBackstep,
      kind: entry.kind,
      detail: entry.detail,
      documentation: entry.documentation,
      baseScore: entry.baseScore ?? 75,
    })),
    ...CPP_TYPE_CATALOG.map((entry) => ({
      id: `type:${entry.label}`,
      label: entry.label,
      insertText: entry.insertText,
      cursorBackstep: entry.cursorBackstep,
      kind: entry.kind,
      detail: entry.detail,
      documentation: entry.documentation,
      baseScore: entry.baseScore ?? 70,
    })),
  ];

  // Deduplicate by label keeping highest baseScore
  const deduped = new Map<string, McuCompletionItem>();
  for (const item of catalogItems) {
    const prev = deduped.get(item.label);
    if (!prev || item.baseScore > prev.baseScore) {
      deduped.set(item.label, item);
    }
  }

  const scored = Array.from(deduped.values())
    .map((item) => ({ item, score: scoreMatch(item, context.prefix, context) }))
    .filter((entry): entry is { item: McuCompletionItem; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label))
    .slice(0, maxResults)
    .map((entry) => entry.item);

  return { context, items: scored };
}

/**
 * Apply the chosen completion into `code`, replacing `[replaceStart, replaceEnd]`
 * and returning the updated string plus the resulting cursor offset.
 */
export function applyMcuCodeCompletion(
  code: string,
  item: McuCompletionItem,
  replaceStart: number,
  replaceEnd: number
): { nextCode: string; nextCursorOffset: number } {
  const safeStart = Math.max(0, Math.min(code.length, replaceStart));
  const safeEnd = Math.max(safeStart, Math.min(code.length, replaceEnd));
  const nextCode = `${code.slice(0, safeStart)}${item.insertText}${code.slice(safeEnd)}`;
  const rawCaret = safeStart + item.insertText.length - (item.cursorBackstep ?? 0);
  const nextCursorOffset = Math.max(safeStart, Math.min(nextCode.length, rawCaret));
  return { nextCode, nextCursorOffset };
}
