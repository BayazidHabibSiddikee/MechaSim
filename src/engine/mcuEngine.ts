import {
  CompiledMcuProgram,
  MCU_SKETCH_PRESETS,
  McuFirmwareDiagnostic,
  McuPinModeSetting,
  McuAudioBusPinSample,
  compileMcuFirmware,
} from './mcuFirmwareCompiler';
import {
  CpuStatusFlags,
  MCU_CPU_MEMORY_SPEC,
  McuCyclePhase,
  McuCycleVmState,
  McuDisasmLine,
  McuPatchMode,
  buildProgramDisassembly,
  createDefaultCpuStatusFlags,
  createEmptyRegisterBank,
  executeMcuCycleSlice,
} from './mcuCycleSimulator';

export type McuBoardType =
  | 'esp32_devkit'
  | 'esp32_s3'
  | 'esp8266_nodemcu'
  | 'esp32_c3'
  | 'esp32_c6'
  | 'esp32_s2'
  | 'esp32_cam'
  | 'esp8266_d1_mini'
  | 'stm32_nucleo'
  | 'stm32_bluepill'
  | 'stm32_blackpill'
  | 'stm32_nucleo_g431'
  | 'stm32_discovery'
  | 'stm32_nucleo_h7'
  | 'mcu_arduino'
  | 'arduino_nano'
  | 'arduino_mega'
  | 'arduino_pro_mini'
  | 'arduino_leonardo'
  | 'arduino_micro'
  | 'arduino_uno_r4'
  | 'arduino_due'
  | 'arduino_nano_esp32'
  | 'atmega8'
  | 'atmega32'
  | 'rpi_pico';

export type McuOperatingMode =
  | 'follow'
  | 'latch'
  | 'toggle'
  | 'timer'
  | 'blink'
  | 'script'
  | 'firmware';

export type McuPinSide = 'top' | 'bottom' | 'left' | 'right';
export type McuPinRole =
  | 'power_in'
  | 'power_rail'
  | 'gnd'
  | 'gpio'
  | 'adc'
  | 'pwm'
  | 'led'
  | 'reset';

export interface McuPinSpec {
  /** Exact wireable port label in catalog & netlist (unique per board) */
  label: string;
  /** Real physical pin number on package / board header */
  physicalPin: number;
  /** Short hardware silkscreen / secondary peripheral tag */
  altFunction?: string;
  side: McuPinSide;
  offset: number;
  role: McuPinRole;
  pwm?: boolean;
  adcChannel?: number;
  railVoltage?: number;
  legacyDir?: 'in' | 'out';
}

export interface McuBoardSpec {
  type: McuBoardType;
  modelName: string;
  packageLabel: string;
  architecture: string;
  clockMhz: number;
  logicVoltage: 3.3 | 5;
  logicHighThresholdV: number;
  defaultSize: readonly [number, number];
  boardDimensions3D: {
    railW: number;
    housingW: number;
    housingH: number;
    housingD: number;
  };
  pins: readonly McuPinSpec[];
  powerPins: readonly string[];
  /** Primary default input pins used by simple GUI modes (follow/latch/toggle/timer/blink) */
  inputPins: readonly string[];
  /** Primary default output pins used by simple GUI modes (follow/latch/toggle/timer/blink) */
  outputPins: readonly string[];
  /** All programmable bidirectional GPIO pins (including ADC/PWM/LED pins) */
  gpioPins: readonly string[];
  /** Real hardware ADC-capable pins */
  adcPins: readonly string[];
  /** Real hardware PWM-capable pins */
  pwmPins: readonly string[];
  ledPin: string;
  pcbHex: string;
  accentHex: string;
  defaultProgram: string;
  defaultFirmware: string;
}

interface RawPinEntry {
  label: string;
  physicalPin: number;
  alt?: string;
  role: McuPinRole;
  pwm?: boolean;
  adc?: number;
  railV?: number;
  dir?: 'in' | 'out';
}

function layoutEdgePins(
  side: McuPinSide,
  entries: RawPinEntry[],
  startOffset = 0.06,
  endOffset = 0.94
): McuPinSpec[] {
  const n = entries.length;
  return entries.map((e, i) => ({
    label: e.label,
    physicalPin: e.physicalPin,
    altFunction: e.alt,
    side,
    offset:
      n === 1
        ? (startOffset + endOffset) / 2
        : Number((startOffset + (i * (endOffset - startOffset)) / (n - 1)).toFixed(4)),
    role: e.role,
    pwm: e.pwm,
    adcChannel: e.adc,
    railVoltage: e.railV,
    legacyDir: e.dir,
  }));
}

function isProgrammableRole(role: McuPinRole): boolean {
  return role === 'gpio' || role === 'adc' || role === 'pwm' || role === 'led';
}

function finalizeBoardSpec(
  base: Omit<
    McuBoardSpec,
    'powerPins' | 'gpioPins' | 'adcPins' | 'pwmPins'
  >
): McuBoardSpec {
  const powerPins = base.pins
    .filter((p) => p.role === 'power_in' || p.role === 'power_rail' || p.role === 'gnd')
    .map((p) => p.label);
  const gpioPins = base.pins
    .filter((p) => isProgrammableRole(p.role))
    .map((p) => p.label);
  const adcPins = base.pins
    .filter((p) => p.adcChannel !== undefined)
    .map((p) => p.label);
  const pwmPins = base.pins
    .filter((p) => Boolean(p.pwm))
    .map((p) => p.label);
  return {
    ...base,
    powerPins,
    gpioPins,
    adcPins,
    pwmPins,
  };
}

// ----------------------------------------------------------------------------
// Authentic Real-World Board & IC Pinouts (11 Distinct Hardware Targets)
// ----------------------------------------------------------------------------

// 1. ESP32-WROOM-32 DevKit V1 (30-Pin Dual-Row)
const ESP32_DEVKIT_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'EN', physicalPin: 1, alt: 'CHIP_PU', role: 'reset' },
      { label: 'VP', physicalPin: 2, alt: 'IO36/ADC0', role: 'adc', adc: 0 },
      { label: 'VN', physicalPin: 3, alt: 'IO39/ADC3', role: 'adc', adc: 3 },
      { label: 'GPIO34', physicalPin: 4, alt: 'ADC6', role: 'adc', adc: 6 },
      { label: 'GPIO35', physicalPin: 5, alt: 'ADC7', role: 'adc', adc: 7 },
      { label: 'GPIO32', physicalPin: 6, alt: 'ADC4/T9', role: 'gpio', pwm: true, adc: 4 },
      { label: 'GPIO33', physicalPin: 7, alt: 'ADC5/T8', role: 'gpio', pwm: true, adc: 5 },
      { label: 'GPIO25', physicalPin: 8, alt: 'DAC1', role: 'pwm', pwm: true, adc: 18 },
      { label: 'GPIO26', physicalPin: 9, alt: 'DAC2', role: 'pwm', pwm: true, adc: 19 },
      { label: 'GPIO27', physicalPin: 10, alt: 'T7', role: 'gpio', pwm: true },
      { label: 'GPIO14', physicalPin: 11, alt: 'HSPI_CLK', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GPIO12', physicalPin: 12, alt: 'HSPI_MISO', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GND2', physicalPin: 13, alt: 'GND', role: 'gnd', railV: 0 },
      { label: 'GPIO13', physicalPin: 14, alt: 'HSPI_MOSI', role: 'gpio', pwm: true, dir: 'in' },
      { label: '5V', physicalPin: 15, alt: 'VIN', role: 'power_in', railV: 5 },
    ],
    0.07,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: '3V3', physicalPin: 16, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'GND', physicalPin: 17, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GPIO15', physicalPin: 18, alt: 'HSPI_CS', role: 'gpio', pwm: true },
      { label: 'GPIO2', physicalPin: 19, alt: 'LED', role: 'led', pwm: true, dir: 'out' },
      { label: 'GPIO4', physicalPin: 20, alt: 'ADC2_0', role: 'gpio', pwm: true, adc: 10, dir: 'in' },
      { label: 'GPIO16', physicalPin: 21, alt: 'RX2', role: 'gpio', pwm: true },
      { label: 'GPIO17', physicalPin: 22, alt: 'TX2', role: 'gpio', pwm: true },
      { label: 'GPIO5', physicalPin: 23, alt: 'VSPI_CS', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GPIO18', physicalPin: 24, alt: 'VSPI_CLK', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO19', physicalPin: 25, alt: 'VSPI_MISO', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO21', physicalPin: 26, alt: 'SDA', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'RX0', physicalPin: 27, alt: 'GPIO3', role: 'gpio' },
      { label: 'TX0', physicalPin: 28, alt: 'GPIO1', role: 'gpio' },
      { label: 'GPIO22', physicalPin: 29, alt: 'SCL', role: 'gpio', pwm: true },
      { label: 'GPIO23', physicalPin: 30, alt: 'VSPI_MOSI', role: 'gpio', pwm: true },
    ],
    0.07,
    0.94
  ),
];

// 2. ESP32-S3-DevKitC-1 (34-Pin Dual USB-C)
const ESP32_S3_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: '3V3', physicalPin: 1, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'RST', physicalPin: 3, alt: 'EN', role: 'reset' },
      { label: 'GPIO4', physicalPin: 4, alt: 'ADC1_3', role: 'gpio', pwm: true, adc: 3, dir: 'in' },
      { label: 'GPIO5', physicalPin: 5, alt: 'ADC1_4', role: 'gpio', pwm: true, adc: 4, dir: 'in' },
      { label: 'GPIO6', physicalPin: 6, alt: 'ADC1_5', role: 'gpio', pwm: true, adc: 5 },
      { label: 'GPIO7', physicalPin: 7, alt: 'ADC1_6', role: 'gpio', pwm: true, adc: 6 },
      { label: 'GPIO15', physicalPin: 8, alt: 'XTAL_32K', role: 'gpio', pwm: true },
      { label: 'GPIO16', physicalPin: 9, alt: 'XTAL_32K', role: 'gpio', pwm: true },
      { label: 'GPIO17', physicalPin: 10, alt: 'TX1', role: 'gpio', pwm: true },
      { label: 'GPIO18', physicalPin: 11, alt: 'RX1', role: 'gpio', pwm: true },
      { label: 'GPIO8', physicalPin: 12, alt: 'SDA', role: 'gpio', pwm: true },
      { label: 'GPIO3', physicalPin: 13, alt: 'ADC1_2', role: 'gpio', pwm: true, adc: 2 },
      { label: 'GPIO9', physicalPin: 15, alt: 'SCL', role: 'gpio', pwm: true },
      { label: 'GPIO10', physicalPin: 16, alt: 'FSPICS', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO11', physicalPin: 17, alt: 'FSPID', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO12', physicalPin: 18, alt: 'FSPICLK', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO13', physicalPin: 19, alt: 'FSPIQ', role: 'pwm', pwm: true, dir: 'out' },
    ],
    0.06,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: '5V', physicalPin: 23, alt: 'VIN', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 24, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GPIO1', physicalPin: 39, alt: 'ADC1_0', role: 'gpio', pwm: true, adc: 0, dir: 'in' },
      { label: 'GPIO2', physicalPin: 38, alt: 'ADC1_1', role: 'gpio', pwm: true, adc: 1, dir: 'in' },
      { label: 'GPIO42', physicalPin: 37, alt: 'MTMS', role: 'gpio', pwm: true },
      { label: 'GPIO41', physicalPin: 36, alt: 'MTDI', role: 'gpio', pwm: true },
      { label: 'GPIO40', physicalPin: 35, alt: 'MTDO', role: 'gpio', pwm: true },
      { label: 'GPIO39', physicalPin: 34, alt: 'MTCK', role: 'gpio', pwm: true },
      { label: 'GPIO38', physicalPin: 33, alt: 'FSPIWP', role: 'gpio', pwm: true },
      { label: 'GPIO37', physicalPin: 32, alt: 'SPIDQS', role: 'gpio', pwm: true },
      { label: 'GPIO36', physicalPin: 31, alt: 'SPIIO7', role: 'gpio', pwm: true },
      { label: 'GPIO35', physicalPin: 30, alt: 'SPIIO6', role: 'gpio', pwm: true },
      { label: 'GPIO0', physicalPin: 29, alt: 'BOOT', role: 'gpio' },
      { label: 'GPIO45', physicalPin: 28, alt: 'VSPI', role: 'gpio', pwm: true },
      { label: 'GPIO48', physicalPin: 27, alt: 'RGB_LED', role: 'led', pwm: true, dir: 'out' },
      { label: 'GPIO47', physicalPin: 26, alt: 'SPICLK', role: 'gpio', pwm: true },
      { label: 'GPIO21', physicalPin: 25, alt: 'IO21', role: 'gpio', pwm: true },
    ],
    0.06,
    0.94
  ),
];

// 3. ESP8266 NodeMCU v3 (ESP-12E, 26 Exposed Pins)
const ESP8266_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'A0', physicalPin: 1, alt: 'ADC0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'GND2', physicalPin: 2, alt: 'GND', role: 'gnd', railV: 0 },
      { label: 'VU', physicalPin: 3, alt: 'VUSB_5V', role: 'power_rail', railV: 5 },
      { label: 'GPIO10', physicalPin: 4, alt: 'SDD3', role: 'gpio' },
      { label: 'GPIO9', physicalPin: 5, alt: 'SDD2', role: 'gpio' },
      { label: 'EN', physicalPin: 11, alt: 'CH_PD', role: 'reset' },
      { label: 'RST', physicalPin: 12, alt: 'RESET', role: 'reset' },
      { label: '3V3_B', physicalPin: 13, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: '5V', physicalPin: 15, alt: 'VIN', role: 'power_in', railV: 5 },
      { label: 'D8', physicalPin: 22, alt: 'IO15/CS', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D7', physicalPin: 23, alt: 'IO13/RX2', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D6', physicalPin: 24, alt: 'IO12/MISO', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D5', physicalPin: 25, alt: 'IO14/SCK', role: 'gpio', pwm: true, dir: 'in' },
    ],
    0.07,
    0.93
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'D0', physicalPin: 30, alt: 'IO16/WAKE', role: 'gpio', dir: 'out' },
      { label: 'D1', physicalPin: 29, alt: 'IO5/SCL', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D2', physicalPin: 28, alt: 'IO4/SDA', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D3', physicalPin: 27, alt: 'IO0/FLASH', role: 'gpio', pwm: true },
      { label: 'D4', physicalPin: 26, alt: 'IO2/LED', role: 'led', pwm: true, dir: 'out' },
      { label: '3V3', physicalPin: 21, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'GND', physicalPin: 20, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'RX', physicalPin: 19, alt: 'IO3/RX0', role: 'gpio' },
      { label: 'TX', physicalPin: 18, alt: 'IO1/TX0', role: 'gpio' },
      { label: 'GND3', physicalPin: 17, alt: 'GND', role: 'gnd', railV: 0 },
      { label: '3V3_C', physicalPin: 16, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'CLK', physicalPin: 10, alt: 'SDCLK', role: 'gpio' },
      { label: 'SD0', physicalPin: 9, alt: 'SDD0', role: 'gpio' },
    ],
    0.07,
    0.93
  ),
];

// 4. Arduino Uno R3 (ATmega328P — Real Top Digital PWM~ + Bottom Power & Analog Headers)
const ARDUINO_UNO_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'D13', physicalPin: 18, alt: 'SCK/LED', role: 'led', dir: 'out' },
      { label: 'D12', physicalPin: 17, alt: 'MISO', role: 'gpio' },
      { label: 'D11', physicalPin: 16, alt: 'MOSI~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D10', physicalPin: 15, alt: 'SS~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D9', physicalPin: 14, alt: 'OC1A~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D8', physicalPin: 13, alt: 'ICP1', role: 'gpio', dir: 'out' },
      { label: 'D7', physicalPin: 12, alt: 'PD7', role: 'gpio' },
      { label: 'D6', physicalPin: 11, alt: 'OC0A~', role: 'gpio', pwm: true },
      { label: 'D5', physicalPin: 10, alt: 'OC0B~', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D4', physicalPin: 9, alt: 'T0', role: 'gpio', dir: 'in' },
      { label: 'D3', physicalPin: 8, alt: 'INT1~', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D2', physicalPin: 7, alt: 'INT0', role: 'gpio', dir: 'in' },
      { label: 'D1', physicalPin: 6, alt: 'TX', role: 'gpio' },
      { label: 'D0', physicalPin: 5, alt: 'RX', role: 'gpio' },
    ],
    0.16,
    0.95
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'RST', physicalPin: 19, alt: 'RESET', role: 'reset' },
      { label: '3V3', physicalPin: 20, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: '5V', physicalPin: 21, alt: '5.0V', role: 'power_rail', railV: 5 },
      { label: 'GND', physicalPin: 22, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'VIN', physicalPin: 24, alt: '7-12V', role: 'power_in', railV: 9 },
    ],
    0.20,
    0.50
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'A0', physicalPin: 25, alt: 'ADC0', role: 'adc', adc: 0 },
      { label: 'A1', physicalPin: 26, alt: 'ADC1', role: 'adc', adc: 1 },
      { label: 'A2', physicalPin: 27, alt: 'ADC2', role: 'adc', adc: 2 },
      { label: 'A3', physicalPin: 28, alt: 'ADC3', role: 'adc', adc: 3 },
      { label: 'A4', physicalPin: 29, alt: 'SDA', role: 'adc', adc: 4 },
      { label: 'A5', physicalPin: 30, alt: 'SCL', role: 'adc', adc: 5 },
    ],
    0.58,
    0.95
  ),
];

// 5. Arduino Nano V3 (ATmega328P — Real 30-Pin Dual-Row DIP Breadboard Form)
const ARDUINO_NANO_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'D12', physicalPin: 15, alt: 'MISO', role: 'gpio' },
      { label: 'D11', physicalPin: 14, alt: 'MOSI~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D10', physicalPin: 13, alt: 'SS~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D9', physicalPin: 12, alt: 'OC1A~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D8', physicalPin: 11, alt: 'PB0', role: 'gpio' },
      { label: 'D7', physicalPin: 10, alt: 'PD7', role: 'gpio' },
      { label: 'D6', physicalPin: 9, alt: 'OC0A~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D5', physicalPin: 8, alt: 'OC0B~', role: 'gpio', pwm: true },
      { label: 'D4', physicalPin: 7, alt: 'PD4', role: 'gpio' },
      { label: 'D3', physicalPin: 6, alt: 'INT1~', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D2', physicalPin: 5, alt: 'INT0', role: 'gpio', dir: 'in' },
      { label: 'GND2', physicalPin: 4, alt: 'GND', role: 'gnd', railV: 0 },
      { label: 'RST', physicalPin: 3, alt: 'RESET', role: 'reset' },
      { label: 'RX0', physicalPin: 2, alt: 'D0', role: 'gpio' },
      { label: 'TX1', physicalPin: 1, alt: 'D1', role: 'gpio' },
    ],
    0.07,
    0.93
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'D13', physicalPin: 16, alt: 'SCK/LED', role: 'led', dir: 'out' },
      { label: '3V3', physicalPin: 17, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'AREF', physicalPin: 18, alt: 'REF', role: 'power_in', railV: 5 },
      { label: 'A0', physicalPin: 19, alt: 'ADC0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'A1', physicalPin: 20, alt: 'ADC1', role: 'adc', adc: 1, dir: 'in' },
      { label: 'A2', physicalPin: 21, alt: 'ADC2', role: 'adc', adc: 2 },
      { label: 'A3', physicalPin: 22, alt: 'ADC3', role: 'adc', adc: 3 },
      { label: 'A4', physicalPin: 23, alt: 'SDA', role: 'adc', adc: 4 },
      { label: 'A5', physicalPin: 24, alt: 'SCL', role: 'adc', adc: 5 },
      { label: 'A6', physicalPin: 25, alt: 'ADC6', role: 'adc', adc: 6 },
      { label: 'A7', physicalPin: 26, alt: 'ADC7', role: 'adc', adc: 7 },
      { label: '5V', physicalPin: 27, alt: '5.0V', role: 'power_rail', railV: 5 },
      { label: 'RST2', physicalPin: 28, alt: 'RESET', role: 'reset' },
      { label: 'GND', physicalPin: 29, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'VIN', physicalPin: 30, alt: '7-12V', role: 'power_in', railV: 9 },
    ],
    0.07,
    0.93
  ),
];

// 6. Arduino Mega 2560 R3 (Large Format — Top PWM/Comm, Bottom Power+A0..A11, Right D22..D53)
const ARDUINO_MEGA_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'D13', physicalPin: 14, alt: 'PWM/LED', role: 'led', pwm: true, dir: 'out' },
      { label: 'D12', physicalPin: 13, alt: 'PWM~', role: 'gpio', pwm: true },
      { label: 'D11', physicalPin: 12, alt: 'PWM~', role: 'gpio', pwm: true },
      { label: 'D10', physicalPin: 11, alt: 'PWM~', role: 'gpio', pwm: true },
      { label: 'D9', physicalPin: 10, alt: 'PWM~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D8', physicalPin: 9, alt: 'PWM~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D7', physicalPin: 8, alt: 'PWM~', role: 'gpio', pwm: true },
      { label: 'D6', physicalPin: 7, alt: 'PWM~', role: 'gpio', pwm: true },
      { label: 'D5', physicalPin: 6, alt: 'PWM~', role: 'gpio', pwm: true },
      { label: 'D4', physicalPin: 5, alt: 'PWM~', role: 'gpio', pwm: true },
      { label: 'D3', physicalPin: 4, alt: 'INT5~', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D2', physicalPin: 3, alt: 'INT4~', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D1', physicalPin: 2, alt: 'TX0', role: 'gpio' },
      { label: 'D0', physicalPin: 1, alt: 'RX0', role: 'gpio' },
      { label: 'D18', physicalPin: 19, alt: 'TX1', role: 'gpio' },
      { label: 'D19', physicalPin: 20, alt: 'RX1', role: 'gpio' },
    ],
    0.13,
    0.90
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'RST', physicalPin: 23, alt: 'RESET', role: 'reset' },
      { label: '3V3', physicalPin: 24, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: '5V', physicalPin: 25, alt: '5.0V', role: 'power_rail', railV: 5 },
      { label: 'GND', physicalPin: 26, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'VIN', physicalPin: 28, alt: '7-12V', role: 'power_in', railV: 9 },
    ],
    0.15,
    0.37
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'A0', physicalPin: 54, alt: 'ADC0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'A1', physicalPin: 55, alt: 'ADC1', role: 'adc', adc: 1 },
      { label: 'A2', physicalPin: 56, alt: 'ADC2', role: 'adc', adc: 2 },
      { label: 'A3', physicalPin: 57, alt: 'ADC3', role: 'adc', adc: 3 },
      { label: 'A4', physicalPin: 58, alt: 'ADC4', role: 'adc', adc: 4 },
      { label: 'A5', physicalPin: 59, alt: 'ADC5', role: 'adc', adc: 5 },
      { label: 'A6', physicalPin: 60, alt: 'ADC6', role: 'adc', adc: 6 },
      { label: 'A7', physicalPin: 61, alt: 'ADC7', role: 'adc', adc: 7 },
      { label: 'A8', physicalPin: 62, alt: 'ADC8', role: 'adc', adc: 8 },
      { label: 'A9', physicalPin: 63, alt: 'ADC9', role: 'adc', adc: 9 },
      { label: 'A10', physicalPin: 64, alt: 'ADC10', role: 'adc', adc: 10 },
      { label: 'A11', physicalPin: 65, alt: 'ADC11', role: 'adc', adc: 11 },
    ],
    0.43,
    0.90
  ),
  ...layoutEdgePins(
    'right',
    [
      { label: 'D22', physicalPin: 30, alt: 'PA0', role: 'gpio', dir: 'in' },
      { label: 'D24', physicalPin: 32, alt: 'PA2', role: 'gpio' },
      { label: 'D26', physicalPin: 34, alt: 'PA4', role: 'gpio' },
      { label: 'D44', physicalPin: 44, alt: 'PWM~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D45', physicalPin: 45, alt: 'PWM~', role: 'pwm', pwm: true },
      { label: 'D46', physicalPin: 46, alt: 'PWM~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D52', physicalPin: 52, alt: 'SCK', role: 'gpio' },
      { label: 'D53', physicalPin: 53, alt: 'SS', role: 'gpio' },
    ],
    0.10,
    0.90
  ),
];

// 7. ATmega8A-PU (Authentic 28-Pin PDIP — Pins 1..14 Bottom, 28..15 Top Counter-Clockwise)
const ATMEGA8_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'PC6', physicalPin: 1, alt: 'RESET', role: 'reset' },
      { label: 'PD0', physicalPin: 2, alt: 'RXD', role: 'gpio' },
      { label: 'PD1', physicalPin: 3, alt: 'TXD', role: 'gpio' },
      { label: 'PD2', physicalPin: 4, alt: 'INT0', role: 'gpio', dir: 'in' },
      { label: 'PD3', physicalPin: 5, alt: 'INT1', role: 'gpio', dir: 'in' },
      { label: 'PD4', physicalPin: 6, alt: 'T0', role: 'gpio', dir: 'in' },
      { label: 'VCC', physicalPin: 7, alt: '+5V', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 8, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'PB6', physicalPin: 9, alt: 'XTAL1', role: 'gpio' },
      { label: 'PB7', physicalPin: 10, alt: 'XTAL2', role: 'gpio' },
      { label: 'PD5', physicalPin: 11, alt: 'T1', role: 'gpio' },
      { label: 'PD6', physicalPin: 12, alt: 'AIN0', role: 'gpio' },
      { label: 'PD7', physicalPin: 13, alt: 'AIN1', role: 'gpio' },
      { label: 'PB0', physicalPin: 14, alt: 'ICP1', role: 'gpio', dir: 'out' },
    ],
    0.07,
    0.93
  ),
  ...layoutEdgePins(
    'top',
    [
      { label: 'PC5', physicalPin: 28, alt: 'ADC5/SCL', role: 'adc', adc: 5 },
      { label: 'PC4', physicalPin: 27, alt: 'ADC4/SDA', role: 'adc', adc: 4 },
      { label: 'PC3', physicalPin: 26, alt: 'ADC3', role: 'adc', adc: 3 },
      { label: 'PC2', physicalPin: 25, alt: 'ADC2', role: 'adc', adc: 2 },
      { label: 'PC1', physicalPin: 24, alt: 'ADC1', role: 'adc', adc: 1 },
      { label: 'PC0', physicalPin: 23, alt: 'ADC0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'GND2', physicalPin: 22, alt: 'AGND', role: 'gnd', railV: 0 },
      { label: 'AREF', physicalPin: 21, alt: 'VREF', role: 'power_in', railV: 5 },
      { label: 'AVCC', physicalPin: 20, alt: '+5VA', role: 'power_in', railV: 5 },
      { label: 'PB5', physicalPin: 19, alt: 'SCK/LED', role: 'led', dir: 'out' },
      { label: 'PB4', physicalPin: 18, alt: 'MISO', role: 'gpio' },
      { label: 'PB3', physicalPin: 17, alt: 'OC2~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PB2', physicalPin: 16, alt: 'OC1B~', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PB1', physicalPin: 15, alt: 'OC1A~', role: 'pwm', pwm: true, dir: 'out' },
    ],
    0.07,
    0.93
  ),
];

// 8. ATmega32A-PU (Authentic 40-Pin PDIP — Pins 1..20 Bottom, 40..21 Top Counter-Clockwise)
const ATMEGA32_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'PB0', physicalPin: 1, alt: 'T0', role: 'gpio', dir: 'out' },
      { label: 'PB1', physicalPin: 2, alt: 'T1', role: 'gpio', dir: 'out' },
      { label: 'PB2', physicalPin: 3, alt: 'INT2', role: 'gpio' },
      { label: 'PB3', physicalPin: 4, alt: 'OC0~', role: 'pwm', pwm: true },
      { label: 'PB4', physicalPin: 5, alt: 'SS', role: 'gpio' },
      { label: 'PB5', physicalPin: 6, alt: 'MOSI', role: 'gpio' },
      { label: 'PB6', physicalPin: 7, alt: 'MISO', role: 'gpio' },
      { label: 'PB7', physicalPin: 8, alt: 'SCK', role: 'gpio' },
      { label: 'RESET', physicalPin: 9, alt: 'RST', role: 'reset' },
      { label: 'VCC', physicalPin: 10, alt: '+5V', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 11, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'XTAL2', physicalPin: 12, alt: 'CLK', role: 'gpio' },
      { label: 'XTAL1', physicalPin: 13, alt: 'CLK', role: 'gpio' },
      { label: 'PD0', physicalPin: 14, alt: 'RXD', role: 'gpio' },
      { label: 'PD1', physicalPin: 15, alt: 'TXD', role: 'gpio' },
      { label: 'PD2', physicalPin: 16, alt: 'INT0', role: 'gpio', dir: 'in' },
      { label: 'PD3', physicalPin: 17, alt: 'INT1', role: 'gpio', dir: 'in' },
      { label: 'PD4', physicalPin: 18, alt: 'OC1B~', role: 'pwm', pwm: true },
      { label: 'PD5', physicalPin: 19, alt: 'OC1A~', role: 'pwm', pwm: true },
      { label: 'PD6', physicalPin: 20, alt: 'ICP1', role: 'gpio' },
    ],
    0.05,
    0.95
  ),
  ...layoutEdgePins(
    'top',
    [
      { label: 'PA0', physicalPin: 40, alt: 'ADC0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'PA1', physicalPin: 39, alt: 'ADC1', role: 'adc', adc: 1, dir: 'in' },
      { label: 'PA2', physicalPin: 38, alt: 'ADC2', role: 'adc', adc: 2 },
      { label: 'PA3', physicalPin: 37, alt: 'ADC3', role: 'adc', adc: 3 },
      { label: 'PA4', physicalPin: 36, alt: 'ADC4', role: 'adc', adc: 4 },
      { label: 'PA5', physicalPin: 35, alt: 'ADC5', role: 'adc', adc: 5 },
      { label: 'PA6', physicalPin: 34, alt: 'ADC6', role: 'adc', adc: 6 },
      { label: 'PA7', physicalPin: 33, alt: 'ADC7', role: 'adc', adc: 7 },
      { label: 'AREF', physicalPin: 32, alt: 'VREF', role: 'power_in', railV: 5 },
      { label: 'GND2', physicalPin: 31, alt: 'AGND', role: 'gnd', railV: 0 },
      { label: 'AVCC', physicalPin: 30, alt: '+5VA', role: 'power_in', railV: 5 },
      { label: 'PC7', physicalPin: 29, alt: 'TOSC2', role: 'gpio' },
      { label: 'PC6', physicalPin: 28, alt: 'TOSC1', role: 'gpio' },
      { label: 'PC5', physicalPin: 27, alt: 'TDI', role: 'gpio' },
      { label: 'PC4', physicalPin: 26, alt: 'TDO', role: 'gpio' },
      { label: 'PC3', physicalPin: 25, alt: 'TMS', role: 'gpio' },
      { label: 'PC2', physicalPin: 24, alt: 'TCK', role: 'gpio' },
      { label: 'PC1', physicalPin: 23, alt: 'SDA', role: 'gpio', dir: 'out' },
      { label: 'PC0', physicalPin: 22, alt: 'SCL', role: 'gpio', dir: 'out' },
      { label: 'PD7', physicalPin: 21, alt: 'OC2~', role: 'led', pwm: true, dir: 'out' },
    ],
    0.05,
    0.95
  ),
];

// 9. STM32F446RE Nucleo-64 (Large White Board with ST-LINK + Morpho/Arduino Headers)
const STM32_NUCLEO_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'PC13', physicalPin: 23, alt: 'USER_LED', role: 'led', dir: 'out' },
      { label: 'PC14', physicalPin: 25, alt: 'OSC32', role: 'gpio' },
      { label: 'PC15', physicalPin: 27, alt: 'OSC32', role: 'gpio' },
      { label: 'PB8', physicalPin: 3, alt: 'SCL/D15', role: 'pwm', pwm: true },
      { label: 'PB9', physicalPin: 5, alt: 'SDA/D14', role: 'pwm', pwm: true },
      { label: 'PB6', physicalPin: 17, alt: 'TIM4/D10', role: 'pwm', pwm: true },
      { label: 'PA5', physicalPin: 11, alt: 'LD2/D13', role: 'gpio', pwm: true },
      { label: 'PA6', physicalPin: 13, alt: 'MISO/D12', role: 'adc', pwm: true, adc: 6 },
      { label: 'PA7', physicalPin: 15, alt: 'MOSI/D11', role: 'adc', pwm: true, adc: 7 },
      { label: 'PB10', physicalPin: 25, alt: 'TIM2/D6', role: 'pwm', pwm: true },
      { label: 'PB4', physicalPin: 27, alt: 'TIM3/D5', role: 'pwm', pwm: true },
      { label: 'PB5', physicalPin: 29, alt: 'TIM3/D4', role: 'pwm', pwm: true },
      { label: 'PB3', physicalPin: 31, alt: 'SWO/D3', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PA10', physicalPin: 33, alt: 'RX1/D2', role: 'gpio' },
      { label: 'PA2', physicalPin: 35, alt: 'ADC2/TX2', role: 'adc', adc: 2, dir: 'in' },
      { label: 'PA3', physicalPin: 37, alt: 'ADC3/RX2', role: 'adc', adc: 3, dir: 'in' },
    ],
    0.20,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'VIN', physicalPin: 24, alt: '7-12V', role: 'power_in', railV: 9 },
      { label: 'GND', physicalPin: 20, alt: '0V', role: 'gnd', railV: 0 },
      { label: '5V', physicalPin: 18, alt: 'E5V', role: 'power_rail', railV: 5 },
      { label: '3V3', physicalPin: 16, alt: 'VDD', role: 'power_rail', railV: 3.3 },
      { label: 'NRST', physicalPin: 14, alt: 'RESET', role: 'reset' },
      { label: 'PA0', physicalPin: 28, alt: 'ADC0/A0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'PA1', physicalPin: 30, alt: 'ADC1/A1', role: 'adc', adc: 1, dir: 'in' },
      { label: 'PA4', physicalPin: 32, alt: 'DAC1/A2', role: 'adc', adc: 4 },
      { label: 'PB0', physicalPin: 34, alt: 'ADC8/A3', role: 'pwm', pwm: true, adc: 8, dir: 'out' },
      { label: 'PC1', physicalPin: 36, alt: 'ADC11/A4', role: 'adc', adc: 11 },
      { label: 'PC0', physicalPin: 38, alt: 'ADC10/A5', role: 'adc', adc: 10 },
      { label: 'PB1', physicalPin: 26, alt: 'TIM3_CH4', role: 'pwm', pwm: true, adc: 9, dir: 'out' },
      { label: 'PB2', physicalPin: 22, alt: 'BOOT1', role: 'gpio', dir: 'out' },
      { label: 'PB12', physicalPin: 12, alt: 'SPI2_NSS', role: 'gpio' },
      { label: 'PB13', physicalPin: 10, alt: 'SPI2_SCK', role: 'gpio' },
      { label: 'PB14', physicalPin: 8, alt: 'SPI2_MISO', role: 'gpio' },
    ],
    0.20,
    0.94
  ),
];

// 10. STM32F103C8T6 Blue Pill (Authentic 40-Pin Dual-Row Breadboard PCB)
const STM32_BLUEPILL_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'PB12', physicalPin: 1, alt: 'NSS2', role: 'gpio' },
      { label: 'PB13', physicalPin: 2, alt: 'SCK2', role: 'gpio' },
      { label: 'PB14', physicalPin: 3, alt: 'MISO2', role: 'gpio' },
      { label: 'PB15', physicalPin: 4, alt: 'MOSI2', role: 'gpio' },
      { label: 'PA8', physicalPin: 5, alt: 'TIM1_1', role: 'pwm', pwm: true },
      { label: 'PA9', physicalPin: 6, alt: 'TX1', role: 'pwm', pwm: true },
      { label: 'PA10', physicalPin: 7, alt: 'RX1', role: 'pwm', pwm: true },
      { label: 'PA11', physicalPin: 8, alt: 'USB-', role: 'gpio' },
      { label: 'PA12', physicalPin: 9, alt: 'USB+', role: 'gpio' },
      { label: 'PA15', physicalPin: 10, alt: 'JTDI', role: 'gpio' },
      { label: 'PB3', physicalPin: 11, alt: 'SWO', role: 'gpio' },
      { label: 'PB4', physicalPin: 12, alt: 'JNTRST', role: 'gpio' },
      { label: 'PB5', physicalPin: 13, alt: 'TIM3_2', role: 'gpio' },
      { label: 'PB6', physicalPin: 14, alt: 'SCL1', role: 'pwm', pwm: true },
      { label: 'PB7', physicalPin: 15, alt: 'SDA1', role: 'pwm', pwm: true },
      { label: 'PB8', physicalPin: 16, alt: 'TIM4_3', role: 'pwm', pwm: true },
      { label: 'PB9', physicalPin: 17, alt: 'TIM4_4', role: 'pwm', pwm: true },
      { label: '5V', physicalPin: 18, alt: 'VBUS', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 19, alt: '0V', role: 'gnd', railV: 0 },
      { label: '3V3', physicalPin: 20, alt: '3.3V', role: 'power_rail', railV: 3.3 },
    ],
    0.05,
    0.95
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'VBAT', physicalPin: 21, alt: '3V_RTC', role: 'power_in', railV: 3.3 },
      { label: 'PC13', physicalPin: 22, alt: 'LED', role: 'led', dir: 'out' },
      { label: 'PC14', physicalPin: 23, alt: 'OSC32', role: 'gpio' },
      { label: 'PC15', physicalPin: 24, alt: 'OSC32', role: 'gpio' },
      { label: 'PA0', physicalPin: 25, alt: 'ADC0', role: 'adc', pwm: true, adc: 0, dir: 'in' },
      { label: 'PA1', physicalPin: 26, alt: 'ADC1', role: 'adc', pwm: true, adc: 1, dir: 'in' },
      { label: 'PA2', physicalPin: 27, alt: 'ADC2/TX2', role: 'adc', pwm: true, adc: 2, dir: 'in' },
      { label: 'PA3', physicalPin: 28, alt: 'ADC3/RX2', role: 'adc', pwm: true, adc: 3, dir: 'in' },
      { label: 'PA4', physicalPin: 29, alt: 'ADC4/SS1', role: 'adc', adc: 4 },
      { label: 'PA5', physicalPin: 30, alt: 'ADC5/SCK', role: 'adc', adc: 5 },
      { label: 'PA6', physicalPin: 31, alt: 'ADC6', role: 'adc', pwm: true, adc: 6 },
      { label: 'PA7', physicalPin: 32, alt: 'ADC7', role: 'adc', pwm: true, adc: 7 },
      { label: 'PB0', physicalPin: 33, alt: 'ADC8/TIM3', role: 'pwm', pwm: true, adc: 8, dir: 'out' },
      { label: 'PB1', physicalPin: 34, alt: 'ADC9/TIM3', role: 'pwm', pwm: true, adc: 9, dir: 'out' },
      { label: 'PB10', physicalPin: 35, alt: 'SCL2/TX3', role: 'gpio', dir: 'out' },
      { label: 'PB11', physicalPin: 36, alt: 'SDA2/RX3', role: 'gpio', dir: 'out' },
      { label: 'NRST', physicalPin: 37, alt: 'RESET', role: 'reset' },
      { label: '3V3_B', physicalPin: 38, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'GND2', physicalPin: 39, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GND3', physicalPin: 40, alt: '0V', role: 'gnd', railV: 0 },
    ],
    0.05,
    0.95
  ),
];

// 11. Raspberry Pi Pico RP2040 (Official 40-Pin DIP Castellated + Onboard GP25 LED)
const RPI_PICO_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: '5V', physicalPin: 40, alt: 'VBUS', role: 'power_rail', railV: 5 },
      { label: 'VSYS', physicalPin: 39, alt: '1.8-5.5V', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 38, alt: '0V', role: 'gnd', railV: 0 },
      { label: '3V3_EN', physicalPin: 37, alt: 'EN', role: 'reset' },
      { label: '3V3', physicalPin: 36, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'ADC_VREF', physicalPin: 35, alt: 'VREF', role: 'power_in', railV: 3.3 },
      { label: 'GP28', physicalPin: 34, alt: 'ADC2', role: 'adc', pwm: true, adc: 2 },
      { label: 'AGND', physicalPin: 33, alt: 'ADC_GND', role: 'gnd', railV: 0 },
      { label: 'GP27', physicalPin: 32, alt: 'ADC1', role: 'adc', pwm: true, adc: 1 },
      { label: 'GP26', physicalPin: 31, alt: 'ADC0', role: 'adc', pwm: true, adc: 0, dir: 'in' },
      { label: 'RUN', physicalPin: 30, alt: 'RESET', role: 'reset' },
      { label: 'GP22', physicalPin: 29, alt: 'PIO', role: 'gpio', pwm: true },
      { label: 'GND2', physicalPin: 28, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GP21', physicalPin: 27, alt: 'PIO', role: 'gpio', pwm: true },
      { label: 'GP20', physicalPin: 26, alt: 'PIO', role: 'gpio', pwm: true },
      { label: 'GP19', physicalPin: 25, alt: 'SPI0_TX', role: 'gpio', pwm: true },
      { label: 'GP18', physicalPin: 24, alt: 'SPI0_SCK', role: 'gpio', pwm: true },
      { label: 'GND3', physicalPin: 23, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GP17', physicalPin: 22, alt: 'SPI0_CS', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GP16', physicalPin: 21, alt: 'SPI0_RX', role: 'pwm', pwm: true, dir: 'out' },
    ],
    0.05,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'GP0', physicalPin: 1, alt: 'TX0', role: 'gpio', pwm: true },
      { label: 'GP1', physicalPin: 2, alt: 'RX0', role: 'gpio', pwm: true },
      { label: 'GND4', physicalPin: 3, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GP2', physicalPin: 4, alt: 'I2C1_SDA', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GP3', physicalPin: 5, alt: 'I2C1_SCL', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GP4', physicalPin: 6, alt: 'I2C0_SDA', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GP5', physicalPin: 7, alt: 'I2C0_SCL', role: 'gpio', pwm: true },
      { label: 'GND5', physicalPin: 8, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GP6', physicalPin: 9, alt: 'PWM3A', role: 'gpio', pwm: true },
      { label: 'GP7', physicalPin: 10, alt: 'PWM3B', role: 'gpio', pwm: true },
      { label: 'GP8', physicalPin: 11, alt: 'TX1', role: 'gpio', pwm: true },
      { label: 'GP9', physicalPin: 12, alt: 'RX1', role: 'gpio', pwm: true },
      { label: 'GND6', physicalPin: 13, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GP10', physicalPin: 14, alt: 'SPI1_SCK', role: 'gpio', pwm: true },
      { label: 'GP11', physicalPin: 15, alt: 'SPI1_TX', role: 'gpio', pwm: true },
      { label: 'GP12', physicalPin: 16, alt: 'SPI1_RX', role: 'gpio', pwm: true },
      { label: 'GP13', physicalPin: 17, alt: 'SPI1_CS', role: 'gpio', pwm: true },
      { label: 'GND7', physicalPin: 18, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GP14', physicalPin: 19, alt: 'PWM7A', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GP15', physicalPin: 20, alt: 'PWM7B', role: 'pwm', pwm: true, dir: 'out' },
    ],
    0.05,
    0.94
  ),
  {
    label: 'GP25',
    physicalPin: 0,
    altFunction: 'ONBOARD_LED',
    side: 'right',
    offset: 0.5,
    role: 'led',
    pwm: true,
    legacyDir: 'out',
  },
];

// 12. ESP32-C3 SuperMini (RISC-V RV32IMC)
const ESP32_C3_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'GPIO5', physicalPin: 1, alt: 'ADC2/MISO', role: 'gpio', pwm: true, dir: 'out' },
      { label: 'GPIO6', physicalPin: 2, alt: 'MOSI', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO7', physicalPin: 3, alt: 'SS', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO8', physicalPin: 4, alt: 'LED/SDA', role: 'led', pwm: true, dir: 'out' },
      { label: 'GPIO9', physicalPin: 5, alt: 'BOOT/SCL', role: 'gpio', pwm: true },
      { label: 'GPIO10', physicalPin: 6, alt: 'PWM', role: 'gpio', pwm: true },
      { label: 'GPIO20', physicalPin: 7, alt: 'RX0', role: 'gpio' },
      { label: 'GPIO21', physicalPin: 8, alt: 'TX0', role: 'gpio' },
    ],
    0.08,
    0.92
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: '5V', physicalPin: 9, alt: 'VBUS', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 10, alt: '0V', role: 'gnd', railV: 0 },
      { label: '3V3', physicalPin: 11, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'GPIO4', physicalPin: 12, alt: 'ADC4/SCK', role: 'pwm', pwm: true, adc: 4, dir: 'out' },
      { label: 'GPIO3', physicalPin: 13, alt: 'ADC3', role: 'adc', pwm: true, adc: 3, dir: 'in' },
      { label: 'GPIO2', physicalPin: 14, alt: 'ADC2', role: 'adc', pwm: true, adc: 2, dir: 'in' },
      { label: 'GPIO1', physicalPin: 15, alt: 'ADC1', role: 'adc', pwm: true, adc: 1, dir: 'in' },
      { label: 'GPIO0', physicalPin: 16, alt: 'ADC0', role: 'adc', pwm: true, adc: 0, dir: 'in' },
    ],
    0.08,
    0.92
  ),
  { label: 'EN', physicalPin: 17, altFunction: 'RESET', side: 'left', offset: 0.5, role: 'reset' },
];

// 13. ESP32-C6 DevKitC-1 (Wi-Fi 6 / Zigbee / Thread RISC-V)
const ESP32_C6_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: '3V3', physicalPin: 1, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'RST', physicalPin: 2, alt: 'EN', role: 'reset' },
      { label: 'GPIO0', physicalPin: 3, alt: 'ADC0', role: 'adc', pwm: true, adc: 0, dir: 'in' },
      { label: 'GPIO1', physicalPin: 4, alt: 'ADC1', role: 'adc', pwm: true, adc: 1, dir: 'in' },
      { label: 'GPIO2', physicalPin: 5, alt: 'ADC2', role: 'adc', pwm: true, adc: 2, dir: 'in' },
      { label: 'GPIO3', physicalPin: 6, alt: 'ADC3', role: 'adc', pwm: true, adc: 3, dir: 'in' },
      { label: 'GPIO4', physicalPin: 7, alt: 'PWM0', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO5', physicalPin: 8, alt: 'PWM1', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO6', physicalPin: 9, alt: 'SDA', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO7', physicalPin: 10, alt: 'SCL', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO8', physicalPin: 11, alt: 'RGB_LED', role: 'led', pwm: true, dir: 'out' },
      { label: 'GPIO10', physicalPin: 12, alt: 'IO10', role: 'gpio', pwm: true },
      { label: 'GPIO11', physicalPin: 13, alt: 'IO11', role: 'gpio', pwm: true },
    ],
    0.06,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: '5V', physicalPin: 14, alt: 'VIN', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 15, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GPIO15', physicalPin: 16, alt: 'BOOT', role: 'gpio', pwm: true },
      { label: 'GPIO16', physicalPin: 17, alt: 'TX0', role: 'gpio' },
      { label: 'GPIO17', physicalPin: 18, alt: 'RX0', role: 'gpio' },
      { label: 'GPIO18', physicalPin: 19, alt: 'SDIO_D0', role: 'gpio', pwm: true },
      { label: 'GPIO19', physicalPin: 20, alt: 'SDIO_D1', role: 'gpio', pwm: true },
      { label: 'GPIO20', physicalPin: 21, alt: 'SDIO_D2', role: 'gpio', pwm: true },
      { label: 'GPIO21', physicalPin: 22, alt: 'SDIO_D3', role: 'gpio', pwm: true },
      { label: 'GPIO22', physicalPin: 23, alt: 'SPI_MISO', role: 'gpio', pwm: true },
      { label: 'GPIO23', physicalPin: 24, alt: 'SPI_MOSI', role: 'gpio', pwm: true },
      { label: 'GND2', physicalPin: 25, alt: '0V', role: 'gnd', railV: 0 },
    ],
    0.06,
    0.94
  ),
];

// 14. ESP32-S2 Mini (Xtensa LX7 USB-OTG)
const ESP32_S2_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: '3V3', physicalPin: 1, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'RST', physicalPin: 2, alt: 'EN', role: 'reset' },
      { label: 'GPIO1', physicalPin: 3, alt: 'ADC1_0', role: 'adc', pwm: true, adc: 0, dir: 'in' },
      { label: 'GPIO2', physicalPin: 4, alt: 'ADC1_1', role: 'adc', pwm: true, adc: 1, dir: 'in' },
      { label: 'GPIO3', physicalPin: 5, alt: 'ADC1_2', role: 'adc', pwm: true, adc: 2, dir: 'in' },
      { label: 'GPIO4', physicalPin: 6, alt: 'ADC1_3', role: 'adc', pwm: true, adc: 3, dir: 'in' },
      { label: 'GPIO5', physicalPin: 7, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO6', physicalPin: 8, alt: 'IO6', role: 'gpio', pwm: true },
      { label: 'GPIO7', physicalPin: 9, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO8', physicalPin: 10, alt: 'IO8', role: 'gpio', pwm: true },
      { label: 'GPIO9', physicalPin: 11, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO10', physicalPin: 12, alt: 'IO10', role: 'gpio', pwm: true },
      { label: 'GPIO11', physicalPin: 13, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO12', physicalPin: 14, alt: 'IO12', role: 'gpio', pwm: true },
      { label: 'GPIO13', physicalPin: 15, alt: 'IO13', role: 'gpio', pwm: true },
      { label: 'GPIO14', physicalPin: 16, alt: 'IO14', role: 'gpio', pwm: true },
    ],
    0.06,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: '5V', physicalPin: 17, alt: 'VBUS', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 18, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GPIO15', physicalPin: 19, alt: 'LED', role: 'led', pwm: true, dir: 'out' },
      { label: 'GPIO16', physicalPin: 20, alt: 'IO16', role: 'gpio', pwm: true },
      { label: 'GPIO17', physicalPin: 21, alt: 'DAC1', role: 'pwm', pwm: true },
      { label: 'GPIO18', physicalPin: 22, alt: 'DAC2', role: 'pwm', pwm: true },
      { label: 'GPIO33', physicalPin: 23, alt: 'SDA', role: 'gpio', pwm: true },
      { label: 'GPIO34', physicalPin: 24, alt: 'SCL', role: 'gpio', pwm: true },
      { label: 'GPIO35', physicalPin: 25, alt: 'MOSI', role: 'gpio', pwm: true },
      { label: 'GPIO36', physicalPin: 26, alt: 'SCK', role: 'gpio', pwm: true },
      { label: 'GPIO37', physicalPin: 27, alt: 'MISO', role: 'gpio', pwm: true },
      { label: 'GPIO38', physicalPin: 28, alt: 'IO38', role: 'gpio', pwm: true },
      { label: 'GPIO39', physicalPin: 29, alt: 'TCK', role: 'gpio' },
      { label: 'GPIO40', physicalPin: 30, alt: 'TDO', role: 'gpio' },
    ],
    0.06,
    0.94
  ),
];

// 15. ESP32-CAM AI-Thinker (16-Pin Header + OV2640 Camera + Flash LED)
const ESP32_CAM_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: '5V', physicalPin: 1, alt: 'VCC_IN', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 2, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'GPIO12', physicalPin: 3, alt: 'HS2_D2', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GPIO13', physicalPin: 4, alt: 'HS2_D3', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GPIO15', physicalPin: 5, alt: 'HS2_CMD', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GPIO14', physicalPin: 6, alt: 'HS2_CLK', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GPIO2', physicalPin: 7, alt: 'HS2_D0', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO4', physicalPin: 8, alt: 'FLASH_LED', role: 'led', pwm: true, dir: 'out' },
    ],
    0.10,
    0.92
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: '3V3', physicalPin: 9, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'GPIO16', physicalPin: 10, alt: 'U2RXD', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'GPIO0', physicalPin: 11, alt: 'BOOT', role: 'gpio' },
      { label: 'GND2', physicalPin: 12, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'RST', physicalPin: 13, alt: 'RESET', role: 'reset' },
      { label: 'GPIO3', physicalPin: 14, alt: 'U0RXD', role: 'gpio' },
      { label: 'GPIO1', physicalPin: 15, alt: 'U0TXD', role: 'gpio', dir: 'out' },
      { label: 'GND3', physicalPin: 16, alt: '0V', role: 'gnd', railV: 0 },
    ],
    0.10,
    0.92
  ),
];

// 16. Wemos D1 Mini (ESP8266EX 16-Pin Shield)
const ESP8266_D1_MINI_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'RST', physicalPin: 1, alt: 'RESET', role: 'reset' },
      { label: 'A0', physicalPin: 2, alt: 'ADC0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'D0', physicalPin: 3, alt: 'IO16', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D5', physicalPin: 4, alt: 'IO14/SCK', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D6', physicalPin: 5, alt: 'IO12/MISO', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D7', physicalPin: 6, alt: 'IO13/MOSI', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D8', physicalPin: 7, alt: 'IO15/SS', role: 'pwm', pwm: true, dir: 'out' },
      { label: '3V3', physicalPin: 8, alt: '3.3V', role: 'power_rail', railV: 3.3 },
    ],
    0.08,
    0.92
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'TX', physicalPin: 9, alt: 'IO1', role: 'gpio' },
      { label: 'RX', physicalPin: 10, alt: 'IO3', role: 'gpio' },
      { label: 'D1', physicalPin: 11, alt: 'IO5/SCL', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D2', physicalPin: 12, alt: 'IO4/SDA', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D3', physicalPin: 13, alt: 'IO0', role: 'gpio', pwm: true },
      { label: 'D4', physicalPin: 14, alt: 'IO2/LED', role: 'led', pwm: true, dir: 'out' },
      { label: 'GND', physicalPin: 15, alt: '0V', role: 'gnd', railV: 0 },
      { label: '5V', physicalPin: 16, alt: 'VBUS', role: 'power_in', railV: 5 },
    ],
    0.08,
    0.92
  ),
];

// 17. Arduino Leonardo (ATmega32U4 Native USB)
const ARDUINO_LEONARDO_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'D13', physicalPin: 13, alt: 'LED', role: 'led', pwm: true, dir: 'out' },
      { label: 'D12', physicalPin: 12, alt: 'A11', role: 'gpio' },
      { label: 'D11', physicalPin: 11, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D10', physicalPin: 10, alt: 'PWM/A10', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D9', physicalPin: 9, alt: 'PWM/A9', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D8', physicalPin: 8, alt: 'A8', role: 'gpio' },
      { label: 'D7', physicalPin: 7, alt: 'INT6', role: 'gpio' },
      { label: 'D6', physicalPin: 6, alt: 'PWM/A7', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D5', physicalPin: 5, alt: 'PWM', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D4', physicalPin: 4, alt: 'A6', role: 'gpio', dir: 'in' },
      { label: 'D3', physicalPin: 3, alt: 'SCL/PWM', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D2', physicalPin: 2, alt: 'SDA', role: 'gpio', dir: 'in' },
      { label: 'D1', physicalPin: 1, alt: 'TX1', role: 'gpio' },
      { label: 'D0', physicalPin: 0, alt: 'RX1', role: 'gpio' },
    ],
    0.16,
    0.95
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'RESET', physicalPin: 20, alt: 'RST', role: 'reset' },
      { label: '3V3', physicalPin: 21, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: '5V', physicalPin: 22, alt: '+5V', role: 'power_rail', railV: 5 },
      { label: 'GND', physicalPin: 23, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'VIN', physicalPin: 24, alt: '7-12V', role: 'power_in', railV: 9 },
      { label: 'A0', physicalPin: 14, alt: 'PF7', role: 'adc', adc: 0 },
      { label: 'A1', physicalPin: 15, alt: 'PF6', role: 'adc', adc: 1 },
      { label: 'A2', physicalPin: 16, alt: 'PF5', role: 'adc', adc: 2 },
      { label: 'A3', physicalPin: 17, alt: 'PF4', role: 'adc', adc: 3 },
      { label: 'A4', physicalPin: 18, alt: 'PF1', role: 'adc', adc: 4 },
      { label: 'A5', physicalPin: 19, alt: 'PF0', role: 'adc', adc: 5 },
    ],
    0.20,
    0.95
  ),
];

// 18. Arduino Micro (ATmega32U4 Compact DIP)
const ARDUINO_MICRO_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'D13', physicalPin: 1, alt: 'LED', role: 'led', pwm: true, dir: 'out' },
      { label: '3V3', physicalPin: 2, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'A0', physicalPin: 3, alt: 'ADC0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'A1', physicalPin: 4, alt: 'ADC1', role: 'adc', adc: 1, dir: 'in' },
      { label: 'A2', physicalPin: 5, alt: 'ADC2', role: 'adc', adc: 2 },
      { label: 'A3', physicalPin: 6, alt: 'ADC3', role: 'adc', adc: 3 },
      { label: 'A4', physicalPin: 7, alt: 'ADC4', role: 'adc', adc: 4 },
      { label: 'A5', physicalPin: 8, alt: 'ADC5', role: 'adc', adc: 5 },
      { label: 'D12', physicalPin: 9, alt: 'D12', role: 'gpio' },
      { label: 'D11', physicalPin: 10, alt: 'PWM', role: 'pwm', pwm: true },
      { label: '5V', physicalPin: 11, alt: '+5V', role: 'power_rail', railV: 5 },
      { label: 'RST', physicalPin: 12, alt: 'RESET', role: 'reset' },
      { label: 'GND2', physicalPin: 13, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'VIN', physicalPin: 14, alt: '7-12V', role: 'power_in', railV: 9 },
    ],
    0.06,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'TX1', physicalPin: 15, alt: 'D1', role: 'gpio' },
      { label: 'RX0', physicalPin: 16, alt: 'D0', role: 'gpio' },
      { label: 'GND', physicalPin: 17, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'D2', physicalPin: 18, alt: 'SDA', role: 'gpio', dir: 'in' },
      { label: 'D3', physicalPin: 19, alt: 'SCL/PWM', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D4', physicalPin: 20, alt: 'D4', role: 'gpio' },
      { label: 'D5', physicalPin: 21, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D6', physicalPin: 22, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D7', physicalPin: 23, alt: 'D7', role: 'gpio' },
      { label: 'D8', physicalPin: 24, alt: 'D8', role: 'gpio' },
      { label: 'D9', physicalPin: 25, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D10', physicalPin: 26, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
    ],
    0.06,
    0.94
  ),
];

// 19. Arduino Due (AT91SAM3X8E 32-Bit ARM Cortex-M3 + Dual DAC)
const ARDUINO_DUE_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'D13', physicalPin: 13, alt: 'LED', role: 'led', pwm: true, dir: 'out' },
      { label: 'D12', physicalPin: 12, alt: 'IO12', role: 'gpio', pwm: true },
      { label: 'D11', physicalPin: 11, alt: 'PWM', role: 'pwm', pwm: true },
      { label: 'D10', physicalPin: 10, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D9', physicalPin: 9, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D8', physicalPin: 8, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D7', physicalPin: 7, alt: 'PWM', role: 'gpio', pwm: true },
      { label: 'D6', physicalPin: 6, alt: 'PWM', role: 'gpio', pwm: true },
      { label: 'D5', physicalPin: 5, alt: 'PWM', role: 'gpio', pwm: true },
      { label: 'D4', physicalPin: 4, alt: 'PWM', role: 'gpio', pwm: true },
      { label: 'D3', physicalPin: 3, alt: 'PWM', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D2', physicalPin: 2, alt: 'PWM', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D1', physicalPin: 1, alt: 'TX0', role: 'gpio' },
      { label: 'D0', physicalPin: 0, alt: 'RX0', role: 'gpio' },
    ],
    0.15,
    0.85
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'RESET', physicalPin: 20, alt: 'RST', role: 'reset' },
      { label: '3V3', physicalPin: 21, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: '5V', physicalPin: 22, alt: '+5V', role: 'power_rail', railV: 5 },
      { label: 'GND', physicalPin: 23, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'VIN', physicalPin: 24, alt: '7-12V', role: 'power_in', railV: 9 },
      { label: 'A0', physicalPin: 54, alt: 'ADC0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'A1', physicalPin: 55, alt: 'ADC1', role: 'adc', adc: 1, dir: 'in' },
      { label: 'A2', physicalPin: 56, alt: 'ADC2', role: 'adc', adc: 2 },
      { label: 'A3', physicalPin: 57, alt: 'ADC3', role: 'adc', adc: 3 },
      { label: 'A4', physicalPin: 58, alt: 'ADC4', role: 'adc', adc: 4 },
      { label: 'A5', physicalPin: 59, alt: 'ADC5', role: 'adc', adc: 5 },
      { label: 'A6', physicalPin: 60, alt: 'ADC6', role: 'adc', adc: 6 },
      { label: 'A7', physicalPin: 61, alt: 'ADC7', role: 'adc', adc: 7 },
      { label: 'DAC0', physicalPin: 66, alt: 'DAC0', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'DAC1', physicalPin: 67, alt: 'DAC1', role: 'pwm', pwm: true },
    ],
    0.16,
    0.86
  ),
  ...layoutEdgePins(
    'right',
    [
      { label: 'D22', physicalPin: 22, alt: 'PB26', role: 'gpio' },
      { label: 'D24', physicalPin: 24, alt: 'PA15', role: 'gpio' },
      { label: 'D26', physicalPin: 26, alt: 'PD1', role: 'gpio' },
      { label: 'D28', physicalPin: 28, alt: 'PD3', role: 'gpio' },
    ],
    0.18,
    0.82
  ),
];

// 20. Arduino Nano ESP32 (ESP32-S3 Nano Pinout)
const ARDUINO_NANO_ESP32_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'D12', physicalPin: 1, alt: 'CIPO', role: 'gpio', pwm: true },
      { label: 'D11', physicalPin: 2, alt: 'COPI', role: 'gpio', pwm: true },
      { label: 'D10', physicalPin: 3, alt: 'CS/PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D9', physicalPin: 4, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D8', physicalPin: 5, alt: 'GPIO17', role: 'gpio', pwm: true },
      { label: 'D7', physicalPin: 6, alt: 'GPIO10', role: 'gpio', pwm: true },
      { label: 'D6', physicalPin: 7, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D5', physicalPin: 8, alt: 'PWM', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'D4', physicalPin: 9, alt: 'GPIO7', role: 'gpio', pwm: true },
      { label: 'D3', physicalPin: 10, alt: 'GPIO6', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'D2', physicalPin: 11, alt: 'GPIO5', role: 'gpio', pwm: true, dir: 'in' },
      { label: 'GND', physicalPin: 12, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'RST', physicalPin: 13, alt: 'RESET', role: 'reset' },
    ],
    0.07,
    0.93
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'D13', physicalPin: 14, alt: 'LED/SCK', role: 'led', pwm: true, dir: 'out' },
      { label: '3V3', physicalPin: 15, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'A0', physicalPin: 16, alt: 'ADC0', role: 'adc', pwm: true, adc: 0, dir: 'in' },
      { label: 'A1', physicalPin: 17, alt: 'ADC1', role: 'adc', pwm: true, adc: 1, dir: 'in' },
      { label: 'A2', physicalPin: 18, alt: 'ADC2', role: 'adc', pwm: true, adc: 2 },
      { label: 'A3', physicalPin: 19, alt: 'ADC3', role: 'adc', pwm: true, adc: 3 },
      { label: 'A4', physicalPin: 20, alt: 'SDA', role: 'adc', pwm: true, adc: 4 },
      { label: 'A5', physicalPin: 21, alt: 'SCL', role: 'adc', pwm: true, adc: 5 },
      { label: 'A6', physicalPin: 22, alt: 'ADC6', role: 'adc', pwm: true, adc: 6 },
      { label: 'A7', physicalPin: 23, alt: 'ADC7', role: 'adc', pwm: true, adc: 7 },
      { label: '5V', physicalPin: 24, alt: 'VBUS', role: 'power_rail', railV: 5 },
      { label: 'GND2', physicalPin: 25, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'VIN', physicalPin: 26, alt: '6-21V', role: 'power_in', railV: 9 },
    ],
    0.07,
    0.93
  ),
];

// 21. STM32F411CEU6 Black Pill (40-Pin DIP Cortex-M4F 100MHz)
const STM32_BLACKPILL_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'PB12', physicalPin: 1, alt: 'NSS2', role: 'gpio' },
      { label: 'PB13', physicalPin: 2, alt: 'SCK2', role: 'gpio' },
      { label: 'PB14', physicalPin: 3, alt: 'MISO2', role: 'gpio' },
      { label: 'PB15', physicalPin: 4, alt: 'MOSI2', role: 'gpio' },
      { label: 'PA8', physicalPin: 5, alt: 'TIM1_1', role: 'pwm', pwm: true },
      { label: 'PA9', physicalPin: 6, alt: 'TX1', role: 'pwm', pwm: true },
      { label: 'PA10', physicalPin: 7, alt: 'RX1', role: 'pwm', pwm: true },
      { label: 'PA15', physicalPin: 8, alt: 'JTDI', role: 'gpio' },
      { label: 'PB3', physicalPin: 9, alt: 'SWO', role: 'pwm', pwm: true },
      { label: 'PB4', physicalPin: 10, alt: 'TIM3_1', role: 'pwm', pwm: true },
      { label: 'PB5', physicalPin: 11, alt: 'TIM3_2', role: 'pwm', pwm: true },
      { label: 'PB6', physicalPin: 12, alt: 'SCL1', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PB7', physicalPin: 13, alt: 'SDA1', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PB8', physicalPin: 14, alt: 'TIM4_3', role: 'pwm', pwm: true },
      { label: 'PB9', physicalPin: 15, alt: 'TIM4_4', role: 'pwm', pwm: true },
      { label: '5V', physicalPin: 16, alt: 'VBUS', role: 'power_in', railV: 5 },
      { label: 'GND', physicalPin: 17, alt: '0V', role: 'gnd', railV: 0 },
      { label: '3V3', physicalPin: 18, alt: '3.3V', role: 'power_rail', railV: 3.3 },
    ],
    0.05,
    0.95
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'VBAT', physicalPin: 19, alt: '3V_RTC', role: 'power_in', railV: 3.3 },
      { label: 'PC13', physicalPin: 20, alt: 'LED', role: 'led', dir: 'out' },
      { label: 'PA0', physicalPin: 21, alt: 'ADC0', role: 'adc', pwm: true, adc: 0, dir: 'in' },
      { label: 'PA1', physicalPin: 22, alt: 'ADC1', role: 'adc', pwm: true, adc: 1, dir: 'in' },
      { label: 'PA2', physicalPin: 23, alt: 'ADC2/TX2', role: 'adc', pwm: true, adc: 2, dir: 'in' },
      { label: 'PA3', physicalPin: 24, alt: 'ADC3/RX2', role: 'adc', pwm: true, adc: 3, dir: 'in' },
      { label: 'PA4', physicalPin: 25, alt: 'ADC4', role: 'adc', adc: 4 },
      { label: 'PA5', physicalPin: 26, alt: 'ADC5/SCK', role: 'adc', adc: 5 },
      { label: 'PA6', physicalPin: 27, alt: 'ADC6', role: 'adc', pwm: true, adc: 6 },
      { label: 'PA7', physicalPin: 28, alt: 'ADC7', role: 'adc', pwm: true, adc: 7 },
      { label: 'PB0', physicalPin: 29, alt: 'ADC8/TIM3', role: 'pwm', pwm: true, adc: 8, dir: 'out' },
      { label: 'PB1', physicalPin: 30, alt: 'ADC9/TIM3', role: 'pwm', pwm: true, adc: 9, dir: 'out' },
      { label: 'PB10', physicalPin: 31, alt: 'TIM2_3', role: 'gpio' },
      { label: 'NRST', physicalPin: 32, alt: 'RESET', role: 'reset' },
      { label: '3V3_B', physicalPin: 33, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'GND2', physicalPin: 34, alt: '0V', role: 'gnd', railV: 0 },
    ],
    0.05,
    0.95
  ),
];

// 22. STM32G431KB Nucleo-32 (30-Pin Motor Control Cortex-M4 170MHz)
const STM32_NUCLEO_G431_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'PA9', physicalPin: 1, alt: 'TX1/D1', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PA10', physicalPin: 2, alt: 'RX1/D0', role: 'gpio' },
      { label: 'NRST', physicalPin: 3, alt: 'RESET', role: 'reset' },
      { label: 'GND', physicalPin: 4, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'PA12', physicalPin: 5, alt: 'CAN_TX', role: 'gpio' },
      { label: 'PB0', physicalPin: 6, alt: 'TIM3_3/D3', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PB7', physicalPin: 7, alt: 'SDA/D4', role: 'pwm', pwm: true },
      { label: 'PB6', physicalPin: 8, alt: 'SCL/D5', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PB5', physicalPin: 9, alt: 'TIM3_2', role: 'gpio', pwm: true },
      { label: 'PB4', physicalPin: 10, alt: 'TIM3_1', role: 'gpio', pwm: true },
      { label: 'PB3', physicalPin: 11, alt: 'SWO', role: 'gpio' },
      { label: 'PA8', physicalPin: 12, alt: 'TIM1_1/D9', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PA11', physicalPin: 13, alt: 'CAN_RX', role: 'gpio' },
    ],
    0.10,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'VIN', physicalPin: 14, alt: '7-12V', role: 'power_in', railV: 9 },
      { label: 'GND2', physicalPin: 15, alt: '0V', role: 'gnd', railV: 0 },
      { label: '5V', physicalPin: 16, alt: '+5V', role: 'power_rail', railV: 5 },
      { label: '3V3', physicalPin: 17, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'PA0', physicalPin: 18, alt: 'ADC0/A0', role: 'adc', adc: 0, dir: 'in' },
      { label: 'PA1', physicalPin: 19, alt: 'ADC1/A1', role: 'adc', adc: 1, dir: 'in' },
      { label: 'PA2', physicalPin: 20, alt: 'ADC2/A7', role: 'adc', adc: 2, dir: 'in' },
      { label: 'PA3', physicalPin: 21, alt: 'ADC3/A2', role: 'adc', adc: 3, dir: 'in' },
      { label: 'PA4', physicalPin: 22, alt: 'DAC1/A3', role: 'adc', adc: 4 },
      { label: 'PA5', physicalPin: 23, alt: 'ADC2/A4', role: 'adc', adc: 5 },
      { label: 'PA6', physicalPin: 24, alt: 'ADC3/A5', role: 'adc', adc: 6 },
      { label: 'PA7', physicalPin: 25, alt: 'TIM3_2', role: 'pwm', pwm: true },
      { label: 'PB8', physicalPin: 26, alt: 'LD2_LED', role: 'led', pwm: true, dir: 'out' },
    ],
    0.10,
    0.94
  ),
];

// 23. STM32F407G-DISC1 Discovery (Dual-Header Cortex-M4F 168MHz + 4 LEDs)
const STM32_DISCOVERY_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: '5V', physicalPin: 1, alt: '+5V', role: 'power_rail', railV: 5 },
      { label: '3V3', physicalPin: 2, alt: 'VDD', role: 'power_rail', railV: 3.3 },
      { label: 'GND', physicalPin: 3, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'NRST', physicalPin: 4, alt: 'RESET', role: 'reset' },
      { label: 'PA0', physicalPin: 5, alt: 'B1_USER', role: 'adc', adc: 0, dir: 'in' },
      { label: 'PA1', physicalPin: 6, alt: 'ADC1', role: 'adc', adc: 1, dir: 'in' },
      { label: 'PA2', physicalPin: 7, alt: 'ADC2', role: 'adc', adc: 2, dir: 'in' },
      { label: 'PA3', physicalPin: 8, alt: 'ADC3', role: 'adc', adc: 3, dir: 'in' },
      { label: 'PA4', physicalPin: 9, alt: 'DAC1', role: 'adc', adc: 4 },
      { label: 'PA5', physicalPin: 10, alt: 'SCK1', role: 'adc', adc: 5 },
      { label: 'PA6', physicalPin: 11, alt: 'MISO1', role: 'adc', adc: 6 },
      { label: 'PA7', physicalPin: 12, alt: 'MOSI1', role: 'adc', adc: 7 },
      { label: 'PE0', physicalPin: 13, alt: 'INT1', role: 'gpio' },
      { label: 'PE1', physicalPin: 14, alt: 'INT2', role: 'gpio' },
    ],
    0.18,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'GND2', physicalPin: 15, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'PB0', physicalPin: 16, alt: 'ADC8', role: 'gpio', pwm: true },
      { label: 'PB1', physicalPin: 17, alt: 'ADC9', role: 'gpio', pwm: true },
      { label: 'PB6', physicalPin: 18, alt: 'SCL1', role: 'gpio', pwm: true },
      { label: 'PB7', physicalPin: 19, alt: 'SDA1', role: 'gpio', pwm: true },
      { label: 'PB10', physicalPin: 20, alt: 'TX3', role: 'gpio' },
      { label: 'PB11', physicalPin: 21, alt: 'RX3', role: 'gpio' },
      { label: 'PE2', physicalPin: 22, alt: 'TRACE', role: 'gpio' },
      { label: 'PE3', physicalPin: 23, alt: 'CS_MEMS', role: 'gpio' },
      { label: 'PD12', physicalPin: 24, alt: 'LD4_GRN', role: 'led', pwm: true, dir: 'out' },
      { label: 'PD13', physicalPin: 25, alt: 'LD3_ORG', role: 'led', pwm: true, dir: 'out' },
      { label: 'PD14', physicalPin: 26, alt: 'LD5_RED', role: 'led', pwm: true, dir: 'out' },
      { label: 'PD15', physicalPin: 27, alt: 'LD6_BLU', role: 'led', pwm: true, dir: 'out' },
    ],
    0.18,
    0.94
  ),
];

// 24. STM32H743ZI Nucleo-144 (Cortex-M7 480MHz Flagship)
const STM32_NUCLEO_H7_PINS: McuPinSpec[] = [
  ...layoutEdgePins(
    'top',
    [
      { label: 'PC13', physicalPin: 1, alt: 'B1_USER', role: 'gpio', dir: 'in' },
      { label: 'PE9', physicalPin: 2, alt: 'TIM1_1', role: 'pwm', pwm: true, dir: 'out' },
      { label: 'PE11', physicalPin: 3, alt: 'TIM1_2', role: 'pwm', pwm: true },
      { label: 'PF13', physicalPin: 4, alt: 'D7', role: 'gpio' },
      { label: 'PG0', physicalPin: 5, alt: 'FSMC', role: 'gpio' },
      { label: 'PD12', physicalPin: 6, alt: 'TIM4_1', role: 'pwm', pwm: true },
      { label: 'PD13', physicalPin: 7, alt: 'TIM4_2', role: 'pwm', pwm: true },
      { label: 'PB8', physicalPin: 8, alt: 'SCL/D15', role: 'pwm', pwm: true },
      { label: 'PB9', physicalPin: 9, alt: 'SDA/D14', role: 'pwm', pwm: true },
      { label: 'PA5', physicalPin: 10, alt: 'D13', role: 'gpio' },
      { label: 'PA6', physicalPin: 11, alt: 'D12', role: 'adc', adc: 6 },
      { label: 'PA7', physicalPin: 12, alt: 'D11', role: 'adc', adc: 7 },
      { label: 'PA3', physicalPin: 13, alt: 'ADC3/A0', role: 'adc', adc: 3, dir: 'in' },
    ],
    0.18,
    0.94
  ),
  ...layoutEdgePins(
    'bottom',
    [
      { label: 'VIN', physicalPin: 14, alt: '7-12V', role: 'power_in', railV: 9 },
      { label: 'GND', physicalPin: 15, alt: '0V', role: 'gnd', railV: 0 },
      { label: '5V', physicalPin: 16, alt: '+5V', role: 'power_rail', railV: 5 },
      { label: '3V3', physicalPin: 17, alt: '3.3V', role: 'power_rail', railV: 3.3 },
      { label: 'NRST', physicalPin: 18, alt: 'RESET', role: 'reset' },
      { label: 'GND2', physicalPin: 19, alt: '0V', role: 'gnd', railV: 0 },
      { label: 'PA0', physicalPin: 20, alt: 'ADC1', role: 'adc', adc: 0, dir: 'in' },
      { label: 'PC0', physicalPin: 21, alt: 'ADC10/A1', role: 'adc', adc: 10, dir: 'in' },
      { label: 'PC1', physicalPin: 22, alt: 'ADC11', role: 'adc', adc: 11 },
      { label: 'PB1', physicalPin: 23, alt: 'ADC5', role: 'pwm', pwm: true },
      { label: 'PB0', physicalPin: 24, alt: 'LD1_GRN', role: 'led', pwm: true, dir: 'out' },
      { label: 'PB7', physicalPin: 25, alt: 'LD2_BLU', role: 'led', pwm: true, dir: 'out' },
      { label: 'PB14', physicalPin: 26, alt: 'LD3_RED', role: 'led', pwm: true, dir: 'out' },
    ],
    0.18,
    0.94
  ),
];

export const MCU_BOARD_SPECS: Record<McuBoardType, McuBoardSpec> = {
  esp32_devkit: finalizeBoardSpec({
    type: 'esp32_devkit',
    modelName: 'ESP32-WROOM-32 DevKit V1',
    packageLabel: '30-Pin Dual-Row · Wi-Fi/BLE',
    architecture: 'Xtensa LX6 Dual-Core',
    clockMhz: 240,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [300, 134],
    boardDimensions3D: { railW: 2.74, housingW: 2.56, housingH: 0.22, housingD: 1.24 },
    pins: ESP32_DEVKIT_PINS,
    inputPins: ['GPIO4', 'GPIO5', 'GPIO13', 'GPIO14'],
    outputPins: ['GPIO12', 'GPIO18', 'GPIO19', 'GPIO21', 'GPIO2'],
    ledPin: 'GPIO2',
    pcbHex: '#1E293B',
    accentHex: '#38BDF8',
    defaultProgram:
      'GPIO12 = GPIO4\nGPIO18 = GPIO5\nGPIO19 = GPIO13 AND NOT GPIO14\nGPIO21 = TON(GPIO4, 1.5)\nGPIO2 = GPIO4 OR GPIO5 OR GPIO13',
    defaultFirmware: MCU_SKETCH_PRESETS.esp32_devkit[0].code,
  }),
  esp32_s3: finalizeBoardSpec({
    type: 'esp32_s3',
    modelName: 'ESP32-S3-DevKitC-1 (WROOM-1)',
    packageLabel: '34-Pin Dual USB-C · AI/BLE5',
    architecture: 'Xtensa LX7 Dual-Core AI',
    clockMhz: 240,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [344, 140],
    boardDimensions3D: { railW: 3.12, housingW: 2.94, housingH: 0.22, housingD: 1.32 },
    pins: ESP32_S3_PINS,
    inputPins: ['GPIO1', 'GPIO2', 'GPIO4', 'GPIO5'],
    outputPins: ['GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO48'],
    ledPin: 'GPIO48',
    pcbHex: '#18181B',
    accentHex: '#38BDF8',
    defaultProgram:
      'GPIO10 = GPIO1\nGPIO11 = GPIO2\nGPIO12 = GPIO4 AND NOT GPIO5\nGPIO13 = TON(GPIO1, 1.5)\nGPIO48 = GPIO1 OR GPIO2 OR GPIO4',
    defaultFirmware: MCU_SKETCH_PRESETS.esp32_s3[0].code,
  }),
  esp8266_nodemcu: finalizeBoardSpec({
    type: 'esp8266_nodemcu',
    modelName: 'ESP8266 NodeMCU (ESP-12E)',
    packageLabel: '26-Pin DevKit v3 · 802.11n',
    architecture: 'Tensilica L106 32-Bit',
    clockMhz: 80,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [284, 138],
    boardDimensions3D: { railW: 2.70, housingW: 2.52, housingH: 0.22, housingD: 1.32 },
    pins: ESP8266_PINS,
    inputPins: ['D1', 'D2', 'D5', 'A0'],
    outputPins: ['D6', 'D7', 'D8', 'D0', 'D4'],
    ledPin: 'D4',
    pcbHex: '#111827',
    accentHex: '#60A5FA',
    defaultProgram:
      'D6 = D1\nD7 = D2\nD8 = D5 AND NOT A0\nD0 = TON(D1, 1.5)\nD4 = D1 OR D2 OR D5',
    defaultFirmware: MCU_SKETCH_PRESETS.esp8266_nodemcu[0].code,
  }),
  stm32_nucleo: finalizeBoardSpec({
    type: 'stm32_nucleo',
    modelName: 'STM32F446RE ARM Nucleo-64',
    packageLabel: 'Nucleo-64 ST-LINK + Morpho',
    architecture: 'ARM Cortex-M4F',
    clockMhz: 180,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [348, 174],
    boardDimensions3D: { railW: 3.26, housingW: 3.08, housingH: 0.24, housingD: 1.82 },
    pins: STM32_NUCLEO_PINS,
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PB0', 'PB1', 'PB2', 'PB3', 'PC13'],
    ledPin: 'PC13',
    pcbHex: '#0F3D5E',
    accentHex: '#22D3EE',
    defaultProgram:
      'PB0 = PA0\nPB1 = PA1\nPB2 = PA2 AND NOT PA3\nPB3 = TON(PA0, 1.5)\nPC13 = PA0 OR PA1 OR PA2',
    defaultFirmware: MCU_SKETCH_PRESETS.stm32_nucleo[0].code,
  }),
  stm32_bluepill: finalizeBoardSpec({
    type: 'stm32_bluepill',
    modelName: 'STM32F103C8T6 Blue Pill',
    packageLabel: '40-Pin DIP Breadboard PCB',
    architecture: 'ARM Cortex-M3',
    clockMhz: 72,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [368, 112],
    boardDimensions3D: { railW: 3.38, housingW: 3.20, housingH: 0.20, housingD: 0.98 },
    pins: STM32_BLUEPILL_PINS,
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PB0', 'PB1', 'PB10', 'PB11', 'PC13'],
    ledPin: 'PC13',
    pcbHex: '#0F4C81',
    accentHex: '#38BDF8',
    defaultProgram:
      'PB0 = PA0\nPB1 = PA1\nPB10 = PA2 AND NOT PA3\nPB11 = TON(PA0, 1.5)\nPC13 = PA0 OR PA1 OR PA2',
    defaultFirmware: MCU_SKETCH_PRESETS.stm32_bluepill[0].code,
  }),
  mcu_arduino: finalizeBoardSpec({
    type: 'mcu_arduino',
    modelName: 'Arduino Uno R3 (ATmega328P)',
    packageLabel: 'Uno R3 Shield · 25 Pins',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    defaultSize: [304, 152],
    boardDimensions3D: { railW: 2.94, housingW: 2.74, housingH: 0.24, housingD: 1.58 },
    pins: ARDUINO_UNO_PINS,
    inputPins: ['D2', 'D3', 'D4', 'D5'],
    outputPins: ['D8', 'D9', 'D10', 'D11', 'D13'],
    ledPin: 'D13',
    pcbHex: '#0F5E63',
    accentHex: '#2DD4BF',
    defaultProgram:
      'D8 = D2\nD9 = D3\nD10 = D4 AND NOT D5\nD11 = TON(D2, 1.5)\nD13 = D2 OR D3 OR D4',
    defaultFirmware: MCU_SKETCH_PRESETS.mcu_arduino[0].code,
  }),
  arduino_nano: finalizeBoardSpec({
    type: 'arduino_nano',
    modelName: 'Arduino Nano V3 (ATmega328P)',
    packageLabel: '30-Pin DIP Mini-USB',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    defaultSize: [272, 96],
    boardDimensions3D: { railW: 2.58, housingW: 2.42, housingH: 0.20, housingD: 0.88 },
    pins: ARDUINO_NANO_PINS,
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D6', 'D9', 'D10', 'D11', 'D13'],
    ledPin: 'D13',
    pcbHex: '#1D4ED8',
    accentHex: '#60A5FA',
    defaultProgram:
      'D6 = D2\nD9 = D3\nD10 = A0 AND NOT A1\nD11 = TON(D2, 1.5)\nD13 = D2 OR D3 OR A0',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_nano[0].code,
  }),
  arduino_mega: finalizeBoardSpec({
    type: 'arduino_mega',
    modelName: 'Arduino Mega 2560 R3 (ATmega2560)',
    packageLabel: 'Mega 2560 Extended Shield',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    defaultSize: [400, 166],
    boardDimensions3D: { railW: 3.88, housingW: 3.68, housingH: 0.24, housingD: 1.66 },
    pins: ARDUINO_MEGA_PINS,
    inputPins: ['D2', 'D3', 'D22', 'A0'],
    outputPins: ['D8', 'D9', 'D44', 'D46', 'D13'],
    ledPin: 'D13',
    pcbHex: '#007B83',
    accentHex: '#2DD4BF',
    defaultProgram:
      'D8 = D2\nD9 = D3\nD44 = D22 AND NOT A0\nD46 = TON(D2, 1.5)\nD13 = D2 OR D3 OR D22',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_mega[0].code,
  }),
  atmega8: finalizeBoardSpec({
    type: 'atmega8',
    modelName: 'ATmega8A-PU (28-Pin PDIP AVR)',
    packageLabel: '28-Pin PDIP (300 mil)',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    defaultSize: [288, 122],
    boardDimensions3D: { railW: 2.58, housingW: 2.40, housingH: 0.24, housingD: 0.94 },
    pins: ATMEGA8_PINS,
    inputPins: ['PD2', 'PD3', 'PD4', 'PC0'],
    outputPins: ['PB0', 'PB1', 'PB2', 'PB3', 'PB5'],
    ledPin: 'PB5',
    pcbHex: '#18181B',
    accentHex: '#F59E0B',
    defaultProgram:
      'PB0 = PD2\nPB1 = PD3\nPB2 = PD4 AND NOT PC0\nPB3 = TON(PD2, 1.5)\nPB5 = PD2 OR PD3 OR PD4',
    defaultFirmware: MCU_SKETCH_PRESETS.atmega8[0].code,
  }),
  atmega32: finalizeBoardSpec({
    type: 'atmega32',
    modelName: 'ATmega32A-PU (40-Pin PDIP AVR)',
    packageLabel: '40-Pin PDIP (600 mil)',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    defaultSize: [400, 134],
    boardDimensions3D: { railW: 3.38, housingW: 3.20, housingH: 0.24, housingD: 1.14 },
    pins: ATMEGA32_PINS,
    inputPins: ['PA0', 'PA1', 'PD2', 'PD3'],
    outputPins: ['PB0', 'PB1', 'PC0', 'PC1', 'PD7'],
    ledPin: 'PD7',
    pcbHex: '#18181B',
    accentHex: '#FBBF24',
    defaultProgram:
      'PB0 = PA0\nPB1 = PA1\nPC0 = PD2 AND NOT PD3\nPC1 = TON(PA0, 1.5)\nPD7 = PA0 OR PA1 OR PD2',
    defaultFirmware: MCU_SKETCH_PRESETS.atmega32[0].code,
  }),
  rpi_pico: finalizeBoardSpec({
    type: 'rpi_pico',
    modelName: 'Raspberry Pi Pico (RP2040)',
    packageLabel: '40-Pin Castellated + GP25 LED',
    architecture: 'Dual ARM Cortex-M0+',
    clockMhz: 133,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [380, 114],
    boardDimensions3D: { railW: 3.40, housingW: 3.22, housingH: 0.20, housingD: 1.04 },
    pins: RPI_PICO_PINS,
    inputPins: ['GP2', 'GP3', 'GP4', 'GP26'],
    outputPins: ['GP14', 'GP15', 'GP16', 'GP17', 'GP25'],
    ledPin: 'GP25',
    pcbHex: '#007A3D',
    accentHex: '#34D399',
    defaultProgram:
      'GP14 = GP2\nGP15 = GP3\nGP16 = GP4 AND NOT GP26\nGP17 = TON(GP2, 1.5)\nGP25 = GP2 OR GP3 OR GP4',
    defaultFirmware: MCU_SKETCH_PRESETS.rpi_pico[0].code,
  }),
  esp32_c3: finalizeBoardSpec({
    type: 'esp32_c3',
    modelName: 'ESP32-C3 SuperMini (RISC-V)',
    packageLabel: '16-Pin SuperMini · Wi-Fi/BLE5',
    architecture: 'ESP32-C3 (RISC-V RV32IMC)',
    clockMhz: 160,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [210, 102],
    boardDimensions3D: { railW: 2.04, housingW: 1.88, housingH: 0.20, housingD: 0.94 },
    pins: ESP32_C3_PINS,
    inputPins: ['GPIO0', 'GPIO1', 'GPIO2', 'GPIO3'],
    outputPins: ['GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8'],
    ledPin: 'GPIO8',
    pcbHex: '#18181B',
    accentHex: '#38BDF8',
    defaultProgram:
      'GPIO4 = GPIO0\nGPIO5 = GPIO1\nGPIO6 = GPIO2 AND NOT GPIO3\nGPIO7 = TON(GPIO0, 1.5)\nGPIO8 = GPIO0 OR GPIO1',
    defaultFirmware: MCU_SKETCH_PRESETS.esp32_c3[0].code,
  }),
  esp32_c6: finalizeBoardSpec({
    type: 'esp32_c6',
    modelName: 'ESP32-C6 DevKitC-1 (Wi-Fi 6 / Zigbee)',
    packageLabel: '25-Pin DevKit · IEEE 802.15.4',
    architecture: 'ESP32-C6 (RISC-V RV32IMC)',
    clockMhz: 160,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [284, 134],
    boardDimensions3D: { railW: 2.66, housingW: 2.48, housingH: 0.22, housingD: 1.24 },
    pins: ESP32_C6_PINS,
    inputPins: ['GPIO0', 'GPIO1', 'GPIO2', 'GPIO3'],
    outputPins: ['GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8'],
    ledPin: 'GPIO8',
    pcbHex: '#0F172A',
    accentHex: '#22D3EE',
    defaultProgram:
      'GPIO4 = GPIO0\nGPIO5 = GPIO1\nGPIO6 = GPIO2 AND NOT GPIO3\nGPIO7 = TON(GPIO0, 1.5)\nGPIO8 = GPIO0 OR GPIO1',
    defaultFirmware: MCU_SKETCH_PRESETS.esp32_c6[0].code,
  }),
  esp32_s2: finalizeBoardSpec({
    type: 'esp32_s2',
    modelName: 'ESP32-S2 Mini (USB-OTG)',
    packageLabel: '30-Pin Mini · Native USB',
    architecture: 'Xtensa LX7 Single-Core',
    clockMhz: 240,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [292, 132],
    boardDimensions3D: { railW: 2.72, housingW: 2.54, housingH: 0.22, housingD: 1.22 },
    pins: ESP32_S2_PINS,
    inputPins: ['GPIO1', 'GPIO2', 'GPIO3', 'GPIO4'],
    outputPins: ['GPIO5', 'GPIO7', 'GPIO9', 'GPIO11', 'GPIO15'],
    ledPin: 'GPIO15',
    pcbHex: '#311042',
    accentHex: '#C084FC',
    defaultProgram:
      'GPIO5 = GPIO1\nGPIO7 = GPIO2\nGPIO9 = GPIO3 AND NOT GPIO4\nGPIO11 = TON(GPIO1, 1.5)\nGPIO15 = GPIO1 OR GPIO2',
    defaultFirmware: MCU_SKETCH_PRESETS.esp32_s2[0].code,
  }),
  esp32_cam: finalizeBoardSpec({
    type: 'esp32_cam',
    modelName: 'ESP32-CAM AI-Thinker (OV2640)',
    packageLabel: '16-Pin Camera + Flash LED',
    architecture: 'Xtensa LX6 Dual-Core + PSRAM',
    clockMhz: 240,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [236, 132],
    boardDimensions3D: { railW: 2.26, housingW: 2.10, housingH: 0.24, housingD: 1.24 },
    pins: ESP32_CAM_PINS,
    inputPins: ['GPIO12', 'GPIO13', 'GPIO14', 'GPIO15'],
    outputPins: ['GPIO2', 'GPIO4', 'GPIO16', 'GPIO1', 'GPIO4'],
    ledPin: 'GPIO4',
    pcbHex: '#111827',
    accentHex: '#FBBF24',
    defaultProgram:
      'GPIO4 = GPIO12\nGPIO2 = GPIO13\nGPIO16 = GPIO14 AND NOT GPIO15\nGPIO1 = TON(GPIO12, 1.5)',
    defaultFirmware: MCU_SKETCH_PRESETS.esp32_cam[0].code,
  }),
  esp8266_d1_mini: finalizeBoardSpec({
    type: 'esp8266_d1_mini',
    modelName: 'Wemos D1 Mini (ESP8266EX)',
    packageLabel: '16-Pin Compact Wi-Fi Shield',
    architecture: 'Tensilica L106 32-Bit',
    clockMhz: 80,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [204, 114],
    boardDimensions3D: { railW: 1.98, housingW: 1.82, housingH: 0.22, housingD: 1.04 },
    pins: ESP8266_D1_MINI_PINS,
    inputPins: ['D1', 'D2', 'D5', 'A0'],
    outputPins: ['D6', 'D7', 'D8', 'D0', 'D4'],
    ledPin: 'D4',
    pcbHex: '#0F172A',
    accentHex: '#38BDF8',
    defaultProgram:
      'D6 = D1\nD7 = D2\nD8 = D5 AND NOT A0\nD0 = TON(D1, 1.5)\nD4 = D1 OR D2',
    defaultFirmware: MCU_SKETCH_PRESETS.esp8266_d1_mini[0].code,
  }),
  arduino_pro_mini: finalizeBoardSpec({
    type: 'arduino_pro_mini',
    modelName: 'Arduino Pro Mini 5V (ATmega328P)',
    packageLabel: '30-Pin Ultra-Compact AVR',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    defaultSize: [256, 94],
    boardDimensions3D: { railW: 2.42, housingW: 2.26, housingH: 0.18, housingD: 0.86 },
    pins: ARDUINO_NANO_PINS,
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D6', 'D9', 'D10', 'D11', 'D13'],
    ledPin: 'D13',
    pcbHex: '#0369A1',
    accentHex: '#38BDF8',
    defaultProgram:
      'D6 = D2\nD9 = D3\nD10 = A0 AND NOT A1\nD11 = TON(D2, 1.5)\nD13 = D2 OR D3',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_pro_mini[0].code,
  }),
  arduino_leonardo: finalizeBoardSpec({
    type: 'arduino_leonardo',
    modelName: 'Arduino Leonardo (ATmega32U4)',
    packageLabel: 'Uno Shield · Native USB HID',
    architecture: 'AVR RISC 8-Bit (USB)',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    defaultSize: [304, 152],
    boardDimensions3D: { railW: 2.94, housingW: 2.74, housingH: 0.24, housingD: 1.58 },
    pins: ARDUINO_LEONARDO_PINS,
    inputPins: ['D2', 'D3', 'D4', 'D5'],
    outputPins: ['D6', 'D9', 'D10', 'D11', 'D13'],
    ledPin: 'D13',
    pcbHex: '#0E7490',
    accentHex: '#67E8F9',
    defaultProgram:
      'D6 = D2\nD9 = D3\nD10 = D4 AND NOT D5\nD11 = TON(D2, 1.5)\nD13 = D2 OR D3',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_leonardo[0].code,
  }),
  arduino_micro: finalizeBoardSpec({
    type: 'arduino_micro',
    modelName: 'Arduino Micro (ATmega32U4)',
    packageLabel: '26-Pin Breadboard USB HID',
    architecture: 'AVR RISC 8-Bit (USB)',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    defaultSize: [264, 96],
    boardDimensions3D: { railW: 2.50, housingW: 2.34, housingH: 0.20, housingD: 0.88 },
    pins: ARDUINO_MICRO_PINS,
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D5', 'D6', 'D9', 'D10', 'D13'],
    ledPin: 'D13',
    pcbHex: '#0284C7',
    accentHex: '#7DD3FC',
    defaultProgram:
      'D5 = D2\nD6 = D3\nD9 = A0 AND NOT A1\nD10 = TON(D2, 1.5)\nD13 = D2 OR D3',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_micro[0].code,
  }),
  arduino_uno_r4: finalizeBoardSpec({
    type: 'arduino_uno_r4',
    modelName: 'Arduino Uno R4 WiFi (RA4M1)',
    packageLabel: 'Uno R4 · 32-Bit + LED Matrix',
    architecture: 'ARM Cortex-M4 + ESP32-S3',
    clockMhz: 48,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    defaultSize: [308, 154],
    boardDimensions3D: { railW: 2.94, housingW: 2.74, housingH: 0.24, housingD: 1.58 },
    pins: ARDUINO_UNO_PINS,
    inputPins: ['D2', 'D3', 'D4', 'A0'],
    outputPins: ['D6', 'D9', 'D10', 'D11', 'D13'],
    ledPin: 'D13',
    pcbHex: '#006669',
    accentHex: '#5EEAD4',
    defaultProgram:
      'D6 = D2\nD9 = D3\nD10 = D4 AND NOT A0\nD11 = TON(D2, 1.5)\nD13 = D2 OR D3',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_uno_r4[0].code,
  }),
  arduino_due: finalizeBoardSpec({
    type: 'arduino_due',
    modelName: 'Arduino Due (SAM3X8E 32-Bit)',
    packageLabel: 'Extended 3.3V ARM Cortex-M3',
    architecture: 'ARM Cortex-M3',
    clockMhz: 84,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [360, 158],
    boardDimensions3D: { railW: 3.52, housingW: 3.34, housingH: 0.24, housingD: 1.62 },
    pins: ARDUINO_DUE_PINS,
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D8', 'D9', 'D10', 'DAC0', 'D13'],
    ledPin: 'D13',
    pcbHex: '#0F4C81',
    accentHex: '#38BDF8',
    defaultProgram:
      'D8 = D2\nD9 = D3\nD10 = A0 AND NOT A1\nDAC0 = TON(D2, 1.5)\nD13 = D2 OR D3',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_due[0].code,
  }),
  arduino_nano_esp32: finalizeBoardSpec({
    type: 'arduino_nano_esp32',
    modelName: 'Arduino Nano ESP32 (ESP32-S3)',
    packageLabel: '26-Pin Nano IoT · Wi-Fi/BLE5',
    architecture: 'Xtensa LX7 Dual-Core',
    clockMhz: 240,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [272, 98],
    boardDimensions3D: { railW: 2.58, housingW: 2.42, housingH: 0.20, housingD: 0.90 },
    pins: ARDUINO_NANO_ESP32_PINS,
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D5', 'D6', 'D9', 'D10', 'D13'],
    ledPin: 'D13',
    pcbHex: '#007B83',
    accentHex: '#2DD4BF',
    defaultProgram:
      'D5 = D2\nD6 = D3\nD9 = A0 AND NOT A1\nD10 = TON(D2, 1.5)\nD13 = D2 OR D3',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_nano_esp32[0].code,
  }),
  stm32_blackpill: finalizeBoardSpec({
    type: 'stm32_blackpill',
    modelName: 'STM32F411 Black Pill (100MHz)',
    packageLabel: '34-Pin DIP · USB-C Cortex-M4F',
    architecture: 'ARM Cortex-M4F',
    clockMhz: 100,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [340, 112],
    boardDimensions3D: { railW: 3.16, housingW: 2.98, housingH: 0.20, housingD: 0.98 },
    pins: STM32_BLACKPILL_PINS,
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PB0', 'PB1', 'PB6', 'PB7', 'PC13'],
    ledPin: 'PC13',
    pcbHex: '#18181B',
    accentHex: '#38BDF8',
    defaultProgram:
      'PB0 = PA0\nPB1 = PA1\nPB6 = PA2 AND NOT PA3\nPB7 = TON(PA0, 1.5)\nPC13 = PA0 OR PA1',
    defaultFirmware: MCU_SKETCH_PRESETS.stm32_blackpill[0].code,
  }),
  stm32_nucleo_g431: finalizeBoardSpec({
    type: 'stm32_nucleo_g431',
    modelName: 'STM32G431KB Nucleo-32',
    packageLabel: 'Nucleo-32 · Motor/HRTIM 170MHz',
    architecture: 'ARM Cortex-M4F',
    clockMhz: 170,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [284, 128],
    boardDimensions3D: { railW: 2.66, housingW: 2.48, housingH: 0.22, housingD: 1.18 },
    pins: STM32_NUCLEO_G431_PINS,
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PA8', 'PA9', 'PB0', 'PB6', 'PB8'],
    ledPin: 'PB8',
    pcbHex: '#0F3D5E',
    accentHex: '#22D3EE',
    defaultProgram:
      'PA8 = PA0\nPA9 = PA1\nPB0 = PA2 AND NOT PA3\nPB6 = TON(PA0, 1.5)\nPB8 = PA0 OR PA1',
    defaultFirmware: MCU_SKETCH_PRESETS.stm32_nucleo_g431[0].code,
  }),
  stm32_discovery: finalizeBoardSpec({
    type: 'stm32_discovery',
    modelName: 'STM32F407G-DISC1 Discovery',
    packageLabel: 'Discovery Kit · ST-LINK + 4 LEDs',
    architecture: 'ARM Cortex-M4F',
    clockMhz: 168,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [336, 168],
    boardDimensions3D: { railW: 3.16, housingW: 2.98, housingH: 0.24, housingD: 1.72 },
    pins: STM32_DISCOVERY_PINS,
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PD12', 'PD13', 'PD14', 'PD15', 'PD12'],
    ledPin: 'PD12',
    pcbHex: '#065F46',
    accentHex: '#34D399',
    defaultProgram:
      'PD12 = PA0\nPD13 = PA1\nPD14 = PA2 AND NOT PA3\nPD15 = TON(PA0, 1.5)',
    defaultFirmware: MCU_SKETCH_PRESETS.stm32_discovery[0].code,
  }),
  stm32_nucleo_h7: finalizeBoardSpec({
    type: 'stm32_nucleo_h7',
    modelName: 'STM32H743ZI Nucleo-144 (480MHz)',
    packageLabel: 'Nucleo-144 · Cortex-M7 Ethernet',
    architecture: 'ARM Cortex-M7F',
    clockMhz: 480,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    defaultSize: [356, 178],
    boardDimensions3D: { railW: 3.36, housingW: 3.18, housingH: 0.24, housingD: 1.86 },
    pins: STM32_NUCLEO_H7_PINS,
    inputPins: ['PC13', 'PA0', 'PA3', 'PC0'],
    outputPins: ['PB0', 'PB7', 'PB14', 'PE9', 'PB0'],
    ledPin: 'PB0',
    pcbHex: '#0F3D5E',
    accentHex: '#38BDF8',
    defaultProgram:
      'PB0 = PC13\nPB7 = PA0\nPB14 = PA3 AND NOT PC0\nPE9 = TON(PC13, 1.5)',
    defaultFirmware: MCU_SKETCH_PRESETS.stm32_nucleo_h7[0].code,
  }),
};

export function isMcuBoardType(type: string): type is McuBoardType {
  return Object.prototype.hasOwnProperty.call(MCU_BOARD_SPECS, type);
}

export function getMcuBoardSpec(type: string): McuBoardSpec | null {
  return isMcuBoardType(type) ? MCU_BOARD_SPECS[type] : null;
}

/**
 * Evaluates a lightweight pin-logic expression for embedded microcontrollers.
 * Supported forms:
 * - `HIGH` / `1` / `TRUE`, `LOW` / `0` / `FALSE`
 * - `TON(PIN, seconds)` (on-delay timer)
 * - `BLINK(hz)` (square-wave oscillator)
 * - Boolean expressions with `NOT`, `!`, `AND`, `&`, `OR`, `|`, `XOR`, `^`, and pin names
 */
function evaluatePinExpression(
  exprRaw: string,
  pins: Record<string, boolean>,
  timerKey: string,
  prevTimers: Record<string, { acc: number; done: boolean; preset: number }>,
  nextTimers: Record<string, { acc: number; done: boolean; preset: number }>,
  dt: number,
  simTimeSec: number,
  advanceTimers: boolean
): boolean {
  const expr = exprRaw.trim();
  if (!expr) return false;

  // Check BLINK(hz) function
  const blinkMatch = /^BLINK\(\s*([0-9]*\.?[0-9]+)\s*\)$/i.exec(expr);
  if (blinkMatch) {
    const hz = Math.max(0.1, Math.min(20, Number(blinkMatch[1]) || 1));
    const halfPeriod = 0.5 / hz;
    return Math.floor(simTimeSec / halfPeriod) % 2 === 0;
  }

  // Check TON(expr, seconds) on-delay timer
  const tonMatch = /^TON\(\s*([^,]+)\s*,\s*([0-9]*\.?[0-9]+)\s*\)$/i.exec(expr);
  if (tonMatch) {
    const condExpr = tonMatch[1].trim();
    const preset = Math.max(0.05, Number(tonMatch[2]) || 1.0);
    const condActive = evaluatePinExpression(
      condExpr,
      pins,
      `${timerKey}_sub`,
      prevTimers,
      nextTimers,
      dt,
      simTimeSec,
      advanceTimers
    );
    const prev = prevTimers[timerKey] ?? { acc: 0, done: false, preset };
    let acc = prev.acc;
    if (advanceTimers) {
      acc = condActive ? Math.min(preset, acc + dt) : 0;
    } else if (!condActive) {
      acc = 0;
    }
    const done = condActive && acc >= preset - 1e-4;
    nextTimers[timerKey] = { acc, done, preset };
    return done;
  }

  // Tokenize boolean expression safely (recursive descent OR > XOR > AND > NOT > Atom)
  const tokens = expr
    .replace(/\(/g, ' ( ')
    .replace(/\)/g, ' ) ')
    .replace(/!/g, ' NOT ')
    .replace(/&&/g, ' AND ')
    .replace(/\|\|/g, ' OR ')
    .replace(/&/g, ' AND ')
    .replace(/\|/g, ' OR ')
    .replace(/\^/g, ' XOR ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let pos = 0;

  const parseOr = (): boolean => {
    let val = parseXor();
    while (pos < tokens.length && tokens[pos].toUpperCase() === 'OR') {
      pos++;
      const rhs = parseXor();
      val = val || rhs;
    }
    return val;
  };

  const parseXor = (): boolean => {
    let val = parseAnd();
    while (pos < tokens.length && tokens[pos].toUpperCase() === 'XOR') {
      pos++;
      const rhs = parseAnd();
      val = val !== rhs;
    }
    return val;
  };

  const parseAnd = (): boolean => {
    let val = parseUnary();
    while (pos < tokens.length && tokens[pos].toUpperCase() === 'AND') {
      pos++;
      const rhs = parseUnary();
      val = val && rhs;
    }
    return val;
  };

  const parseUnary = (): boolean => {
    if (pos < tokens.length && tokens[pos].toUpperCase() === 'NOT') {
      pos++;
      return !parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): boolean => {
    if (pos >= tokens.length) return false;
    const tok = tokens[pos++];
    if (tok === '(') {
      const inner = parseOr();
      if (pos < tokens.length && tokens[pos] === ')') pos++;
      return inner;
    }
    const upper = tok.toUpperCase();
    if (upper === '1' || upper === 'HIGH' || upper === 'TRUE' || upper === 'ON') return true;
    if (upper === '0' || upper === 'LOW' || upper === 'FALSE' || upper === 'OFF') return false;
    for (const [k, v] of Object.entries(pins)) {
      if (k.toUpperCase() === upper) return Boolean(v);
    }
    return false;
  };

  return parseOr();
}

const compiledCache = new Map<
  string,
  { program: CompiledMcuProgram | null; errors: McuFirmwareDiagnostic[]; disassembly: McuDisasmLine[] }
>();

function getCompiledFirmwareCached(boardType: McuBoardType, source: string) {
  const key = `${boardType}::${source}`;
  const existing = compiledCache.get(key);
  if (existing) return existing;
  const res = compileMcuFirmware(source, boardType);
  const disassembly = res.program ? buildProgramDisassembly(res.program) : [];
  const entry = { program: res.program, errors: res.errors, disassembly };
  if (compiledCache.size > 48) {
    const firstKey = compiledCache.keys().next().value;
    if (firstKey) compiledCache.delete(firstKey);
  }
  compiledCache.set(key, entry);
  return entry;
}

export interface McuRuntimeMemory {
  inputs: Record<string, boolean>;
  outputs: Record<string, boolean>;
  timers: Record<string, { acc: number; done: boolean; preset: number }>;
  prevInputs: Record<string, boolean>;
  toggleStates: Record<string, boolean>;
  blinkAcc: number;
  scanCount: number;
  pc?: number;
  pcAddress?: number;
  sp?: number;
  sramEnd?: number;
  registerWidthBits?: 8 | 32;
  registers?: number[];
  statusFlags?: CpuStatusFlags;
  changedRegisters?: number[];
  eepromWrites?: Record<number, number>;
  changedEepromAddrs?: number[];
  phase?: McuCyclePhase | 'UNPOWERED' | 'RESET' | 'RUN';
  pinModes?: Record<string, McuPinModeSetting>;
  analogOutputs?: Record<string, number>;
  resetActive?: boolean;
  setupDone?: boolean;
  waitUntilMs?: number;
  waitRemainingMs?: number;
  booted?: boolean;
  revision?: number;
  serialBaud?: number;
  serialBuffer?: string;
  consoleLines?: string[];
  firmwareErrors?: McuFirmwareDiagnostic[];
  disassembly?: McuDisasmLine[];
  cycleCount?: number;
  instructionCount?: number;
  lastStepCycles?: number;
  cyclesPerSec?: number;
  segment?: 'SETUP' | 'LOOP';
  lastInstrText?: string;
  halted?: boolean;
  patchMode?: McuPatchMode;
  vars?: Record<string, any>;
}

export interface McuStepInput {
  boardType: McuBoardType;
  mode: McuOperatingMode;
  program: string;
  uploadedFirmware?: string;
  firmwareRevision?: number;
  patchMode?: McuPatchMode;
  halted?: boolean;
  singleStep?: boolean;
  delayS: number;
  blinkHz: number;
  inputVoltages: Record<string, number>;
  audioBusInputs?: Record<string, McuAudioBusPinSample>;
  prevMem?: McuRuntimeMemory;
  prevOutputs?: Record<string, boolean>;
  dt: number;
  simTimeSec: number;
  powered: boolean;
  inReset?: boolean;
  advanceState: boolean;
}

/**
 * Pure deterministic MCU scan step (0 React/DOM dependencies).
 * Evaluates all bidirectional GPIO inputs against board logic threshold and updates all active output GPIOs,
 * onboard status LED, latch/toggle flip-flops, blinkers, and on-delay timers.
 */
export function executeMcuStep(params: McuStepInput): McuRuntimeMemory {
  const spec = MCU_BOARD_SPECS[params.boardType];
  const prevInputs = params.prevMem?.inputs ?? {};
  const prevOutputs = params.prevMem?.outputs ?? params.prevOutputs ?? {};
  const prevTimers = params.prevMem?.timers ?? {};
  const prevToggleStates = params.prevMem?.toggleStates ?? {};
  const prevPinModes = params.prevMem?.pinModes ?? {};
  const activeRun = params.powered && !params.inReset;

  const inputs: Record<string, boolean> = {};
  for (const pin of spec.gpioPins) {
    const rawV = params.inputVoltages[pin];
    const v =
      rawV !== undefined
        ? rawV
        : prevPinModes[pin] === 'INPUT_PULLUP'
          ? spec.logicVoltage
          : 0;
    inputs[pin] = activeRun && v >= spec.logicHighThresholdV;
  }

  const outputs: Record<string, boolean> = {};
  for (const pin of spec.outputPins) {
    outputs[pin] = false;
  }

  const memSpec = MCU_CPU_MEMORY_SPEC[params.boardType];

  if (!activeRun) {
    return {
      inputs,
      outputs,
      timers: {},
      prevInputs: inputs,
      toggleStates: {},
      blinkAcc: 0,
      scanCount: (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0),
      pc: 0,
      pcAddress: memSpec.flashBase,
      sp: 0,
      sramEnd: memSpec.sramEnd,
      registerWidthBits: memSpec.regWidthBits,
      registers: createEmptyRegisterBank(),
      statusFlags: createDefaultCpuStatusFlags(false),
      changedRegisters: [],
      eepromWrites: params.prevMem?.eepromWrites ? { ...params.prevMem.eepromWrites } : {},
      changedEepromAddrs: [],
      phase: params.inReset ? 'RESET' : 'UNPOWERED',
    };
  }

  const simplePinModes: Record<string, McuPinModeSetting> = {};
  for (const pin of spec.inputPins) simplePinModes[pin] = 'INPUT';
  for (const pin of spec.outputPins) simplePinModes[pin] = 'OUTPUT';

  const nextTimers: Record<string, { acc: number; done: boolean; preset: number }> = { ...prevTimers };
  const nextToggleStates: Record<string, boolean> = { ...prevToggleStates };
  let nextBlinkAcc = params.prevMem?.blinkAcc ?? 0;

  if (params.mode === 'follow') {
    for (let i = 0; i < Math.min(spec.inputPins.length, spec.outputPins.length); i++) {
      outputs[spec.outputPins[i]] = Boolean(inputs[spec.inputPins[i]]);
    }
    outputs[spec.ledPin] = spec.inputPins.some((p) => inputs[p]);
  } else if (params.mode === 'latch') {
    // Pair 0: IN0 sets OUT0, IN1 resets OUT0; IN2->OUT2, IN3->OUT3
    const set = Boolean(inputs[spec.inputPins[0]]);
    const reset = Boolean(inputs[spec.inputPins[1]]);
    let q0 = Boolean(prevOutputs[spec.outputPins[0]]);
    if (reset) q0 = false;
    else if (set) q0 = true;
    outputs[spec.outputPins[0]] = q0;
    if (spec.outputPins[1]) outputs[spec.outputPins[1]] = !q0;
    if (spec.outputPins[2] && spec.inputPins[2]) outputs[spec.outputPins[2]] = Boolean(inputs[spec.inputPins[2]]);
    if (spec.outputPins[3] && spec.inputPins[3]) outputs[spec.outputPins[3]] = Boolean(inputs[spec.inputPins[3]]);
    outputs[spec.ledPin] = q0;
  } else if (params.mode === 'toggle') {
    for (let i = 0; i < Math.min(spec.inputPins.length, spec.outputPins.length); i++) {
      const inPin = spec.inputPins[i];
      const outPin = spec.outputPins[i];
      let state = Boolean(prevToggleStates[outPin] ?? prevOutputs[outPin]);
      if (params.advanceState && inputs[inPin] && !prevInputs[inPin]) {
        state = !state;
      }
      nextToggleStates[outPin] = state;
      outputs[outPin] = state;
    }
    outputs[spec.ledPin] = spec.outputPins.some((p) => p !== spec.ledPin && outputs[p]);
  } else if (params.mode === 'timer') {
    const delay = Math.max(0.1, params.delayS || 1.5);
    const in0 = Boolean(inputs[spec.inputPins[0]]);
    const prevT = prevTimers.T0 ?? { acc: 0, done: false, preset: delay };
    let acc = prevT.acc;
    if (params.advanceState) {
      acc = in0 ? Math.min(delay, acc + params.dt) : 0;
    } else if (!in0) {
      acc = 0;
    }
    const done = in0 && acc >= delay - 1e-4;
    nextTimers.T0 = { acc, done, preset: delay };
    outputs[spec.outputPins[0]] = done;
    if (spec.outputPins[1]) outputs[spec.outputPins[1]] = in0 && !done;
    for (let i = 2; i < Math.min(spec.inputPins.length, spec.outputPins.length); i++) {
      outputs[spec.outputPins[i]] = Boolean(inputs[spec.inputPins[i]]);
    }
    outputs[spec.ledPin] = done;
  } else if (params.mode === 'blink') {
    const hz = Math.max(0.1, Math.min(20, params.blinkHz || 1.0));
    if (params.advanceState) {
      nextBlinkAcc += params.dt;
    }
    const period = 1 / hz;
    const pulse = (nextBlinkAcc % period) < period * 0.5;
    const enable = !spec.inputPins[0] || !params.inputVoltages[spec.inputPins[0]] || inputs[spec.inputPins[0]] || true;
    const gate = params.inputVoltages[spec.inputPins[1]] !== undefined ? !inputs[spec.inputPins[1]] : true;
    const active = enable && gate && pulse;
    outputs[spec.outputPins[0]] = active;
    outputs[spec.ledPin] = active;
  } else if (params.mode === 'firmware') {
    const fwSource = params.uploadedFirmware ?? spec.defaultFirmware;
    const rev = Number(params.firmwareRevision ?? 1);
    const patchMode: McuPatchMode = params.patchMode ?? 'reboot';
    const compiled = getCompiledFirmwareCached(params.boardType, fwSource);
    if (!compiled.program) {
      return {
        inputs,
        outputs,
        timers: nextTimers,
        prevInputs: inputs,
        toggleStates: nextToggleStates,
        blinkAcc: nextBlinkAcc,
        scanCount: (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0),
        firmwareErrors: compiled.errors,
        consoleLines: params.prevMem?.consoleLines ?? [],
        phase: 'FAULT',
        pc: params.prevMem?.pc ?? 0,
        pcAddress: params.prevMem?.pcAddress ?? memSpec.flashBase,
        sp: params.prevMem?.sp ?? memSpec.sramEnd,
        sramEnd: memSpec.sramEnd,
        registerWidthBits: memSpec.regWidthBits,
        registers: params.prevMem?.registers ?? createEmptyRegisterBank(),
        statusFlags: params.prevMem?.statusFlags ?? createDefaultCpuStatusFlags(true),
        changedRegisters: [],
        eepromWrites: params.prevMem?.eepromWrites ? { ...params.prevMem.eepromWrites } : {},
        changedEepromAddrs: [],
        cycleCount: params.prevMem?.cycleCount ?? 0,
        instructionCount: params.prevMem?.instructionCount ?? 0,
        disassembly: compiled.disassembly,
      };
    }

    const prevVm: McuCycleVmState | undefined = params.prevMem?.booted
      ? {
          vars: params.prevMem.vars ?? {},
          pinModes: params.prevMem.pinModes ?? {},
          outputs: prevOutputs,
          analogOutputs: params.prevMem.analogOutputs ?? {},
          pc: params.prevMem.pc ?? 0,
          pcAddress: params.prevMem.pcAddress ?? memSpec.flashBase,
          sp: params.prevMem.sp ?? memSpec.sramEnd,
          sramEnd: memSpec.sramEnd,
          registerWidthBits: memSpec.regWidthBits,
          registers:
            params.prevMem.registers && params.prevMem.registers.length === 32
              ? [...params.prevMem.registers]
              : createEmptyRegisterBank(),
          statusFlags: params.prevMem.statusFlags
            ? { ...params.prevMem.statusFlags }
            : createDefaultCpuStatusFlags(true),
          changedRegisters: params.prevMem.changedRegisters ?? [],
          eepromWrites: params.prevMem.eepromWrites ? { ...params.prevMem.eepromWrites } : {},
          changedEepromAddrs: params.prevMem.changedEepromAddrs ?? [],
          setupDone: Boolean(params.prevMem.setupDone),
          waitUntilMs: params.prevMem.waitUntilMs ?? 0,
          waitRemainingMs: params.prevMem.waitRemainingMs ?? 0,
          booted: Boolean(params.prevMem.booted),
          revision: params.prevMem.revision ?? rev,
          serialBaud: params.prevMem.serialBaud ?? 0,
          serialBuffer: params.prevMem.serialBuffer ?? '',
          consoleLines: params.prevMem.consoleLines ?? [],
          cycleCount: params.prevMem.cycleCount ?? 0,
          instructionCount: params.prevMem.instructionCount ?? 0,
          lastStepCycles: params.prevMem.lastStepCycles ?? 0,
          cyclesPerSec: params.prevMem.cyclesPerSec ?? 0,
          phase: params.prevMem.phase ?? 'FETCH_EXEC',
          segment: params.prevMem.segment ?? (params.prevMem.setupDone ? 'LOOP' : 'SETUP'),
          lastInstrText: params.prevMem.lastInstrText ?? 'NOP',
          halted: Boolean(params.halted ?? params.prevMem.halted),
          patchMode,
        }
      : undefined;

    const vmNext = executeMcuCycleSlice({
      program: compiled.program,
      boardType: params.boardType,
      revision: rev,
      patchMode,
      inputVoltages: params.inputVoltages,
      audioBusInputs: params.audioBusInputs,
      simTimeSec: params.simTimeSec,
      dtSec: params.dt,
      powered: params.powered,
      advanceState: params.advanceState,
      halted: params.halted,
      singleStep: params.singleStep,
      prevVm,
    });

    for (const pin of spec.gpioPins) {
      if (vmNext.outputs[pin] !== undefined) {
        outputs[pin] = Boolean(vmNext.outputs[pin]);
      }
    }

    return {
      inputs,
      outputs,
      timers: nextTimers,
      prevInputs: inputs,
      toggleStates: nextToggleStates,
      blinkAcc: nextBlinkAcc,
      scanCount: (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0),
      analogOutputs: vmNext.analogOutputs,
      pinModes: vmNext.pinModes,
      vars: vmNext.vars,
      pc: vmNext.pc,
      pcAddress: vmNext.pcAddress,
      sp: vmNext.sp,
      sramEnd: vmNext.sramEnd,
      registerWidthBits: vmNext.registerWidthBits,
      registers: vmNext.registers,
      statusFlags: vmNext.statusFlags,
      changedRegisters: vmNext.changedRegisters,
      eepromWrites: vmNext.eepromWrites,
      changedEepromAddrs: vmNext.changedEepromAddrs,
      setupDone: vmNext.setupDone,
      waitUntilMs: vmNext.waitUntilMs,
      waitRemainingMs: vmNext.waitRemainingMs,
      booted: vmNext.booted,
      revision: vmNext.revision,
      serialBaud: vmNext.serialBaud,
      serialBuffer: vmNext.serialBuffer,
      consoleLines: vmNext.consoleLines,
      firmwareErrors: [],
      cycleCount: vmNext.cycleCount,
      instructionCount: vmNext.instructionCount,
      lastStepCycles: vmNext.lastStepCycles,
      cyclesPerSec: vmNext.cyclesPerSec,
      phase: vmNext.phase,
      segment: vmNext.segment,
      lastInstrText: vmNext.lastInstrText,
      halted: vmNext.halted,
      patchMode: vmNext.patchMode,
      disassembly: compiled.disassembly,
    };
  } else {
    // Custom script mode: evaluate each line `OUT_PIN = EXPR` across any programmable GPIO
    const pinScope: Record<string, boolean> = { ...inputs, ...outputs };
    const lines = (params.program || spec.defaultProgram)
      .split(/\r?\n/)
      .map((l) => l.split('//')[0].split('#')[0].trim())
      .filter(Boolean);

    for (let idx = 0; idx < lines.length; idx++) {
      const eqIdx = lines[idx].indexOf('=');
      if (eqIdx === -1) continue;
      const lhsRaw = lines[idx].slice(0, eqIdx).trim().toUpperCase();
      const rhsRaw = lines[idx].slice(eqIdx + 1).trim();
      const targetPin = spec.gpioPins.find((p) => p.toUpperCase() === lhsRaw);
      if (!targetPin) continue;
      simplePinModes[targetPin] = 'OUTPUT';
      const res = evaluatePinExpression(
        rhsRaw,
        pinScope,
        `RULE_${targetPin}_${idx}`,
        prevTimers,
        nextTimers,
        params.dt,
        params.simTimeSec,
        params.advanceState
      );
      outputs[targetPin] = res;
      pinScope[targetPin] = res;
    }
  }

  const nextScanCount = (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0);
  const inMask = spec.inputPins.reduce((acc, p, i) => (inputs[p] ? acc | (1 << i) : acc), 0);
  const outMask = spec.outputPins.reduce((acc, p, i) => (outputs[p] ? acc | (1 << i) : acc), 0);
  const regs = createEmptyRegisterBank();
  regs[3] = inMask;
  regs[4] = outMask;
  regs[28] = memSpec.regWidthBits === 8 ? nextScanCount & 0xff : nextScanCount >>> 0;
  const anyOut = Object.values(outputs).some(Boolean);

  return {
    inputs,
    outputs,
    pinModes: simplePinModes,
    timers: nextTimers,
    prevInputs: inputs,
    toggleStates: nextToggleStates,
    blinkAcc: nextBlinkAcc,
    scanCount: nextScanCount,
    pc: 0,
    pcAddress: memSpec.flashBase,
    sp: memSpec.sramEnd,
    sramEnd: memSpec.sramEnd,
    registerWidthBits: memSpec.regWidthBits,
    registers: regs,
    statusFlags: {
      ...createDefaultCpuStatusFlags(true),
      T: anyOut,
      Z: !anyOut,
    },
    changedRegisters: params.advanceState ? [3, 4, 28] : [],
  };
}
