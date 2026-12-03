import type { McuBoardType } from './mcuEngine';

export interface McuFirmwareDiagnostic {
  line: number;
  message: string;
}

export interface McuSketchPreset {
  id: string;
  label: string;
  description: string;
  filename: string;
  code: string;
}

export type McuPinModeSetting = 'INPUT' | 'INPUT_PULLUP' | 'OUTPUT';

export interface McuVmState {
  vars: Record<string, number | boolean | string>;
  pinModes: Record<string, McuPinModeSetting>;
  outputs: Record<string, boolean>;
  analogOutputs: Record<string, number>;
  pc: number;
  setupDone: boolean;
  waitUntilMs: number;
  booted: boolean;
  revision: number;
  serialBaud?: number;
  serialBuffer: string;
  consoleLines: string[];
  eepromWrites?: Record<number, number>;
}

export interface CompiledMcuProgram {
  boardType: McuBoardType;
  setupInstrs: IrInstr[];
  loopInstrs: IrInstr[];
  functions?: Record<string, CompiledUserFunction>;
  defines: Record<string, number | boolean | string>;
  programBytes: number;
  sramBytes: number;
}

export interface McuCompileResult {
  ok: boolean;
  errors: McuFirmwareDiagnostic[];
  warnings: string[];
  programBytes: number;
  sramBytes: number;
  maxFlashBytes: number;
  maxSramBytes: number;
  program: CompiledMcuProgram | null;
}

export interface BoardCompilerProfile {
  maxFlashBytes: number;
  maxSramBytes: number;
  baseRuntimeBytes: number;
  baseSramBytes: number;
  adcMax: number;
  logicVoltage: number;
  logicHighThresholdV: number;
  ledPin: string;
  inputPins: readonly string[];
  outputPins: readonly string[];
  gpioPins: readonly string[];
  pinAliases: Record<string, string>;
}

function withIdentityAliases(
  pins: readonly string[],
  extra: Record<string, string>
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const p of pins) {
    map[p.toUpperCase()] = p;
  }
  for (const [k, v] of Object.entries(extra)) {
    map[k.toUpperCase()] = v;
  }
  return map;
}

const UNO_GPIO_PINS = [
  'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5',
] as const;

const NANO_GPIO_PINS = [
  'RX0', 'TX1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7',
] as const;

const MEGA_GPIO_PINS = [
  'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'D18', 'D19', 'D22', 'D24', 'D26', 'D44', 'D45', 'D46', 'D52', 'D53',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11',
] as const;

const ATMEGA8_GPIO_PINS = [
  'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'PD5', 'PD6', 'PD7',
  'PB0', 'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7',
  'PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5',
] as const;

const ATMEGA32_GPIO_PINS = [
  'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7',
  'PB0', 'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7',
  'PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5', 'PC6', 'PC7',
  'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'PD5', 'PD6', 'PD7',
  'XTAL1', 'XTAL2',
] as const;

const ESP32_DEVKIT_GPIO_PINS = [
  'VP', 'VN', 'GPIO34', 'GPIO35', 'GPIO32', 'GPIO33', 'GPIO25', 'GPIO26', 'GPIO27',
  'GPIO14', 'GPIO12', 'GPIO13', 'GPIO15', 'GPIO2', 'GPIO4', 'GPIO16', 'GPIO17',
  'GPIO5', 'GPIO18', 'GPIO19', 'GPIO21', 'RX0', 'TX0', 'GPIO22', 'GPIO23',
] as const;

const ESP32_S3_GPIO_PINS = [
  'GPIO0', 'GPIO1', 'GPIO2', 'GPIO3', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8', 'GPIO9',
  'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO21',
  'GPIO35', 'GPIO36', 'GPIO37', 'GPIO38', 'GPIO39', 'GPIO40', 'GPIO41', 'GPIO42',
  'GPIO45', 'GPIO47', 'GPIO48',
] as const;

const ESP8266_GPIO_PINS = [
  'A0', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8',
  'GPIO9', 'GPIO10', 'RX', 'TX', 'CLK', 'SD0',
] as const;

const STM32_NUCLEO_GPIO_PINS = [
  'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PA10',
  'PB0', 'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'PB6', 'PB8', 'PB9', 'PB10', 'PB12', 'PB13', 'PB14',
  'PC0', 'PC1', 'PC13', 'PC14', 'PC15',
] as const;

const STM32_BLUEPILL_GPIO_PINS = [
  'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PA8', 'PA9', 'PA10', 'PA11', 'PA12', 'PA15',
  'PB0', 'PB1', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7', 'PB8', 'PB9', 'PB10', 'PB11', 'PB12', 'PB13', 'PB14', 'PB15',
  'PC13', 'PC14', 'PC15',
] as const;

const RPI_PICO_GPIO_PINS = [
  'GP0', 'GP1', 'GP2', 'GP3', 'GP4', 'GP5', 'GP6', 'GP7', 'GP8', 'GP9', 'GP10', 'GP11', 'GP12',
  'GP13', 'GP14', 'GP15', 'GP16', 'GP17', 'GP18', 'GP19', 'GP20', 'GP21', 'GP22',
  'GP25', 'GP26', 'GP27', 'GP28',
] as const;

const ESP32_C3_GPIO_PINS = [
  'GPIO0', 'GPIO1', 'GPIO2', 'GPIO3', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7',
  'GPIO8', 'GPIO9', 'GPIO10', 'GPIO20', 'GPIO21',
] as const;

const ESP32_C6_GPIO_PINS = [
  'GPIO0', 'GPIO1', 'GPIO2', 'GPIO3', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8',
  'GPIO10', 'GPIO11', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO19', 'GPIO20', 'GPIO21', 'GPIO22', 'GPIO23',
] as const;

const ESP32_S2_GPIO_PINS = [
  'GPIO1', 'GPIO2', 'GPIO3', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8', 'GPIO9', 'GPIO10',
  'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18',
  'GPIO33', 'GPIO34', 'GPIO35', 'GPIO36', 'GPIO37', 'GPIO38', 'GPIO39', 'GPIO40',
] as const;

const ESP32_CAM_GPIO_PINS = [
  'GPIO0', 'GPIO1', 'GPIO2', 'GPIO3', 'GPIO4', 'GPIO12', 'GPIO13', 'GPIO14', 'GPIO15', 'GPIO16',
] as const;

const ESP8266_D1_MINI_GPIO_PINS = [
  'A0', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'RX', 'TX',
] as const;

const ARDUINO_LEONARDO_GPIO_PINS = [
  'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5',
] as const;

const ARDUINO_MICRO_GPIO_PINS = [
  'RX0', 'TX1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5',
] as const;

const ARDUINO_DUE_GPIO_PINS = [
  'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'D22', 'D24', 'D26', 'D28', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'DAC0', 'DAC1',
] as const;

const ARDUINO_NANO_ESP32_GPIO_PINS = [
  'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7',
] as const;

const STM32_BLACKPILL_GPIO_PINS = [
  'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PA8', 'PA9', 'PA10', 'PA15',
  'PB0', 'PB1', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7', 'PB8', 'PB9', 'PB10', 'PB12', 'PB13', 'PB14', 'PB15',
  'PC13',
] as const;

const STM32_NUCLEO_G431_GPIO_PINS = [
  'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PA8', 'PA9', 'PA10', 'PA11', 'PA12',
  'PB0', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7', 'PB8',
] as const;

const STM32_DISCOVERY_GPIO_PINS = [
  'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7',
  'PB0', 'PB1', 'PB6', 'PB7', 'PB10', 'PB11',
  'PD12', 'PD13', 'PD14', 'PD15',
  'PE0', 'PE1', 'PE2', 'PE3',
] as const;

const STM32_NUCLEO_H7_GPIO_PINS = [
  'PA0', 'PA3', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1', 'PB7', 'PB8', 'PB9', 'PB14',
  'PC0', 'PC1', 'PC13', 'PD12', 'PD13', 'PE9', 'PE11', 'PF13', 'PG0',
] as const;

export const BOARD_PROFILES: Record<McuBoardType, BoardCompilerProfile> = {
  mcu_arduino: {
    maxFlashBytes: 32256,
    maxSramBytes: 2048,
    baseRuntimeBytes: 1140,
    baseSramBytes: 184,
    adcMax: 1023,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    ledPin: 'D13',
    inputPins: ['D2', 'D3', 'D4', 'D5'],
    outputPins: ['D8', 'D9', 'D10', 'D11', 'D13'],
    gpioPins: UNO_GPIO_PINS,
    pinAliases: withIdentityAliases(UNO_GPIO_PINS, {
      '0': 'D0', RX: 'D0',
      '1': 'D1', TX: 'D1',
      '2': 'D2', INT0: 'D2',
      '3': 'D3', INT1: 'D3',
      '4': 'D4', '5': 'D5', '6': 'D6', '7': 'D7',
      '8': 'D8', '9': 'D9', '10': 'D10', '11': 'D11', '12': 'D12', '13': 'D13',
      '14': 'A0', '15': 'A1', '16': 'A2', '17': 'A3', '18': 'A4', '19': 'A5',
      SDA: 'A4', SCL: 'A5',
      LED_BUILTIN: 'D13',
    }),
  },
  arduino_nano: {
    maxFlashBytes: 30720,
    maxSramBytes: 2048,
    baseRuntimeBytes: 1140,
    baseSramBytes: 184,
    adcMax: 1023,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    ledPin: 'D13',
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D6', 'D9', 'D10', 'D11', 'D13'],
    gpioPins: NANO_GPIO_PINS,
    pinAliases: withIdentityAliases(NANO_GPIO_PINS, {
      '0': 'RX0', D0: 'RX0', RX: 'RX0',
      '1': 'TX1', D1: 'TX1', TX: 'TX1',
      '2': 'D2', '3': 'D3', '4': 'D4', '5': 'D5', '6': 'D6', '7': 'D7',
      '8': 'D8', '9': 'D9', '10': 'D10', '11': 'D11', '12': 'D12', '13': 'D13',
      '14': 'A0', '15': 'A1', '16': 'A2', '17': 'A3', '18': 'A4', '19': 'A5', '20': 'A6', '21': 'A7',
      SDA: 'A4', SCL: 'A5',
      LED_BUILTIN: 'D13',
    }),
  },
  arduino_mega: {
    maxFlashBytes: 253952,
    maxSramBytes: 8192,
    baseRuntimeBytes: 1480,
    baseSramBytes: 240,
    adcMax: 1023,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    ledPin: 'D13',
    inputPins: ['D2', 'D3', 'D22', 'A0'],
    outputPins: ['D8', 'D9', 'D44', 'D46', 'D13'],
    gpioPins: MEGA_GPIO_PINS,
    pinAliases: withIdentityAliases(MEGA_GPIO_PINS, {
      '0': 'D0', '1': 'D1', '2': 'D2', '3': 'D3', '4': 'D4', '5': 'D5', '6': 'D6', '7': 'D7',
      '8': 'D8', '9': 'D9', '10': 'D10', '11': 'D11', '12': 'D12', '13': 'D13',
      '18': 'D18', '19': 'D19', '22': 'D22', '24': 'D24', '26': 'D26',
      '44': 'D44', '45': 'D45', '46': 'D46', '52': 'D52', '53': 'D53',
      '54': 'A0', '55': 'A1', '56': 'A2', '57': 'A3', '58': 'A4', '59': 'A5',
      '60': 'A6', '61': 'A7', '62': 'A8', '63': 'A9', '64': 'A10', '65': 'A11',
      LED_BUILTIN: 'D13',
    }),
  },
  atmega8: {
    maxFlashBytes: 8192,
    maxSramBytes: 1024,
    baseRuntimeBytes: 520,
    baseSramBytes: 64,
    adcMax: 1023,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    ledPin: 'PB5',
    inputPins: ['PD2', 'PD3', 'PD4', 'PC0'],
    outputPins: ['PB0', 'PB1', 'PB2', 'PB3', 'PB5'],
    gpioPins: ATMEGA8_GPIO_PINS,
    pinAliases: withIdentityAliases(ATMEGA8_GPIO_PINS, {
      D0: 'PD0', '0': 'PD0',
      D1: 'PD1', '1': 'PD1',
      D2: 'PD2', '2': 'PD2', INT0: 'PD2',
      D3: 'PD3', '3': 'PD3', INT1: 'PD3',
      D4: 'PD4', '4': 'PD4',
      D5: 'PD5', '5': 'PD5',
      D6: 'PD6', '6': 'PD6',
      D7: 'PD7', '7': 'PD7',
      D8: 'PB0', '8': 'PB0',
      D9: 'PB1', '9': 'PB1', OC1A: 'PB1',
      D10: 'PB2', '10': 'PB2', OC1B: 'PB2',
      D11: 'PB3', '11': 'PB3', OC2: 'PB3',
      D12: 'PB4', '12': 'PB4',
      D13: 'PB5', '13': 'PB5', LED_BUILTIN: 'PB5',
      A0: 'PC0', A1: 'PC1', A2: 'PC2', A3: 'PC3', A4: 'PC4', A5: 'PC5',
    }),
  },
  atmega32: {
    maxFlashBytes: 32768,
    maxSramBytes: 2048,
    baseRuntimeBytes: 640,
    baseSramBytes: 96,
    adcMax: 1023,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    ledPin: 'PD7',
    inputPins: ['PA0', 'PA1', 'PD2', 'PD3'],
    outputPins: ['PB0', 'PB1', 'PC0', 'PC1', 'PD7'],
    gpioPins: ATMEGA32_GPIO_PINS,
    pinAliases: withIdentityAliases(ATMEGA32_GPIO_PINS, {
      A0: 'PA0', '0': 'PA0',
      A1: 'PA1', '1': 'PA1',
      A2: 'PA2', A3: 'PA3', A4: 'PA4', A5: 'PA5', A6: 'PA6', A7: 'PA7',
      '2': 'PD2', INT0: 'PD2',
      '3': 'PD3', INT1: 'PD3',
      '7': 'PD7', OC2: 'PD7', LED_BUILTIN: 'PD7',
      '8': 'PB0', '9': 'PB1', INT2: 'PB2', OC0: 'PB3',
      OC1B: 'PD4', OC1A: 'PD5',
      '16': 'PC0', '17': 'PC1',
    }),
  },
  esp32_devkit: {
    maxFlashBytes: 1310720,
    maxSramBytes: 327680,
    baseRuntimeBytes: 18640,
    baseSramBytes: 1024,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'GPIO2',
    inputPins: ['GPIO4', 'GPIO5', 'GPIO13', 'GPIO14'],
    outputPins: ['GPIO12', 'GPIO18', 'GPIO19', 'GPIO21', 'GPIO2'],
    gpioPins: ESP32_DEVKIT_GPIO_PINS,
    pinAliases: withIdentityAliases(ESP32_DEVKIT_GPIO_PINS, {
      GPIO36: 'VP', IO36: 'VP', '36': 'VP', ADC0: 'VP', A0: 'VP',
      GPIO39: 'VN', IO39: 'VN', '39': 'VN', ADC3: 'VN',
      '34': 'GPIO34', '35': 'GPIO35', '32': 'GPIO32', '33': 'GPIO33',
      '25': 'GPIO25', '26': 'GPIO26', '27': 'GPIO27', '14': 'GPIO14',
      '12': 'GPIO12', '13': 'GPIO13', '15': 'GPIO15', '2': 'GPIO2',
      '4': 'GPIO4', '16': 'GPIO16', '17': 'GPIO17', '5': 'GPIO5',
      '18': 'GPIO18', '19': 'GPIO19', '21': 'GPIO21', '22': 'GPIO22', '23': 'GPIO23',
      GPIO3: 'RX0', '3': 'RX0', GPIO1: 'TX0', '1': 'TX0',
      SDA: 'GPIO21', SCL: 'GPIO22',
      LED_BUILTIN: 'GPIO2',
    }),
  },
  esp32_s3: {
    maxFlashBytes: 3145728,
    maxSramBytes: 524288,
    baseRuntimeBytes: 21400,
    baseSramBytes: 2048,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'GPIO48',
    inputPins: ['GPIO1', 'GPIO2', 'GPIO4', 'GPIO5'],
    outputPins: ['GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO48'],
    gpioPins: ESP32_S3_GPIO_PINS,
    pinAliases: withIdentityAliases(ESP32_S3_GPIO_PINS, {
      '0': 'GPIO0', '1': 'GPIO1', '2': 'GPIO2', '3': 'GPIO3', '4': 'GPIO4', '5': 'GPIO5',
      '6': 'GPIO6', '7': 'GPIO7', '8': 'GPIO8', '9': 'GPIO9', '10': 'GPIO10', '11': 'GPIO11',
      '12': 'GPIO12', '13': 'GPIO13', '15': 'GPIO15', '16': 'GPIO16', '17': 'GPIO17',
      '18': 'GPIO18', '21': 'GPIO21', '35': 'GPIO35', '36': 'GPIO36', '37': 'GPIO37',
      '38': 'GPIO38', '39': 'GPIO39', '40': 'GPIO40', '41': 'GPIO41', '42': 'GPIO42',
      '45': 'GPIO45', '47': 'GPIO47', '48': 'GPIO48',
      A0: 'GPIO1', A1: 'GPIO2', A2: 'GPIO3', A3: 'GPIO4', A4: 'GPIO5', A5: 'GPIO6', A6: 'GPIO7',
      SDA: 'GPIO8', SCL: 'GPIO9',
      RGB_BUILTIN: 'GPIO48',
      LED_BUILTIN: 'GPIO48',
    }),
  },
  esp8266_nodemcu: {
    maxFlashBytes: 1044464,
    maxSramBytes: 81920,
    baseRuntimeBytes: 16400,
    baseSramBytes: 2048,
    adcMax: 1023,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'D4',
    inputPins: ['D1', 'D2', 'D5', 'A0'],
    outputPins: ['D6', 'D7', 'D8', 'D0', 'D4'],
    gpioPins: ESP8266_GPIO_PINS,
    pinAliases: withIdentityAliases(ESP8266_GPIO_PINS, {
      ADC0: 'A0',
      GPIO16: 'D0', '16': 'D0',
      GPIO5: 'D1', '5': 'D1', SCL: 'D1',
      GPIO4: 'D2', '4': 'D2', SDA: 'D2',
      GPIO0: 'D3', '0': 'D3',
      GPIO2: 'D4', '2': 'D4', LED_BUILTIN: 'D4',
      GPIO14: 'D5', '14': 'D5',
      GPIO12: 'D6', '12': 'D6',
      GPIO13: 'D7', '13': 'D7',
      GPIO15: 'D8', '15': 'D8',
      GPIO3: 'RX', '3': 'RX',
      GPIO1: 'TX', '1': 'TX',
      '9': 'GPIO9', SDD2: 'GPIO9',
      '10': 'GPIO10', SDD3: 'GPIO10',
      SDCLK: 'CLK', SDD0: 'SD0',
    }),
  },
  stm32_nucleo: {
    maxFlashBytes: 524288,
    maxSramBytes: 131072,
    baseRuntimeBytes: 4280,
    baseSramBytes: 1024,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'PC13',
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PB0', 'PB1', 'PB2', 'PB3', 'PC13'],
    gpioPins: STM32_NUCLEO_GPIO_PINS,
    pinAliases: withIdentityAliases(STM32_NUCLEO_GPIO_PINS, {
      A0: 'PA0', '0': 'PA0',
      A1: 'PA1', '1': 'PA1',
      A2: 'PA4', '2': 'PA10',
      A3: 'PB0', '3': 'PB3',
      A4: 'PC1', '4': 'PB5',
      A5: 'PC0', '5': 'PB4',
      D2: 'PA10', D3: 'PB3', D4: 'PB5', D5: 'PB4',
      D6: 'PB10', '6': 'PB10',
      D8: 'PB0', '8': 'PB0',
      D9: 'PB1', '9': 'PB1',
      D10: 'PB6', '10': 'PB6',
      D11: 'PA7', '11': 'PA7',
      D12: 'PA6', '12': 'PA6',
      D13: 'PA5', '13': 'PA5',
      D14: 'PB9', D15: 'PB8',
      LED_BUILTIN: 'PC13',
      USER_LED: 'PC13',
    }),
  },
  stm32_bluepill: {
    maxFlashBytes: 65536,
    maxSramBytes: 20480,
    baseRuntimeBytes: 3120,
    baseSramBytes: 512,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'PC13',
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PB0', 'PB1', 'PB10', 'PB11', 'PC13'],
    gpioPins: STM32_BLUEPILL_GPIO_PINS,
    pinAliases: withIdentityAliases(STM32_BLUEPILL_GPIO_PINS, {
      A0: 'PA0', '0': 'PA0',
      A1: 'PA1', '1': 'PA1',
      A2: 'PA2', '2': 'PA2',
      A3: 'PA3', '3': 'PA3',
      A4: 'PA4', A5: 'PA5', A6: 'PA6', A7: 'PA7',
      '10': 'PB10', '11': 'PB11', '13': 'PC13',
      LED_BUILTIN: 'PC13',
    }),
  },
  rpi_pico: {
    maxFlashBytes: 2097152,
    maxSramBytes: 264192,
    baseRuntimeBytes: 5400,
    baseSramBytes: 1024,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'GP25',
    inputPins: ['GP2', 'GP3', 'GP4', 'GP26'],
    outputPins: ['GP14', 'GP15', 'GP16', 'GP17', 'GP25'],
    gpioPins: RPI_PICO_GPIO_PINS,
    pinAliases: withIdentityAliases(RPI_PICO_GPIO_PINS, {
      '0': 'GP0', '1': 'GP1', '2': 'GP2', '3': 'GP3', '4': 'GP4', '5': 'GP5',
      '6': 'GP6', '7': 'GP7', '8': 'GP8', '9': 'GP9', '10': 'GP10', '11': 'GP11',
      '12': 'GP12', '13': 'GP13', '14': 'GP14', '15': 'GP15', '16': 'GP16', '17': 'GP17',
      '18': 'GP18', '19': 'GP19', '20': 'GP20', '21': 'GP21', '22': 'GP22',
      '25': 'GP25', '26': 'GP26', '27': 'GP27', '28': 'GP28',
      A0: 'GP26', ADC0: 'GP26',
      A1: 'GP27', ADC1: 'GP27',
      A2: 'GP28', ADC2: 'GP28',
      LED_BUILTIN: 'GP25',
    }),
  },
  esp32_c3: {
    maxFlashBytes: 4194304,
    maxSramBytes: 409600,
    baseRuntimeBytes: 18400,
    baseSramBytes: 6400,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'GPIO8',
    inputPins: ['GPIO0', 'GPIO1', 'GPIO2', 'GPIO3'],
    outputPins: ['GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8'],
    gpioPins: ESP32_C3_GPIO_PINS,
    pinAliases: withIdentityAliases(ESP32_C3_GPIO_PINS, {
      '0': 'GPIO0', '1': 'GPIO1', '2': 'GPIO2', '3': 'GPIO3', '4': 'GPIO4',
      '5': 'GPIO5', '6': 'GPIO6', '7': 'GPIO7', '8': 'GPIO8', '9': 'GPIO9',
      '10': 'GPIO10', '20': 'GPIO20', '21': 'GPIO21',
      A0: 'GPIO0', A1: 'GPIO1', A2: 'GPIO2', A3: 'GPIO3',
      SDA: 'GPIO8', SCL: 'GPIO9', RX: 'GPIO20', TX: 'GPIO21',
      LED_BUILTIN: 'GPIO8',
    }),
  },
  esp32_c6: {
    maxFlashBytes: 8388608,
    maxSramBytes: 524288,
    baseRuntimeBytes: 21400,
    baseSramBytes: 7200,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'GPIO8',
    inputPins: ['GPIO0', 'GPIO1', 'GPIO2', 'GPIO3'],
    outputPins: ['GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8'],
    gpioPins: ESP32_C6_GPIO_PINS,
    pinAliases: withIdentityAliases(ESP32_C6_GPIO_PINS, {
      '0': 'GPIO0', '1': 'GPIO1', '2': 'GPIO2', '3': 'GPIO3', '4': 'GPIO4',
      '5': 'GPIO5', '6': 'GPIO6', '7': 'GPIO7', '8': 'GPIO8',
      '10': 'GPIO10', '11': 'GPIO11', '15': 'GPIO15', '16': 'GPIO16', '17': 'GPIO17',
      '18': 'GPIO18', '19': 'GPIO19', '20': 'GPIO20', '21': 'GPIO21', '22': 'GPIO22', '23': 'GPIO23',
      A0: 'GPIO0', A1: 'GPIO1', A2: 'GPIO2', A3: 'GPIO3',
      SDA: 'GPIO6', SCL: 'GPIO7', TX: 'GPIO16', RX: 'GPIO17',
      LED_BUILTIN: 'GPIO8', RGB_BUILTIN: 'GPIO8',
    }),
  },
  esp32_s2: {
    maxFlashBytes: 4194304,
    maxSramBytes: 327680,
    baseRuntimeBytes: 19600,
    baseSramBytes: 6800,
    adcMax: 8191,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'GPIO15',
    inputPins: ['GPIO1', 'GPIO2', 'GPIO3', 'GPIO4'],
    outputPins: ['GPIO5', 'GPIO7', 'GPIO9', 'GPIO11', 'GPIO15'],
    gpioPins: ESP32_S2_GPIO_PINS,
    pinAliases: withIdentityAliases(ESP32_S2_GPIO_PINS, {
      '1': 'GPIO1', '2': 'GPIO2', '3': 'GPIO3', '4': 'GPIO4', '5': 'GPIO5',
      '6': 'GPIO6', '7': 'GPIO7', '8': 'GPIO8', '9': 'GPIO9', '10': 'GPIO10',
      '11': 'GPIO11', '12': 'GPIO12', '13': 'GPIO13', '14': 'GPIO14', '15': 'GPIO15',
      '16': 'GPIO16', '17': 'GPIO17', '18': 'GPIO18', '33': 'GPIO33', '35': 'GPIO35',
      A0: 'GPIO1', A1: 'GPIO2', DAC1: 'GPIO17', DAC2: 'GPIO18', LED_BUILTIN: 'GPIO15',
    }),
  },
  esp32_cam: {
    maxFlashBytes: 4194304,
    maxSramBytes: 532480,
    baseRuntimeBytes: 22400,
    baseSramBytes: 8400,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'GPIO4',
    inputPins: ['GPIO12', 'GPIO13', 'GPIO14', 'GPIO15'],
    outputPins: ['GPIO2', 'GPIO4', 'GPIO16', 'GPIO1', 'GPIO4'],
    gpioPins: ESP32_CAM_GPIO_PINS,
    pinAliases: withIdentityAliases(ESP32_CAM_GPIO_PINS, {
      '0': 'GPIO0', '1': 'GPIO1', '2': 'GPIO2', '3': 'GPIO3', '4': 'GPIO4',
      '12': 'GPIO12', '13': 'GPIO13', '14': 'GPIO14', '15': 'GPIO15', '16': 'GPIO16',
      FLASH_LED: 'GPIO4', LED_BUILTIN: 'GPIO4', TX: 'GPIO1', RX: 'GPIO3',
    }),
  },
  esp8266_d1_mini: {
    maxFlashBytes: 4194304,
    maxSramBytes: 81920,
    baseRuntimeBytes: 14200,
    baseSramBytes: 3800,
    adcMax: 1023,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'D4',
    inputPins: ['D1', 'D2', 'D5', 'A0'],
    outputPins: ['D6', 'D7', 'D8', 'D0', 'D4'],
    gpioPins: ESP8266_D1_MINI_GPIO_PINS,
    pinAliases: withIdentityAliases(ESP8266_D1_MINI_GPIO_PINS, {
      '16': 'D0', '5': 'D1', '4': 'D2', '0': 'D3', '2': 'D4',
      '14': 'D5', '12': 'D6', '13': 'D7', '15': 'D8',
      SCL: 'D1', SDA: 'D2', LED_BUILTIN: 'D4',
    }),
  },
  arduino_pro_mini: {
    maxFlashBytes: 30720,
    maxSramBytes: 2048,
    baseRuntimeBytes: 1120,
    baseSramBytes: 184,
    adcMax: 1023,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    ledPin: 'D13',
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D6', 'D9', 'D10', 'D11', 'D13'],
    gpioPins: NANO_GPIO_PINS,
    pinAliases: withIdentityAliases(NANO_GPIO_PINS, {
      '0': 'RX0', '1': 'TX1', '2': 'D2', '3': 'D3', '4': 'D4', '5': 'D5',
      '6': 'D6', '7': 'D7', '8': 'D8', '9': 'D9', '10': 'D10', '11': 'D11', '12': 'D12', '13': 'D13',
      '14': 'A0', '15': 'A1', '16': 'A2', '17': 'A3', '18': 'A4', '19': 'A5',
      SDA: 'A4', SCL: 'A5', LED_BUILTIN: 'D13',
    }),
  },
  arduino_leonardo: {
    maxFlashBytes: 28672,
    maxSramBytes: 2560,
    baseRuntimeBytes: 3480,
    baseSramBytes: 260,
    adcMax: 1023,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    ledPin: 'D13',
    inputPins: ['D2', 'D3', 'D4', 'D5'],
    outputPins: ['D6', 'D9', 'D10', 'D11', 'D13'],
    gpioPins: ARDUINO_LEONARDO_GPIO_PINS,
    pinAliases: withIdentityAliases(ARDUINO_LEONARDO_GPIO_PINS, {
      '0': 'D0', '1': 'D1', '2': 'D2', '3': 'D3', '4': 'D4', '5': 'D5',
      '6': 'D6', '7': 'D7', '8': 'D8', '9': 'D9', '10': 'D10', '11': 'D11', '12': 'D12', '13': 'D13',
      '18': 'A0', '19': 'A1', '20': 'A2', '21': 'A3', '22': 'A4', '23': 'A5',
      SDA: 'D2', SCL: 'D3', LED_BUILTIN: 'D13',
    }),
  },
  arduino_micro: {
    maxFlashBytes: 28672,
    maxSramBytes: 2560,
    baseRuntimeBytes: 3480,
    baseSramBytes: 260,
    adcMax: 1023,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    ledPin: 'D13',
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D5', 'D6', 'D9', 'D10', 'D13'],
    gpioPins: ARDUINO_MICRO_GPIO_PINS,
    pinAliases: withIdentityAliases(ARDUINO_MICRO_GPIO_PINS, {
      '0': 'RX0', '1': 'TX1', '2': 'D2', '3': 'D3', '4': 'D4', '5': 'D5',
      '6': 'D6', '7': 'D7', '8': 'D8', '9': 'D9', '10': 'D10', '11': 'D11', '12': 'D12', '13': 'D13',
      SDA: 'D2', SCL: 'D3', LED_BUILTIN: 'D13',
    }),
  },
  arduino_uno_r4: {
    maxFlashBytes: 262144,
    maxSramBytes: 32768,
    baseRuntimeBytes: 8400,
    baseSramBytes: 1280,
    adcMax: 4095,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    ledPin: 'D13',
    inputPins: ['D2', 'D3', 'D4', 'A0'],
    outputPins: ['D6', 'D9', 'D10', 'D11', 'D13'],
    gpioPins: UNO_GPIO_PINS,
    pinAliases: withIdentityAliases(UNO_GPIO_PINS, {
      '0': 'D0', '1': 'D1', '2': 'D2', '3': 'D3', '4': 'D4', '5': 'D5',
      '6': 'D6', '7': 'D7', '8': 'D8', '9': 'D9', '10': 'D10', '11': 'D11', '12': 'D12', '13': 'D13',
      '14': 'A0', '15': 'A1', '16': 'A2', '17': 'A3', '18': 'A4', '19': 'A5',
      SDA: 'A4', SCL: 'A5', DAC: 'A0', LED_BUILTIN: 'D13',
    }),
  },
  arduino_due: {
    maxFlashBytes: 524288,
    maxSramBytes: 98304,
    baseRuntimeBytes: 9200,
    baseSramBytes: 1600,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'D13',
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D8', 'D9', 'D10', 'DAC0', 'D13'],
    gpioPins: ARDUINO_DUE_GPIO_PINS,
    pinAliases: withIdentityAliases(ARDUINO_DUE_GPIO_PINS, {
      '0': 'D0', '1': 'D1', '2': 'D2', '3': 'D3', '4': 'D4', '5': 'D5',
      '6': 'D6', '7': 'D7', '8': 'D8', '9': 'D9', '10': 'D10', '11': 'D11', '12': 'D12', '13': 'D13',
      '22': 'D22', '24': 'D24', '26': 'D26', '28': 'D28',
      LED_BUILTIN: 'D13',
    }),
  },
  arduino_nano_esp32: {
    maxFlashBytes: 16777216,
    maxSramBytes: 524288,
    baseRuntimeBytes: 21000,
    baseSramBytes: 7200,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'D13',
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D5', 'D6', 'D9', 'D10', 'D13'],
    gpioPins: ARDUINO_NANO_ESP32_GPIO_PINS,
    pinAliases: withIdentityAliases(ARDUINO_NANO_ESP32_GPIO_PINS, {
      '2': 'D2', '3': 'D3', '4': 'D4', '5': 'D5', '6': 'D6', '7': 'D7',
      '8': 'D8', '9': 'D9', '10': 'D10', '11': 'D11', '12': 'D12', '13': 'D13',
      SDA: 'A4', SCL: 'A5', LED_BUILTIN: 'D13',
    }),
  },
  stm32_blackpill: {
    maxFlashBytes: 524288,
    maxSramBytes: 131072,
    baseRuntimeBytes: 4200,
    baseSramBytes: 640,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'PC13',
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PB0', 'PB1', 'PB6', 'PB7', 'PC13'],
    gpioPins: STM32_BLACKPILL_GPIO_PINS,
    pinAliases: withIdentityAliases(STM32_BLACKPILL_GPIO_PINS, {
      A0: 'PA0', A1: 'PA1', A2: 'PA2', A3: 'PA3', A4: 'PA4', A5: 'PA5', A6: 'PA6', A7: 'PA7',
      SCL: 'PB6', SDA: 'PB7', LED_BUILTIN: 'PC13',
    }),
  },
  stm32_nucleo_g431: {
    maxFlashBytes: 131072,
    maxSramBytes: 32768,
    baseRuntimeBytes: 3900,
    baseSramBytes: 580,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'PB8',
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PA8', 'PA9', 'PB0', 'PB6', 'PB8'],
    gpioPins: STM32_NUCLEO_G431_GPIO_PINS,
    pinAliases: withIdentityAliases(STM32_NUCLEO_G431_GPIO_PINS, {
      A0: 'PA0', A1: 'PA1', A2: 'PA3', A3: 'PA4', A4: 'PA5', A5: 'PA6',
      LD2: 'PB8', LED_BUILTIN: 'PB8',
    }),
  },
  stm32_discovery: {
    maxFlashBytes: 1048576,
    maxSramBytes: 196608,
    baseRuntimeBytes: 5600,
    baseSramBytes: 1024,
    adcMax: 4095,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'PD12',
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PD12', 'PD13', 'PD14', 'PD15', 'PD12'],
    gpioPins: STM32_DISCOVERY_GPIO_PINS,
    pinAliases: withIdentityAliases(STM32_DISCOVERY_GPIO_PINS, {
      USER_BTN: 'PA0', LED4: 'PD12', LED3: 'PD13', LED5: 'PD14', LED6: 'PD15',
      LED_BUILTIN: 'PD12',
    }),
  },
  stm32_nucleo_h7: {
    maxFlashBytes: 2097152,
    maxSramBytes: 1048576,
    baseRuntimeBytes: 6800,
    baseSramBytes: 1400,
    adcMax: 65535,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    ledPin: 'PB0',
    inputPins: ['PC13', 'PA0', 'PA3', 'PC0'],
    outputPins: ['PB0', 'PB7', 'PB14', 'PE9', 'PB0'],
    gpioPins: STM32_NUCLEO_H7_GPIO_PINS,
    pinAliases: withIdentityAliases(STM32_NUCLEO_H7_GPIO_PINS, {
      LD1: 'PB0', LD2: 'PB7', LD3: 'PB14', USER_BTN: 'PC13', LED_BUILTIN: 'PB0',
    }),
  },
};

export function resolveMcuPinAlias(rawPin: string | number, boardType: McuBoardType): string | null {
  const profile = BOARD_PROFILES[boardType];
  const key = String(rawPin).trim().toUpperCase();
  return profile.pinAliases[key] ?? null;
}

export const MCU_SKETCH_PRESETS: Record<McuBoardType, McuSketchPreset[]> = {
  mcu_arduino: [
    {
      id: 'blink_serial',
      label: 'Blink & Serial Monitor (ATmega328P)',
      description: 'Toggles D8 + onboard LED D13 every 500ms with Serial telemetry',
      filename: 'arduino_blink.ino',
      code: `// Arduino Uno (ATmega328P) — Blink + Serial Heartbeat
#define RELAY_OUT D8

void setup() {
  Serial.begin(115200);
  pinMode(RELAY_OUT, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("ATmega328P Boot OK");
}

void loop() {
  digitalWrite(RELAY_OUT, HIGH);
  digitalWrite(LED_BUILTIN, HIGH);
  Serial.println("OUT D8 = HIGH (5.0V)");
  delay(500);

  digitalWrite(RELAY_OUT, LOW);
  digitalWrite(LED_BUILTIN, LOW);
  Serial.println("OUT D8 = LOW (0.0V)");
  delay(500);
}`,
    },
    {
      id: 'button_latch',
      label: 'Start/Stop Button Latch',
      description: 'D2 starts & latches D8 + D13; D3 resets; D4 mirrors to D9',
      filename: 'arduino_latch.ino',
      code: `// Start / Stop Industrial Latch on ATmega328P
bool latched = false;

void setup() {
  Serial.begin(9600);
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D4, INPUT);
  pinMode(D8, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  if (digitalRead(D3) == HIGH) {
    if (latched) Serial.println("STOP -> Latch Reset");
    latched = false;
  } else if (digitalRead(D2) == HIGH) {
    if (!latched) Serial.println("START -> Latch Engaged");
    latched = true;
  }

  digitalWrite(D8, latched);
  digitalWrite(D13, latched);
  digitalWrite(D9, digitalRead(D4));
}`,
    },
    {
      id: 'pwm_dimmer',
      label: 'PWM LED Ramp & Sequencer',
      description: 'Smoothly ramps D9 PWM duty cycle and drives D10 threshold',
      filename: 'arduino_pwm_ramp.ino',
      code: `// PWM Output Ramp on D9 + Status LED D13
int duty = 0;
int step = 15;

void setup() {
  Serial.begin(115200);
  pinMode(D9, OUTPUT);
  pinMode(D10, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  analogWrite(D9, duty);
  digitalWrite(D10, duty > 128);
  digitalWrite(D13, duty > 128);
  Serial.print("PWM Duty = ");
  Serial.println(duty);

  duty += step;
  if (duty >= 255 || duty <= 0) {
    step = -step;
  }
  delay(100);
}`,
    },
  ],
  esp32_devkit: [
    {
      id: 'esp_blink_relay',
      label: 'ESP32 Dual-Relay Sequencer',
      description: 'Alternates GPIO12 & GPIO18 relays and flashes onboard GPIO2 LED',
      filename: 'esp32_sequencer.ino',
      code: `// ESP32-WROOM-32 — Dual Channel Relay Sequencer
#include <Arduino.h>

void setup() {
  Serial.begin(115200);
  pinMode(GPIO4, INPUT);
  pinMode(GPIO12, OUTPUT);
  pinMode(GPIO18, OUTPUT);
  pinMode(GPIO2, OUTPUT);
  Serial.println("ESP32 LX6 Ready @ 240MHz");
}

void loop() {
  if (digitalRead(GPIO4) == HIGH) {
    digitalWrite(GPIO12, HIGH);
    digitalWrite(GPIO18, LOW);
    digitalWrite(GPIO2, HIGH);
    Serial.println("GPIO4 Active -> CH1 ON");
    delay(400);

    digitalWrite(GPIO12, LOW);
    digitalWrite(GPIO18, HIGH);
    digitalWrite(GPIO2, LOW);
    Serial.println("GPIO4 Active -> CH2 ON");
    delay(400);
  } else {
    digitalWrite(GPIO12, HIGH);
    digitalWrite(GPIO18, LOW);
    digitalWrite(GPIO2, HIGH);
    delay(500);
    digitalWrite(GPIO12, LOW);
    digitalWrite(GPIO2, LOW);
    delay(500);
  }
}`,
    },
    {
      id: 'esp_sensor_interlock',
      label: 'ESP32 Sensor & Timeout Interlock',
      description: 'Reads GPIO4/GPIO5 inputs and engages GPIO12 + GPIO19 alarm',
      filename: 'esp32_interlock.ino',
      code: `// ESP32 Industrial Sensor Interlock with millis()
unsigned long lastLog = 0;

void setup() {
  Serial.begin(115200);
  pinMode(GPIO4, INPUT);
  pinMode(GPIO5, INPUT);
  pinMode(GPIO12, OUTPUT);
  pinMode(GPIO18, OUTPUT);
  pinMode(GPIO19, OUTPUT);
  pinMode(GPIO2, OUTPUT);
}

void loop() {
  int startIn = digitalRead(GPIO4);
  int faultIn = digitalRead(GPIO5);

  if (faultIn == HIGH) {
    digitalWrite(GPIO12, LOW);
    digitalWrite(GPIO18, LOW);
    digitalWrite(GPIO19, HIGH);
    digitalWrite(GPIO2, HIGH);
  } else {
    digitalWrite(GPIO19, LOW);
    digitalWrite(GPIO12, startIn);
    digitalWrite(GPIO18, startIn);
    digitalWrite(GPIO2, startIn);
  }

  if (millis() - lastLog >= 1000) {
    lastLog = millis();
    Serial.print("Start=");
    Serial.print(startIn);
    Serial.print(" Fault=");
    Serial.println(faultIn);
  }
}`,
    },
  ],
  stm32_nucleo: [
    {
      id: 'stm32_blink_ctrl',
      label: 'STM32F4 Nucleo Control Loop',
      description: 'Monitors PA0–PA1 and sequences PB0/PB1 + PC13 USER LED',
      filename: 'stm32_control.cpp',
      code: `// STM32F4 Nucleo — Deterministic I/O & LED Sequence
void setup() {
  Serial.begin(115200);
  pinMode(PA0, INPUT);
  pinMode(PA1, INPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PB1, OUTPUT);
  pinMode(PC13, OUTPUT);
  Serial.println("STM32F4 Cortex-M4F Initialized");
}

void loop() {
  if (digitalRead(PA1) == HIGH) {
    digitalWrite(PB0, LOW);
    digitalWrite(PB1, HIGH);
    digitalWrite(PC13, HIGH);
    Serial.println("PA1 Override -> PB1 HIGH");
    delay(250);
  } else {
    bool req = digitalRead(PA0);
    digitalWrite(PB0, req);
    digitalWrite(PB1, LOW);
    digitalWrite(PC13, !digitalRead(PC13));
    delay(400);
  }
}`,
    },
    {
      id: 'stm32_adc_pwm',
      label: 'STM32 12-bit ADC to PWM Drive',
      description: 'Maps PA0 12-bit ADC reading (0..4095) onto PB0 PWM output',
      filename: 'stm32_adc_pwm.cpp',
      code: `// STM32F4 12-bit ADC -> 8-bit PWM Converter
void setup() {
  Serial.begin(115200);
  pinMode(PA0, INPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PC13, OUTPUT);
}

void loop() {
  int rawAdc = analogRead(PA0);
  int pwm = map(rawAdc, 0, 4095, 0, 255);
  analogWrite(PB0, pwm);
  digitalWrite(PC13, pwm > 120);
  Serial.print("ADC=");
  Serial.print(rawAdc);
  Serial.print(" -> PWM=");
  Serial.println(pwm);
  delay(200);
}`,
    },
  ],
  esp8266_nodemcu: [
    {
      id: 'esp8266_relay_blink',
      label: 'ESP8266 NodeMCU Relay & D4 Blink',
      description: 'Drives D6/D7 relay outputs from D1/D2 inputs and blinks ESP-12E D4 LED',
      filename: 'esp8266_nodemcu.ino',
      code: `// ESP8266 NodeMCU (ESP-12E) — Relay & Telemetry Loop
#define BTN_IN D1
#define RELAY_A D6

void setup() {
  Serial.begin(115200);
  pinMode(BTN_IN, INPUT);
  pinMode(D2, INPUT);
  pinMode(RELAY_A, OUTPUT);
  pinMode(D7, OUTPUT);
  pinMode(D4, OUTPUT);
  Serial.println("ESP8266 L106 Boot OK @ 80MHz");
}

void loop() {
  if (digitalRead(BTN_IN) == HIGH) {
    digitalWrite(RELAY_A, HIGH);
    digitalWrite(D7, digitalRead(D2));
    digitalWrite(D4, HIGH);
    Serial.println("ESP8266 D6 ACTIVE");
    delay(300);
  } else {
    digitalWrite(RELAY_A, LOW);
    digitalWrite(D7, LOW);
    digitalWrite(D4, !digitalRead(D4));
    delay(500);
  }
}`,
    },
    {
      id: 'esp8266_adc_pwm',
      label: 'ESP8266 A0 Analog to D6 PWM',
      description: 'Scales 10-bit A0 ADC reading into D6 PWM drive',
      filename: 'esp8266_adc_pwm.ino',
      code: `// ESP8266 10-bit ADC (A0) -> PWM (D6)
void setup() {
  Serial.begin(115200);
  pinMode(A0, INPUT);
  pinMode(D6, OUTPUT);
  pinMode(D4, OUTPUT);
}

void loop() {
  int raw = analogRead(A0);
  int duty = map(raw, 0, 1023, 0, 255);
  analogWrite(D6, duty);
  digitalWrite(D4, duty > 128);
  Serial.print("A0=");
  Serial.println(raw);
  delay(200);
}`,
    },
  ],
  esp32_s3: [
    {
      id: 'esp32_s3_dual_ctrl',
      label: 'ESP32-S3 Dual-Core Sequencer',
      description: 'Reads GPIO1/GPIO2 and drives GPIO10/GPIO11 + GPIO48 RGB indicator',
      filename: 'esp32_s3_ctrl.ino',
      code: `// ESP32-S3-DevKitC-1 — Xtensa LX7 Sequencer
void setup() {
  Serial.begin(115200);
  pinMode(GPIO1, INPUT);
  pinMode(GPIO2, INPUT);
  pinMode(GPIO10, OUTPUT);
  pinMode(GPIO11, OUTPUT);
  pinMode(GPIO48, OUTPUT);
  Serial.println("ESP32-S3 LX7 Ready @ 240MHz");
}

void loop() {
  bool run = digitalRead(GPIO1);
  bool aux = digitalRead(GPIO2);
  digitalWrite(GPIO10, run);
  digitalWrite(GPIO11, run && aux);
  digitalWrite(GPIO48, run || aux);
  delay(250);
}`,
    },
    {
      id: 'esp32_s3_pwm',
      label: 'ESP32-S3 12-bit ADC & LEDC PWM',
      description: 'Reads GPIO4 12-bit ADC and drives GPIO12 PWM output',
      filename: 'esp32_s3_pwm.ino',
      code: `// ESP32-S3 12-bit ADC -> LEDC PWM
void setup() {
  Serial.begin(115200);
  pinMode(GPIO4, INPUT);
  pinMode(GPIO12, OUTPUT);
  pinMode(GPIO48, OUTPUT);
}

void loop() {
  int val = analogRead(GPIO4);
  int pwm = map(val, 0, 4095, 0, 255);
  ledcWrite(GPIO12, pwm);
  digitalWrite(GPIO48, pwm > 128);
  delay(150);
}`,
    },
  ],
  arduino_nano: [
    {
      id: 'nano_blink_relay',
      label: 'Arduino Nano Relay & D13 Blink',
      description: 'Reads D2/D3 and sequences D6/D9 + onboard D13 LED',
      filename: 'arduino_nano.ino',
      code: `// Arduino Nano V3 (ATmega328P) — Compact Relay Controller
void setup() {
  Serial.begin(115200);
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D6, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("Arduino Nano V3 Ready");
}

void loop() {
  if (digitalRead(D2) == HIGH) {
    digitalWrite(D6, HIGH);
    digitalWrite(D9, digitalRead(D3));
    digitalWrite(LED_BUILTIN, HIGH);
  } else {
    digitalWrite(D6, LOW);
    digitalWrite(D9, LOW);
    digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));
  }
  delay(350);
}`,
    },
    {
      id: 'nano_pwm_ramp',
      label: 'Arduino Nano A0 ADC to D9 PWM',
      description: 'Reads A0 analog voltage and outputs D9 PWM',
      filename: 'nano_adc_pwm.ino',
      code: `// Arduino Nano A0 -> D9 PWM
void setup() {
  Serial.begin(9600);
  pinMode(A0, INPUT);
  pinMode(D9, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  int adc = analogRead(A0);
  int pwm = map(adc, 0, 1023, 0, 255);
  analogWrite(D9, pwm);
  digitalWrite(D13, pwm > 128);
  delay(150);
}`,
    },
  ],
  arduino_mega: [
    {
      id: 'mega_sequencer',
      label: 'Arduino Mega 2560 Multi-Zone Sequencer',
      description: 'Coordinates D2/D3/D22 inputs across D8/D9/D44/D46 + D13 LED',
      filename: 'mega2560_seq.ino',
      code: `// Arduino Mega 2560 (ATmega2560) — Multi-Channel Sequencer
void setup() {
  Serial.begin(115200);
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D22, INPUT);
  pinMode(D8, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(D44, OUTPUT);
  pinMode(D13, OUTPUT);
  Serial.println("ATmega2560 Boot OK");
}

void loop() {
  digitalWrite(D8, digitalRead(D2));
  digitalWrite(D9, digitalRead(D3));
  digitalWrite(D44, digitalRead(D22));
  digitalWrite(D13, digitalRead(D2) || digitalRead(D22));
  delay(200);
}`,
    },
    {
      id: 'mega_pwm_drive',
      label: 'Arduino Mega A0 Analog to D46 PWM',
      description: 'Reads A0 10-bit ADC and drives D46 PWM output',
      filename: 'mega2560_pwm.ino',
      code: `// Arduino Mega 2560 A0 -> D46 PWM
void setup() {
  Serial.begin(115200);
  pinMode(A0, INPUT);
  pinMode(D46, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  int v = analogRead(A0);
  int p = map(v, 0, 1023, 0, 255);
  analogWrite(D46, p);
  digitalWrite(D13, p > 128);
  delay(150);
}`,
    },
  ],
  atmega8: [
    {
      id: 'atmega8_avr_io',
      label: 'ATmega8A Bare-Chip Port B/D Control',
      description: 'Reads PD2/PD3/PD4 and drives PB0/PB1/PB2 + PB5 indicator',
      filename: 'atmega8_main.c',
      code: `// ATmega8A (28-Pin DIP AVR @ 16MHz) — Port Control
void setup() {
  Serial.begin(9600);
  pinMode(PD2, INPUT);
  pinMode(PD3, INPUT);
  pinMode(PD4, INPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PB1, OUTPUT);
  pinMode(PB2, OUTPUT);
  pinMode(PB5, OUTPUT);
  Serial.println("ATmega8A Ready");
}

void loop() {
  bool in0 = digitalRead(PD2);
  bool in1 = digitalRead(PD3);
  digitalWrite(PB0, in0);
  digitalWrite(PB1, in1);
  digitalWrite(PB2, in0 && !digitalRead(PD4));
  digitalWrite(PB5, in0 || in1);
  delay(100);
}`,
    },
    {
      id: 'atmega8_oc1a_pwm',
      label: 'ATmega8A PC0 ADC to PB1 (OC1A) PWM',
      description: 'Reads PC0 (ADC0) and modulates PB1 (OC1A) PWM output',
      filename: 'atmega8_pwm.c',
      code: `// ATmega8A ADC0 (PC0) -> OC1A PWM (PB1)
void setup() {
  Serial.begin(9600);
  pinMode(PC0, INPUT);
  pinMode(PB1, OUTPUT);
  pinMode(PB5, OUTPUT);
}

void loop() {
  int raw = analogRead(PC0);
  int duty = map(raw, 0, 1023, 0, 255);
  analogWrite(PB1, duty);
  digitalWrite(PB5, duty > 128);
  delay(150);
}`,
    },
  ],
  atmega32: [
    {
      id: 'atmega32_avr_io',
      label: 'ATmega32A 40-Pin Industrial I/O',
      description: 'Reads PA0/PA1/PD2/PD3 and sequences PB0/PB1/PC0/PC1 + PD7',
      filename: 'atmega32_main.c',
      code: `// ATmega32A (40-Pin DIP AVR @ 16MHz) — Port I/O Sequencer
void setup() {
  Serial.begin(9600);
  pinMode(PA0, INPUT);
  pinMode(PA1, INPUT);
  pinMode(PD2, INPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PB1, OUTPUT);
  pinMode(PC0, OUTPUT);
  pinMode(PD7, OUTPUT);
  Serial.println("ATmega32A Ready");
}

void loop() {
  bool a0 = digitalRead(PA0);
  bool a1 = digitalRead(PA1);
  digitalWrite(PB0, a0);
  digitalWrite(PB1, a1);
  digitalWrite(PC0, a0 && digitalRead(PD2));
  digitalWrite(PD7, a0 || a1);
  delay(100);
}`,
    },
    {
      id: 'atmega32_adc_pwm',
      label: 'ATmega32A PA0 ADC to PD7 (OC2) PWM',
      description: 'Maps PA0 10-bit ADC value to PD7 PWM output',
      filename: 'atmega32_pwm.c',
      code: `// ATmega32A ADC0 (PA0) -> OC2 PWM (PD7)
void setup() {
  Serial.begin(9600);
  pinMode(PA0, INPUT);
  pinMode(PD7, OUTPUT);
  pinMode(PB0, OUTPUT);
}

void loop() {
  int raw = analogRead(PA0);
  int duty = map(raw, 0, 1023, 0, 255);
  analogWrite(PD7, duty);
  digitalWrite(PB0, duty > 128);
  delay(150);
}`,
    },
  ],
  rpi_pico: [
    {
      id: 'pico_gpio_ctrl',
      label: 'Raspberry Pi Pico RP2040 I/O Loop',
      description: 'Reads GP2/GP3/GP4 and drives GP14/GP15/GP16 + GP25 LED',
      filename: 'pico_rp2040.cpp',
      code: `// Raspberry Pi Pico (RP2040 @ 133MHz) — GPIO Sequencer
void setup() {
  Serial.begin(115200);
  pinMode(GP2, INPUT);
  pinMode(GP3, INPUT);
  pinMode(GP4, INPUT);
  pinMode(GP14, OUTPUT);
  pinMode(GP15, OUTPUT);
  pinMode(GP16, OUTPUT);
  pinMode(GP25, OUTPUT);
  Serial.println("RP2040 Cortex-M0+ Ready");
}

void loop() {
  bool g2 = digitalRead(GP2);
  bool g3 = digitalRead(GP3);
  digitalWrite(GP14, g2);
  digitalWrite(GP15, g3);
  digitalWrite(GP16, g2 && !digitalRead(GP4));
  digitalWrite(GP25, g2 || g3);
  delay(200);
}`,
    },
    {
      id: 'pico_adc_pwm',
      label: 'RP2040 GP26 (ADC0) to GP14 PWM',
      description: 'Scales 12-bit GP26 ADC reading onto GP14 PWM output',
      filename: 'pico_adc_pwm.cpp',
      code: `// Raspberry Pi Pico GP26 (ADC0) -> GP14 PWM
void setup() {
  Serial.begin(115200);
  pinMode(GP26, INPUT);
  pinMode(GP14, OUTPUT);
  pinMode(GP25, OUTPUT);
}

void loop() {
  int adc = analogRead(GP26);
  int pwm = map(adc, 0, 4095, 0, 255);
  analogWrite(GP14, pwm);
  digitalWrite(GP25, pwm > 128);
  delay(150);
}`,
    },
  ],
  stm32_bluepill: [
    {
      id: 'bluepill_ctrl',
      label: 'STM32F103C8T6 Blue Pill Control',
      description: 'Reads PA0/PA1/PA2 and drives PB0/PB1/PB10 + PC13 LED',
      filename: 'bluepill_ctrl.cpp',
      code: `// STM32F103C8T6 Blue Pill (ARM Cortex-M3 @ 72MHz)
void setup() {
  Serial.begin(115200);
  pinMode(PA0, INPUT);
  pinMode(PA1, INPUT);
  pinMode(PA2, INPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PB1, OUTPUT);
  pinMode(PB10, OUTPUT);
  pinMode(PC13, OUTPUT);
  Serial.println("STM32F103C8T6 Ready");
}

void loop() {
  bool p0 = digitalRead(PA0);
  bool p1 = digitalRead(PA1);
  digitalWrite(PB0, p0);
  digitalWrite(PB1, p1);
  digitalWrite(PB10, p0 && !digitalRead(PA2));
  digitalWrite(PC13, p0 || p1);
  delay(200);
}`,
    },
    {
      id: 'bluepill_adc_pwm',
      label: 'Blue Pill PA0 12-bit ADC to PB0 PWM',
      description: 'Maps PA0 12-bit ADC onto PB0 PWM output',
      filename: 'bluepill_pwm.cpp',
      code: `// STM32F103C8T6 PA0 ADC -> PB0 PWM
void setup() {
  Serial.begin(115200);
  pinMode(PA0, INPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PC13, OUTPUT);
}

void loop() {
  int raw = analogRead(PA0);
  int pwm = map(raw, 0, 4095, 0, 255);
  analogWrite(PB0, pwm);
  digitalWrite(PC13, pwm > 128);
  delay(150);
}`,
    },
  ],
  esp32_c3: [
    {
      id: 'esp32c3_blink',
      label: 'ESP32-C3 RISC-V GPIO Sequencer',
      description: 'Reads GPIO0/GPIO1 and drives GPIO4/GPIO5/GPIO8 status LED',
      filename: 'esp32_c3_ctrl.ino',
      code: `// ESP32-C3 SuperMini (RISC-V RV32IMC @ 160MHz)
void setup() {
  Serial.begin(115200);
  pinMode(GPIO0, INPUT);
  pinMode(GPIO1, INPUT);
  pinMode(GPIO4, OUTPUT);
  pinMode(GPIO5, OUTPUT);
  pinMode(GPIO8, OUTPUT);
  Serial.println("ESP32-C3 RISC-V Ready");
}

void loop() {
  bool in0 = digitalRead(GPIO0);
  bool in1 = digitalRead(GPIO1);
  digitalWrite(GPIO4, in0);
  digitalWrite(GPIO5, in1);
  digitalWrite(GPIO8, in0 || in1);
  delay(150);
}`,
    },
  ],
  esp32_c6: [
    {
      id: 'esp32c6_ctrl',
      label: 'ESP32-C6 Wi-Fi 6 / Thread Controller',
      description: 'Reads GPIO0/GPIO1 and drives GPIO4/GPIO5/GPIO8',
      filename: 'esp32_c6_ctrl.ino',
      code: `// ESP32-C6 DevKitC-1 (RISC-V Wi-Fi 6 + Zigbee)
void setup() {
  Serial.begin(115200);
  pinMode(GPIO0, INPUT);
  pinMode(GPIO1, INPUT);
  pinMode(GPIO4, OUTPUT);
  pinMode(GPIO5, OUTPUT);
  pinMode(GPIO8, OUTPUT);
}

void loop() {
  digitalWrite(GPIO4, digitalRead(GPIO0));
  digitalWrite(GPIO5, digitalRead(GPIO1));
  digitalWrite(GPIO8, digitalRead(GPIO0) || digitalRead(GPIO1));
  delay(150);
}`,
    },
  ],
  esp32_s2: [
    {
      id: 'esp32s2_ctrl',
      label: 'ESP32-S2 Mini USB-OTG Controller',
      description: 'Reads GPIO1/GPIO2 and drives GPIO5/GPIO7/GPIO15 LED',
      filename: 'esp32_s2_ctrl.ino',
      code: `// ESP32-S2 Mini (Xtensa LX7 @ 240MHz)
void setup() {
  Serial.begin(115200);
  pinMode(GPIO1, INPUT);
  pinMode(GPIO2, INPUT);
  pinMode(GPIO5, OUTPUT);
  pinMode(GPIO7, OUTPUT);
  pinMode(GPIO15, OUTPUT);
}

void loop() {
  digitalWrite(GPIO5, digitalRead(GPIO1));
  digitalWrite(GPIO7, digitalRead(GPIO2));
  digitalWrite(GPIO15, digitalRead(GPIO1) || digitalRead(GPIO2));
  delay(150);
}`,
    },
  ],
  esp32_cam: [
    {
      id: 'esp32cam_flash',
      label: 'ESP32-CAM Trigger & Flash LED',
      description: 'Triggers GPIO4 high-power flash LED from GPIO12/GPIO13',
      filename: 'esp32_cam_trigger.ino',
      code: `// ESP32-CAM AI-Thinker Trigger Flash
void setup() {
  Serial.begin(115200);
  pinMode(GPIO12, INPUT);
  pinMode(GPIO13, INPUT);
  pinMode(GPIO2, OUTPUT);
  pinMode(GPIO4, OUTPUT);
}

void loop() {
  bool cap = digitalRead(GPIO12);
  digitalWrite(GPIO4, cap);
  digitalWrite(GPIO2, digitalRead(GPIO13));
  delay(150);
}`,
    },
  ],
  esp8266_d1_mini: [
    {
      id: 'd1mini_ctrl',
      label: 'Wemos D1 Mini Relay Controller',
      description: 'Reads D1/D2 and drives D6/D7 + D4 LED',
      filename: 'd1_mini_ctrl.ino',
      code: `// Wemos D1 Mini (ESP8266EX @ 80MHz)
void setup() {
  Serial.begin(115200);
  pinMode(D1, INPUT);
  pinMode(D2, INPUT);
  pinMode(D6, OUTPUT);
  pinMode(D7, OUTPUT);
  pinMode(D4, OUTPUT);
}

void loop() {
  digitalWrite(D6, digitalRead(D1));
  digitalWrite(D7, digitalRead(D2));
  digitalWrite(D4, digitalRead(D1) || digitalRead(D2));
  delay(150);
}`,
    },
  ],
  arduino_pro_mini: [
    {
      id: 'promini_ctrl',
      label: 'Pro Mini Compact Sequencer',
      description: 'Mirrors D2/D3 onto D6/D9 and D13 LED',
      filename: 'pro_mini_ctrl.ino',
      code: `// Arduino Pro Mini 5V (ATmega328P)
void setup() {
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D6, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  digitalWrite(D6, digitalRead(D2));
  digitalWrite(D9, digitalRead(D3));
  digitalWrite(D13, digitalRead(D2) || digitalRead(D3));
  delay(150);
}`,
    },
  ],
  arduino_leonardo: [
    {
      id: 'leonardo_hid',
      label: 'Arduino Leonardo HID & Actuator',
      description: 'Reads D2/D3 and drives D6/D9/D13 LED',
      filename: 'leonardo_hid.ino',
      code: `// Arduino Leonardo (ATmega32U4 Native USB)
void setup() {
  Serial.begin(115200);
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D6, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  digitalWrite(D6, digitalRead(D2));
  digitalWrite(D9, digitalRead(D3));
  digitalWrite(D13, digitalRead(D2) || digitalRead(D3));
  delay(150);
}`,
    },
  ],
  arduino_micro: [
    {
      id: 'micro_ctrl',
      label: 'Arduino Micro Compact USB Controller',
      description: 'Reads D2/D3 and drives D5/D6/D13 LED',
      filename: 'arduino_micro.ino',
      code: `// Arduino Micro (ATmega32U4)
void setup() {
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D5, OUTPUT);
  pinMode(D6, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  digitalWrite(D5, digitalRead(D2));
  digitalWrite(D6, digitalRead(D3));
  digitalWrite(D13, digitalRead(D2) || digitalRead(D3));
  delay(150);
}`,
    },
  ],
  arduino_uno_r4: [
    {
      id: 'unor4_ctrl',
      label: 'Arduino Uno R4 WiFi (RA4M1 Cortex-M4)',
      description: 'Drives D6/D9/D13 from D2/D3 with 48MHz 32-bit MCU',
      filename: 'uno_r4_wifi.ino',
      code: `// Arduino Uno R4 WiFi (Renesas RA4M1 Cortex-M4)
void setup() {
  Serial.begin(115200);
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D6, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  digitalWrite(D6, digitalRead(D2));
  digitalWrite(D9, digitalRead(D3));
  digitalWrite(D13, digitalRead(D2) || digitalRead(D3));
  delay(150);
}`,
    },
  ],
  arduino_due: [
    {
      id: 'due_ctrl',
      label: 'Arduino Due (SAM3X8E 32-bit)',
      description: 'Reads D2/D3 and drives D8/D9/D13 @ 3.3V',
      filename: 'arduino_due.ino',
      code: `// Arduino Due (AT91SAM3X8E Cortex-M3 @ 84MHz)
void setup() {
  Serial.begin(115200);
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D8, OUTPUT);
  pinMode(D9, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  digitalWrite(D8, digitalRead(D2));
  digitalWrite(D9, digitalRead(D3));
  digitalWrite(D13, digitalRead(D2) || digitalRead(D3));
  delay(150);
}`,
    },
  ],
  arduino_nano_esp32: [
    {
      id: 'nano_esp32_ctrl',
      label: 'Arduino Nano ESP32 IoT Controller',
      description: 'Reads D2/D3 and drives D5/D6/D13 @ 240MHz',
      filename: 'nano_esp32.ino',
      code: `// Arduino Nano ESP32 (ESP32-S3)
void setup() {
  Serial.begin(115200);
  pinMode(D2, INPUT);
  pinMode(D3, INPUT);
  pinMode(D5, OUTPUT);
  pinMode(D6, OUTPUT);
  pinMode(D13, OUTPUT);
}

void loop() {
  digitalWrite(D5, digitalRead(D2));
  digitalWrite(D6, digitalRead(D3));
  digitalWrite(D13, digitalRead(D2) || digitalRead(D3));
  delay(150);
}`,
    },
  ],
  stm32_blackpill: [
    {
      id: 'blackpill_ctrl',
      label: 'STM32F411 Black Pill Industrial IO',
      description: 'Reads PA0/PA1 and drives PB0/PB1/PC13 LED @ 100MHz',
      filename: 'blackpill_ctrl.cpp',
      code: `// STM32F411CEU6 Black Pill (Cortex-M4F @ 100MHz)
void setup() {
  Serial.begin(115200);
  pinMode(PA0, INPUT);
  pinMode(PA1, INPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PB1, OUTPUT);
  pinMode(PC13, OUTPUT);
}

void loop() {
  digitalWrite(PB0, digitalRead(PA0));
  digitalWrite(PB1, digitalRead(PA1));
  digitalWrite(PC13, digitalRead(PA0) || digitalRead(PA1));
  delay(150);
}`,
    },
  ],
  stm32_nucleo_g431: [
    {
      id: 'nucleo_g431_ctrl',
      label: 'STM32G431KB Nucleo-32 Motor Control',
      description: 'Reads PA0/PA1 and drives PA8/PB0/PB8 LED @ 170MHz',
      filename: 'nucleo_g431.cpp',
      code: `// STM32G431KB Nucleo-32 (Cortex-M4 @ 170MHz)
void setup() {
  Serial.begin(115200);
  pinMode(PA0, INPUT);
  pinMode(PA1, INPUT);
  pinMode(PA8, OUTPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PB8, OUTPUT);
}

void loop() {
  digitalWrite(PA8, digitalRead(PA0));
  digitalWrite(PB0, digitalRead(PA1));
  digitalWrite(PB8, digitalRead(PA0) || digitalRead(PA1));
  delay(150);
}`,
    },
  ],
  stm32_discovery: [
    {
      id: 'stm32_disc_leds',
      label: 'STM32F407 Discovery 4-LED Ring',
      description: 'Drives PD12..PD15 user LEDs from PA0/PA1 inputs',
      filename: 'discovery_f407.cpp',
      code: `// STM32F407G-DISC1 Discovery (Cortex-M4 @ 168MHz)
void setup() {
  Serial.begin(115200);
  pinMode(PA0, INPUT);
  pinMode(PA1, INPUT);
  pinMode(PD12, OUTPUT);
  pinMode(PD13, OUTPUT);
  pinMode(PD14, OUTPUT);
  pinMode(PD15, OUTPUT);
}

void loop() {
  digitalWrite(PD12, digitalRead(PA0));
  digitalWrite(PD13, digitalRead(PA1));
  digitalWrite(PD14, digitalRead(PA0) && digitalRead(PA1));
  delay(150);
}`,
    },
  ],
  stm32_nucleo_h7: [
    {
      id: 'nucleo_h7_ctrl',
      label: 'STM32H743ZI Nucleo-144 High-Speed Loop',
      description: 'Reads PC13/PA0 and drives PB0/PB7/PB14 LEDs @ 480MHz',
      filename: 'nucleo_h743.cpp',
      code: `// STM32H743ZI Nucleo-144 (Cortex-M7 @ 480MHz)
void setup() {
  Serial.begin(115200);
  pinMode(PC13, INPUT);
  pinMode(PA0, INPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PB7, OUTPUT);
  pinMode(PB14, OUTPUT);
}

void loop() {
  digitalWrite(PB0, digitalRead(PC13));
  digitalWrite(PB7, digitalRead(PA0));
  digitalWrite(PB14, digitalRead(PC13) || digitalRead(PA0));
  delay(150);
}`,
    },
  ],
};

// ---------------- TOKENIZER ----------------

type TokenKind = 'ident' | 'number' | 'string' | 'op' | 'punct';

interface Token {
  kind: TokenKind;
  value: string;
  line: number;
}

export interface CompiledUserFunction {
  name: string;
  params: string[];
  instrs: IrInstr[];
}

const THREE_CHAR_OPS = new Set(['<<=', '>>=']);

const TWO_CHAR_OPS = new Set([
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '<<',
  '>>',
]);

function preprocessAndTokenize(
  source: string
): {
  tokens: Token[];
  defines: Record<string, number | boolean | string>;
  errors: McuFirmwareDiagnostic[];
} {
  const errors: McuFirmwareDiagnostic[] = [];
  const defines: Record<string, number | boolean | string> = {};

  // Strip /* ... */ block comments while preserving newline count so line numbers remain exact
  let cleaned = '';
  let i = 0;
  let line = 1;
  while (i < source.length) {
    if (source[i] === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') {
          cleaned += '\n';
          line++;
        }
        i++;
      }
      if (i >= source.length) {
        errors.push({ line, message: 'Unterminated /* block comment' });
        break;
      }
      i += 2;
      cleaned += ' ';
    } else if (source[i] === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (source[i] === '"') {
      cleaned += source[i++];
      while (i < source.length && source[i] !== '"' && source[i] !== '\n') {
        if (source[i] === '\\' && i + 1 < source.length) {
          cleaned += source[i++];
        }
        cleaned += source[i++];
      }
      if (i < source.length && source[i] === '"') {
        cleaned += source[i++];
      } else {
        errors.push({ line, message: 'Unterminated string literal' });
      }
    } else {
      if (source[i] === '\n') line++;
      cleaned += source[i++];
    }
  }

  // Handle #include and #define directives per line
  const rawLines = cleaned.split(/\r?\n/);
  const bodyLines: string[] = [];
  rawLines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    const ln = idx + 1;
    if (trimmed.startsWith('#')) {
      const defMatch = /^#define\s+([A-Za-z_]\w*)\s+(.+)$/.exec(trimmed);
      if (defMatch) {
        const [, name, valRaw] = defMatch;
        const v = valRaw.trim();
        if (/^-?\d+(\.\d+)?$/.test(v)) {
          defines[name] = Number(v);
        } else if (/^0[xX][0-9a-fA-F]+$/.test(v)) {
          defines[name] = Number.parseInt(v, 16);
        } else if (/^0[bB][01]+$/.test(v)) {
          defines[name] = Number.parseInt(v.slice(2), 2);
        } else if (v === 'true' || v === 'HIGH') {
          defines[name] = name === 'HIGH' ? 1 : true;
        } else if (v === 'false' || v === 'LOW') {
          defines[name] = 0;
        } else if (/^".*"$/.test(v)) {
          defines[name] = v.slice(1, -1);
        } else {
          defines[name] = v;
        }
      } else if (!/^#(include|pragma|ifdef|ifndef|endif|else|elif|undef)/.test(trimmed)) {
        errors.push({ line: ln, message: `Unsupported preprocessor directive "${trimmed}"` });
      }
      bodyLines.push('');
    } else {
      bodyLines.push(rawLine);
    }
  });

  const code = bodyLines.join('\n');
  const tokens: Token[] = [];
  let idx = 0;
  line = 1;

  while (idx < code.length) {
    const ch = code[idx];
    if (ch === '\n') {
      line++;
      idx++;
      continue;
    }
    if (/\s/.test(ch)) {
      idx++;
      continue;
    }
    if (ch === '"') {
      const startLine = line;
      idx++;
      let str = '';
      while (idx < code.length && code[idx] !== '"' && code[idx] !== '\n') {
        if (code[idx] === '\\' && idx + 1 < code.length) {
          const esc = code[idx + 1];
          str += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
          idx += 2;
        } else {
          str += code[idx++];
        }
      }
      if (code[idx] === '"') idx++;
      tokens.push({ kind: 'string', value: str, line: startLine });
      continue;
    }
    if (ch === "'") {
      const startLine = line;
      idx++;
      let c = '';
      while (idx < code.length && code[idx] !== "'" && code[idx] !== '\n') {
        if (code[idx] === '\\' && idx + 1 < code.length) {
          const esc = code[idx + 1];
          c += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc === '0' ? '\0' : esc;
          idx += 2;
        } else {
          c += code[idx++];
        }
      }
      if (code[idx] === "'") idx++;
      tokens.push({ kind: 'number', value: String(c.charCodeAt(0) || 0), line: startLine });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(code[idx + 1] ?? ''))) {
      const start = idx;
      if (ch === '0' && (code[idx + 1] === 'x' || code[idx + 1] === 'X')) {
        idx += 2;
        while (idx < code.length && /[0-9a-fA-F]/.test(code[idx])) idx++;
        while (idx < code.length && /[uUlL]/.test(code[idx])) idx++;
        tokens.push({ kind: 'number', value: String(Number.parseInt(code.slice(start, idx), 16) || 0), line });
        continue;
      }
      if (ch === '0' && (code[idx + 1] === 'b' || code[idx + 1] === 'B')) {
        idx += 2;
        const binStart = idx;
        while (idx < code.length && /[01]/.test(code[idx])) idx++;
        const binStr = code.slice(binStart, idx);
        while (idx < code.length && /[uUlL]/.test(code[idx])) idx++;
        tokens.push({ kind: 'number', value: String(Number.parseInt(binStr || '0', 2) || 0), line });
        continue;
      }
      while (idx < code.length && /[0-9.]/.test(code[idx])) idx++;
      const numStr = code.slice(start, idx);
      while (idx < code.length && /[uUlLfF]/.test(code[idx])) idx++;
      tokens.push({ kind: 'number', value: numStr, line });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = idx;
      while (idx < code.length && /[A-Za-z0-9_]/.test(code[idx])) idx++;
      const ident = code.slice(start, idx);
      if (defines[ident] !== undefined) {
        const defVal = defines[ident];
        if (typeof defVal === 'number') {
          tokens.push({ kind: 'number', value: String(defVal), line });
        } else if (typeof defVal === 'boolean') {
          tokens.push({ kind: 'ident', value: defVal ? 'true' : 'false', line });
        } else {
          tokens.push({ kind: 'ident', value: String(defVal), line });
        }
      } else {
        tokens.push({ kind: 'ident', value: ident, line });
      }
      continue;
    }
    const three = code.slice(idx, idx + 3);
    if (THREE_CHAR_OPS.has(three)) {
      tokens.push({ kind: 'op', value: three, line });
      idx += 3;
      continue;
    }
    const two = code.slice(idx, idx + 2);
    if (TWO_CHAR_OPS.has(two)) {
      tokens.push({ kind: 'op', value: two, line });
      idx += 2;
      continue;
    }
    if ('+-*/%<>=!&|^~?:'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch, line });
      idx++;
      continue;
    }
    if ('(){}[];,.'.includes(ch)) {
      tokens.push({ kind: 'punct', value: ch, line });
      idx++;
      continue;
    }
    errors.push({ line, message: `Unexpected character "${ch}"` });
    idx++;
  }

  return { tokens, defines, errors };
}

// ---------------- AST & IR COMPILER ----------------

export type ExprNode =
  | { kind: 'lit'; value: number | boolean | string }
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: string; expr: ExprNode }
  | { kind: 'update'; op: '++' | '--'; name: string; prefix: boolean; indexExpr?: ExprNode }
  | { kind: 'binary'; op: string; left: ExprNode; right: ExprNode }
  | { kind: 'ternary'; cond: ExprNode; whenTrue: ExprNode; whenFalse: ExprNode }
  | { kind: 'call'; callee: string; args: ExprNode[]; line: number }
  | { kind: 'assign'; name: string; op: string; expr: ExprNode; indexExpr?: ExprNode }
  | { kind: 'index'; array: string; index: ExprNode }
  | { kind: 'seq'; exprs: ExprNode[] };

export type IrInstr =
  | { op: 'EXPR'; expr: ExprNode }
  | { op: 'JUMP'; target: number }
  | { op: 'JUMP_IF_FALSE'; cond: ExprNode; target: number }
  | { op: 'DELAY'; msExpr: ExprNode };

const C_TYPE_KEYWORDS = new Set([
  'void',
  'int',
  'long',
  'short',
  'float',
  'double',
  'bool',
  'boolean',
  'byte',
  'char',
  'word',
  'size_t',
  'uint8_t',
  'uint16_t',
  'uint32_t',
  'uint64_t',
  'int8_t',
  'int16_t',
  'int32_t',
  'int64_t',
  'unsigned',
  'signed',
  'const',
  'static',
  'volatile',
  'constexpr',
  'inline',
  'PROGMEM',
  'String',
  'Servo',
  'LiquidCrystal',
  'LiquidCrystal_I2C',
  'Adafruit_SSD1306',
]);

const OBJECT_CTOR_TYPES = new Set([
  'Servo',
  'LiquidCrystal',
  'LiquidCrystal_I2C',
  'Adafruit_SSD1306',
]);

const ASSIGN_OPS = new Set([
  '=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '<<=',
  '>>=',
]);

interface LoopPatchContext {
  breaks: number[];
  continues: number[];
}

class FirmwareParser {
  private pos = 0;
  public errors: McuFirmwareDiagnostic[] = [];
  public warnings: string[] = [];
  public userFunctions: Record<string, CompiledUserFunction> = {};

  constructor(private tokens: Token[]) {}

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private next(): Token | undefined {
    return this.tokens[this.pos++];
  }

  private match(val: string): boolean {
    if (this.peek()?.value === val) {
      this.pos++;
      return true;
    }
    return false;
  }

  private expect(val: string, msg?: string): Token | undefined {
    const t = this.peek();
    if (t?.value === val) {
      this.pos++;
      return t;
    }
    const line = t?.line ?? this.tokens[this.tokens.length - 1]?.line ?? 1;
    this.errors.push({
      line,
      message: msg ?? `Expected "${val}"${t ? ` near "${t.value}"` : ' at end of file'}`,
    });
    return undefined;
  }

  private isTypeStart(offset = 0): boolean {
    const t = this.peek(offset);
    return Boolean(t && t.kind === 'ident' && C_TYPE_KEYWORDS.has(t.value));
  }

  private skipTypeSpecifiers(): string {
    let last = '';
    while (this.isTypeStart()) {
      last = this.next()!.value;
      while (this.peek()?.value === '*' || this.peek()?.value === '&') {
        this.next();
      }
    }
    return last;
  }

  private isCastLookahead(): boolean {
    if (this.peek()?.value !== '(') return false;
    let look = 1;
    if (!this.isTypeStart(look)) return false;
    while (this.isTypeStart(look)) {
      look++;
      while (this.peek(look)?.value === '*' || this.peek(look)?.value === '&') look++;
    }
    return this.peek(look)?.value === ')';
  }

  parseProgram(): {
    globalDecls: ExprNode[];
    setupInstrs: IrInstr[];
    loopInstrs: IrInstr[];
    functions: Record<string, CompiledUserFunction>;
  } {
    const globalDecls: ExprNode[] = [];
    const setupInstrs: IrInstr[] = [];
    const loopInstrs: IrInstr[] = [];
    let foundSetup = false;
    let foundLoop = false;

    while (this.pos < this.tokens.length) {
      const startPos = this.pos;
      if (this.peek()?.value === ';') {
        this.next();
        continue;
      }
      if (this.isTypeStart()) {
        const typeSaved = this.pos;
        const typeTok = this.skipTypeSpecifiers();
        const nameTok = this.peek();
        if (!nameTok || nameTok.kind !== 'ident') {
          this.errors.push({
            line: nameTok?.line ?? this.peek(-1)?.line ?? 1,
            message: `Expected identifier after type "${typeTok}"`,
          });
          this.pos++;
          continue;
        }

        // C++ global object constructor: e.g. LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
        if (OBJECT_CTOR_TYPES.has(typeTok) && this.peek(1)?.value === '(') {
          this.next(); // consume instance name
          this.expect('(');
          const args: ExprNode[] = [];
          if (this.peek()?.value !== ')') {
            args.push(this.parseExpression());
            while (this.match(',')) {
              args.push(this.parseExpression());
            }
          }
          this.expect(')', 'Unclosed constructor argument list "("');
          this.expect(';', 'Missing ";" after object declaration');
          globalDecls.push({
            kind: 'call',
            callee: `__ctor.${typeTok}.${nameTok.value}`,
            args,
            line: nameTok.line,
          });
          continue;
        }

        // Function definition: type name(...) { ... }
        if (this.peek(1)?.value === '(') {
          this.next(); // consume fn name
          this.expect('(');
          const paramNames: string[] = [];
          while (this.pos < this.tokens.length && this.peek()?.value !== ')') {
            if (this.isTypeStart()) {
              this.skipTypeSpecifiers();
              const pTok = this.peek();
              if (pTok && pTok.kind === 'ident') {
                paramNames.push(this.next()!.value);
              }
              if (this.match('[')) {
                while (this.pos < this.tokens.length && this.peek()?.value !== ']') this.next();
                this.match(']');
              }
              if (this.match('=')) {
                this.parseExpression();
              }
            } else {
              this.next();
            }
            if (!this.match(',')) break;
          }
          this.expect(')', 'Unclosed parameter list "("');
          if (this.peek()?.value === ';') {
            this.next(); // forward declaration
            continue;
          }
          const body = this.parseBlock();
          if (nameTok.value === 'setup') {
            foundSetup = true;
            setupInstrs.push(...body);
          } else if (nameTok.value === 'loop') {
            foundLoop = true;
            loopInstrs.push(...body);
          } else {
            this.userFunctions[nameTok.value] = {
              name: nameTok.value,
              params: paramNames,
              instrs: body,
            };
          }
          continue;
        }

        // Global variable declaration (supports comma-separated declarations and 1D arrays)
        this.pos = typeSaved;
        const decls = this.parseVarDeclList();
        globalDecls.push(...decls);
        this.expect(';', 'Missing ";" after variable declaration');
        continue;
      }

      // Unexpected top-level statement outside setup/loop
      const t = this.peek()!;
      this.errors.push({
        line: t.line,
        message: `Unexpected top-level token "${t.value}". Place executable statements inside setup() or loop().`,
      });
      this.pos++;
      if (this.pos === startPos) this.pos++;
    }

    if (!foundSetup && !foundLoop && this.errors.length === 0) {
      this.errors.push({
        line: 1,
        message: 'Sketch must define void setup() and/or void loop().',
      });
    } else if (!foundLoop && this.errors.length === 0) {
      this.warnings.push('No void loop() defined — firmware will run setup() once.');
    }

    return { globalDecls, setupInstrs, loopInstrs, functions: this.userFunctions };
  }

  private parseVarDeclList(): ExprNode[] {
    const typeName = this.skipTypeSpecifiers();
    const out: ExprNode[] = [];
    const defaultVal: number | boolean | string =
      typeName === 'bool' || typeName === 'boolean'
        ? false
        : typeName === 'String'
          ? ''
          : 0;

    while (this.pos < this.tokens.length) {
      while (this.peek()?.value === '*' || this.peek()?.value === '&') {
        this.next();
      }
      const idTok = this.peek();
      if (!idTok || idTok.kind !== 'ident') {
        this.errors.push({
          line: idTok?.line ?? 1,
          message: `Expected variable name after "${typeName}"`,
        });
        break;
      }
      this.next();

      // Check for array declaration e.g. int pins[4] = {1, 2, 3, 4};
      if (this.match('[')) {
        let fixedLen = 0;
        if (this.peek()?.value !== ']') {
          const lenExpr = this.parseExpression();
          if (lenExpr.kind === 'lit' && typeof lenExpr.value === 'number') {
            fixedLen = Math.max(0, Math.min(256, Math.floor(lenExpr.value)));
          }
        }
        this.expect(']', 'Expected "]" in array declaration');

        const items: ExprNode[] = [];
        if (this.match('=')) {
          if (this.match('{')) {
            if (this.peek()?.value !== '}') {
              items.push(this.parseExpression());
              while (this.match(',')) {
                if (this.peek()?.value === '}') break;
                items.push(this.parseExpression());
              }
            }
            this.expect('}', 'Expected "}" after array initializer');
          } else if (this.peek()?.kind === 'string') {
            const strTok = this.next()!;
            for (let c = 0; c < strTok.value.length; c++) {
              items.push({ kind: 'lit', value: strTok.value.charCodeAt(c) });
            }
            items.push({ kind: 'lit', value: 0 });
          } else {
            items.push(this.parseExpression());
          }
        }

        const totalLen = Math.max(fixedLen, items.length);
        out.push({
          kind: 'assign',
          name: `__arr_len_${idTok.value}`,
          op: '=',
          expr: { kind: 'lit', value: totalLen },
        });
        for (let i = 0; i < totalLen; i++) {
          out.push({
            kind: 'assign',
            name: idTok.value,
            indexExpr: { kind: 'lit', value: i },
            op: '=',
            expr: items[i] ?? { kind: 'lit', value: defaultVal },
          });
        }
      } else if (this.match('=')) {
        const initExpr = this.parseExpression();
        out.push({ kind: 'assign', name: idTok.value, op: '=', expr: initExpr });
      } else if (OBJECT_CTOR_TYPES.has(typeName) && this.match('(')) {
        const args: ExprNode[] = [];
        if (this.peek()?.value !== ')') {
          args.push(this.parseExpression());
          while (this.match(',')) {
            args.push(this.parseExpression());
          }
        }
        this.expect(')', 'Unclosed constructor "("');
        out.push({
          kind: 'call',
          callee: `__ctor.${typeName}.${idTok.value}`,
          args,
          line: idTok.line,
        });
      } else if (OBJECT_CTOR_TYPES.has(typeName)) {
        out.push({
          kind: 'call',
          callee: `__ctor.${typeName}.${idTok.value}`,
          args: [],
          line: idTok.line,
        });
      } else {
        out.push({ kind: 'assign', name: idTok.value, op: '=', expr: { kind: 'lit', value: defaultVal } });
      }

      if (!this.match(',')) break;
    }

    return out;
  }

  private parseVarDeclExpr(): ExprNode | null {
    const list = this.parseVarDeclList();
    if (list.length === 0) return null;
    if (list.length === 1) return list[0];
    return { kind: 'seq', exprs: list };
  }

  private parseBlock(loopCtx?: LoopPatchContext): IrInstr[] {
    if (!this.expect('{', 'Expected "{" to open block')) {
      return [];
    }
    const instrs: IrInstr[] = [];
    while (this.pos < this.tokens.length && this.peek()?.value !== '}') {
      const before = this.pos;
      const subCtx: LoopPatchContext | undefined = loopCtx
        ? { breaks: [], continues: [] }
        : undefined;
      const stmtInstrs = this.parseStatement(subCtx);
      const baseOffset = instrs.length;
      if (loopCtx && subCtx) {
        for (const bIdx of subCtx.breaks) loopCtx.breaks.push(bIdx + baseOffset);
        for (const cIdx of subCtx.continues) loopCtx.continues.push(cIdx + baseOffset);
      }
      instrs.push(...offsetIrJumps(stmtInstrs, baseOffset));
      if (this.pos === before) this.pos++;
    }
    this.expect('}', 'Expected "}" to close block');
    return instrs;
  }

  private parseSubStmt(loopCtx?: LoopPatchContext): IrInstr[] {
    return this.peek()?.value === '{' ? this.parseBlock(loopCtx) : this.parseStatement(loopCtx);
  }

  private patchLoopControls(instrs: IrInstr[], loopCtx: LoopPatchContext, breakTarget: number, continueTarget: number) {
    for (const bIdx of loopCtx.breaks) {
      if (instrs[bIdx]?.op === 'JUMP') {
        instrs[bIdx] = { op: 'JUMP', target: breakTarget };
      }
    }
    for (const cIdx of loopCtx.continues) {
      if (instrs[cIdx]?.op === 'JUMP') {
        instrs[cIdx] = { op: 'JUMP', target: continueTarget };
      }
    }
  }

  private parseStatement(loopCtx?: LoopPatchContext): IrInstr[] {
    const t = this.peek();
    if (!t) return [];

    if (t.value === ';') {
      this.next();
      return [];
    }
    if (t.value === '{') {
      return this.parseBlock(loopCtx);
    }
    if (t.kind === 'ident' && t.value === 'if') {
      this.next();
      this.expect('(');
      const cond = this.parseExpression();
      this.expect(')');

      const thenCtx: LoopPatchContext | undefined = loopCtx ? { breaks: [], continues: [] } : undefined;
      const thenBranch = this.parseSubStmt(thenCtx);

      const elseCtx: LoopPatchContext | undefined = loopCtx ? { breaks: [], continues: [] } : undefined;
      const elseBranch =
        this.peek()?.value === 'else'
          ? (this.next(), this.parseSubStmt(elseCtx))
          : [];

      const out: IrInstr[] = [];
      if (elseBranch.length === 0) {
        const jFalseIdx = out.length;
        out.push({ op: 'JUMP_IF_FALSE', cond, target: 0 });
        const thenStart = out.length;
        out.push(...offsetIrJumps(thenBranch, thenStart));
        if (loopCtx && thenCtx) {
          for (const b of thenCtx.breaks) loopCtx.breaks.push(b + thenStart);
          for (const c of thenCtx.continues) loopCtx.continues.push(c + thenStart);
        }
        out[jFalseIdx] = { op: 'JUMP_IF_FALSE', cond, target: out.length };
      } else {
        const jFalseIdx = out.length;
        out.push({ op: 'JUMP_IF_FALSE', cond, target: 0 });
        const thenStart = out.length;
        out.push(...offsetIrJumps(thenBranch, thenStart));
        if (loopCtx && thenCtx) {
          for (const b of thenCtx.breaks) loopCtx.breaks.push(b + thenStart);
          for (const c of thenCtx.continues) loopCtx.continues.push(c + thenStart);
        }
        const jEndIdx = out.length;
        out.push({ op: 'JUMP', target: 0 });
        out[jFalseIdx] = { op: 'JUMP_IF_FALSE', cond, target: out.length };
        const elseStart = out.length;
        out.push(...offsetIrJumps(elseBranch, elseStart));
        if (loopCtx && elseCtx) {
          for (const b of elseCtx.breaks) loopCtx.breaks.push(b + elseStart);
          for (const c of elseCtx.continues) loopCtx.continues.push(c + elseStart);
        }
        out[jEndIdx] = { op: 'JUMP', target: out.length };
      }
      return out;
    }

    if (t.kind === 'ident' && t.value === 'while') {
      this.next();
      this.expect('(');
      const cond = this.parseExpression();
      this.expect(')');
      const localCtx: LoopPatchContext = { breaks: [], continues: [] };
      const body = this.parseSubStmt(localCtx);
      const out: IrInstr[] = [];
      const exitTarget = 1 + body.length + 1;
      out.push({ op: 'JUMP_IF_FALSE', cond, target: exitTarget });
      const bodyStart = out.length;
      out.push(...offsetIrJumps(body, bodyStart));
      out.push({ op: 'JUMP', target: 0 });
      const shiftedCtx: LoopPatchContext = {
        breaks: localCtx.breaks.map((i) => i + bodyStart),
        continues: localCtx.continues.map((i) => i + bodyStart),
      };
      this.patchLoopControls(out, shiftedCtx, exitTarget, 0);
      return out;
    }

    if (t.kind === 'ident' && t.value === 'do') {
      this.next();
      const localCtx: LoopPatchContext = { breaks: [], continues: [] };
      const body = this.parseSubStmt(localCtx);
      this.expect('while', 'Expected "while" after do-block');
      this.expect('(');
      const cond = this.parseExpression();
      this.expect(')');
      this.expect(';');

      const out: IrInstr[] = [...body];
      const condCheckIdx = out.length;
      const exitTarget = condCheckIdx + 2;
      out.push({ op: 'JUMP_IF_FALSE', cond, target: exitTarget });
      out.push({ op: 'JUMP', target: 0 });
      this.patchLoopControls(out, localCtx, exitTarget, condCheckIdx);
      return out;
    }

    if (t.kind === 'ident' && t.value === 'for') {
      this.next();
      this.expect('(');
      const initInstrs: IrInstr[] = [];
      if (this.peek()?.value !== ';') {
        if (this.isTypeStart()) {
          const decls = this.parseVarDeclList();
          for (const d of decls) initInstrs.push({ op: 'EXPR', expr: d });
        } else {
          initInstrs.push({ op: 'EXPR', expr: this.parseExpression() });
          while (this.match(',')) {
            initInstrs.push({ op: 'EXPR', expr: this.parseExpression() });
          }
        }
      }
      this.expect(';');
      const cond: ExprNode =
        this.peek()?.value !== ';' ? this.parseExpression() : { kind: 'lit', value: true };
      this.expect(';');
      const stepInstrs: IrInstr[] = [];
      if (this.peek()?.value !== ')') {
        stepInstrs.push({ op: 'EXPR', expr: this.parseExpression() });
        while (this.match(',')) {
          stepInstrs.push({ op: 'EXPR', expr: this.parseExpression() });
        }
      }
      this.expect(')');
      const localCtx: LoopPatchContext = { breaks: [], continues: [] };
      const body = this.parseSubStmt(localCtx);

      const out: IrInstr[] = [...initInstrs];
      const condIdx = out.length;
      const stepIdx = condIdx + 1 + body.length;
      const exitTarget = stepIdx + stepInstrs.length + 1;
      out.push({ op: 'JUMP_IF_FALSE', cond, target: exitTarget });
      const bodyStart = out.length;
      out.push(...offsetIrJumps(body, bodyStart));
      out.push(...offsetIrJumps(stepInstrs, out.length));
      out.push({ op: 'JUMP', target: condIdx });

      const shiftedCtx: LoopPatchContext = {
        breaks: localCtx.breaks.map((i) => i + bodyStart),
        continues: localCtx.continues.map((i) => i + bodyStart),
      };
      this.patchLoopControls(out, shiftedCtx, exitTarget, stepIdx);
      return out;
    }

    if (t.kind === 'ident' && t.value === 'switch') {
      this.next();
      this.expect('(');
      const discExpr = this.parseExpression();
      this.expect(')');
      this.expect('{', 'Expected "{" to open switch block');

      const switchVar = `__sw_${this.pos}`;
      const out: IrInstr[] = [
        { op: 'EXPR', expr: { kind: 'assign', name: switchVar, op: '=', expr: discExpr } },
      ];

      interface SwitchCaseArm {
        values: ExprNode[]; // empty for default
        body: IrInstr[];
        breaks: number[];
      }
      const arms: SwitchCaseArm[] = [];

      while (this.pos < this.tokens.length && this.peek()?.value !== '}') {
        const values: ExprNode[] = [];
        let hasDefault = false;
        while (
          this.peek()?.kind === 'ident' &&
          (this.peek()?.value === 'case' || this.peek()?.value === 'default')
        ) {
          const kw = this.next()!.value;
          if (kw === 'case') {
            values.push(this.parseExpression());
            this.expect(':', 'Expected ":" after case value');
          } else {
            hasDefault = true;
            this.expect(':', 'Expected ":" after default');
          }
        }
        if (values.length === 0 && !hasDefault) {
          this.next();
          continue;
        }
        const armInstrs: IrInstr[] = [];
        const armBreaks: number[] = [];
        while (
          this.pos < this.tokens.length &&
          this.peek()?.value !== '}' &&
          !(this.peek()?.kind === 'ident' && (this.peek()?.value === 'case' || this.peek()?.value === 'default'))
        ) {
          const subCtx: LoopPatchContext = { breaks: [], continues: [] };
          const st = this.parseStatement(subCtx);
          const base = armInstrs.length;
          for (const b of subCtx.breaks) armBreaks.push(b + base);
          if (loopCtx) {
            for (const c of subCtx.continues) loopCtx.continues.push(c + base);
          }
          armInstrs.push(...offsetIrJumps(st, base));
        }
        arms.push({ values: hasDefault ? [] : values, body: armInstrs, breaks: armBreaks });
      }
      this.expect('}', 'Expected "}" to close switch block');

      const allBreaks: number[] = [];
      let pendingJumpIdx: number | null = null;
      for (const arm of arms) {
        if (pendingJumpIdx !== null) {
          out[pendingJumpIdx] = { op: 'JUMP_IF_FALSE', cond: (out[pendingJumpIdx] as { cond: ExprNode }).cond, target: out.length };
          pendingJumpIdx = null;
        }
        if (arm.values.length > 0) {
          let cond: ExprNode = {
            kind: 'binary',
            op: '==',
            left: { kind: 'var', name: switchVar },
            right: arm.values[0],
          };
          for (let k = 1; k < arm.values.length; k++) {
            cond = {
              kind: 'binary',
              op: '||',
              left: cond,
              right: {
                kind: 'binary',
                op: '==',
                left: { kind: 'var', name: switchVar },
                right: arm.values[k],
              },
            };
          }
          pendingJumpIdx = out.length;
          out.push({ op: 'JUMP_IF_FALSE', cond, target: 0 });
        }
        const armBase = out.length;
        for (const b of arm.breaks) allBreaks.push(b + armBase);
        out.push(...offsetIrJumps(arm.body, armBase));
      }
      const endTarget = out.length;
      if (pendingJumpIdx !== null) {
        out[pendingJumpIdx] = { op: 'JUMP_IF_FALSE', cond: (out[pendingJumpIdx] as { cond: ExprNode }).cond, target: endTarget };
      }
      for (const bIdx of allBreaks) {
        if (out[bIdx]?.op === 'JUMP') {
          out[bIdx] = { op: 'JUMP', target: endTarget };
        }
      }
      return out;
    }

    if (t.kind === 'ident' && t.value === 'break') {
      this.next();
      this.expect(';');
      if (loopCtx) {
        loopCtx.breaks.push(0);
      }
      return [{ op: 'JUMP', target: 999999 }];
    }

    if (t.kind === 'ident' && t.value === 'continue') {
      this.next();
      this.expect(';');
      if (loopCtx) {
        loopCtx.continues.push(0);
      }
      return [{ op: 'JUMP', target: 0 }];
    }

    if (t.kind === 'ident' && t.value === 'return') {
      this.next();
      const out: IrInstr[] = [];
      if (this.peek()?.value !== ';') {
        const retVal = this.parseExpression();
        out.push({
          op: 'EXPR',
          expr: { kind: 'assign', name: '__retVal', op: '=', expr: retVal },
        });
      }
      this.expect(';');
      out.push({ op: 'JUMP', target: 999999 });
      return out;
    }

    if (this.isTypeStart()) {
      const decls = this.parseVarDeclList();
      this.expect(';', 'Missing ";" after declaration');
      return decls.map((expr): IrInstr => ({ op: 'EXPR', expr }));
    }

    const expr = this.parseExpression();
    this.expect(';', `Missing ";" at line ${t.line}`);

    if (
      expr.kind === 'call' &&
      (expr.callee === 'delay' || expr.callee === 'delayMicroseconds')
    ) {
      const msExpr: ExprNode =
        expr.callee === 'delayMicroseconds'
          ? {
              kind: 'binary',
              op: '/',
              left: expr.args[0] ?? { kind: 'lit', value: 0 },
              right: { kind: 'lit', value: 1000 },
            }
          : expr.args[0] ?? { kind: 'lit', value: 0 };
      return [{ op: 'DELAY', msExpr }];
    }

    return [{ op: 'EXPR', expr }];
  }

  private parseExpression(): ExprNode {
    return this.parseAssign();
  }

  private parseAssign(): ExprNode {
    const left = this.parseTernary();
    const t = this.peek();
    if (t && t.kind === 'op' && ASSIGN_OPS.has(t.value)) {
      if (left.kind !== 'var' && left.kind !== 'index') {
        this.errors.push({ line: t.line, message: 'Invalid left-hand side of assignment' });
        this.next();
        return left;
      }
      const op = this.next()!.value;
      const right = this.parseAssign();
      if (left.kind === 'index') {
        return { kind: 'assign', name: left.array, indexExpr: left.index, op, expr: right };
      }
      return { kind: 'assign', name: left.name, op, expr: right };
    }
    return left;
  }

  private parseTernary(): ExprNode {
    const cond = this.parseLogicalOr();
    if (this.match('?')) {
      const whenTrue = this.parseExpression();
      this.expect(':');
      const whenFalse = this.parseTernary();
      return { kind: 'ternary', cond, whenTrue, whenFalse };
    }
    return cond;
  }

  private parseLogicalOr(): ExprNode {
    let left = this.parseLogicalAnd();
    while (this.peek()?.value === '||') {
      const op = this.next()!.value;
      const right = this.parseLogicalAnd();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseLogicalAnd(): ExprNode {
    let left = this.parseBitwiseOr();
    while (this.peek()?.value === '&&') {
      const op = this.next()!.value;
      const right = this.parseBitwiseOr();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseBitwiseOr(): ExprNode {
    let left = this.parseBitwiseXor();
    while (this.peek()?.value === '|') {
      const op = this.next()!.value;
      const right = this.parseBitwiseXor();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseBitwiseXor(): ExprNode {
    let left = this.parseBitwiseAnd();
    while (this.peek()?.value === '^') {
      const op = this.next()!.value;
      const right = this.parseBitwiseAnd();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseBitwiseAnd(): ExprNode {
    let left = this.parseEquality();
    while (this.peek()?.value === '&') {
      const op = this.next()!.value;
      const right = this.parseEquality();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseEquality(): ExprNode {
    let left = this.parseRelational();
    while (this.peek()?.value === '==' || this.peek()?.value === '!=') {
      const op = this.next()!.value;
      const right = this.parseRelational();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseRelational(): ExprNode {
    let left = this.parseShift();
    while (
      this.peek()?.value === '<' ||
      this.peek()?.value === '<=' ||
      this.peek()?.value === '>' ||
      this.peek()?.value === '>='
    ) {
      const op = this.next()!.value;
      const right = this.parseShift();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseShift(): ExprNode {
    let left = this.parseAdditive();
    while (this.peek()?.value === '<<' || this.peek()?.value === '>>') {
      const op = this.next()!.value;
      const right = this.parseAdditive();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseAdditive(): ExprNode {
    let left = this.parseMultiplicative();
    while (this.peek()?.value === '+' || this.peek()?.value === '-') {
      const op = this.next()!.value;
      const right = this.parseMultiplicative();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseMultiplicative(): ExprNode {
    let left = this.parseUnary();
    while (
      this.peek()?.value === '*' ||
      this.peek()?.value === '/' ||
      this.peek()?.value === '%'
    ) {
      const op = this.next()!.value;
      const right = this.parseUnary();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseUnary(): ExprNode {
    if (this.isCastLookahead()) {
      this.expect('(');
      const castType = this.skipTypeSpecifiers();
      this.expect(')');
      const inner = this.parseUnary();
      const isIntCast =
        castType === 'int' ||
        castType === 'long' ||
        castType === 'short' ||
        castType === 'byte' ||
        castType === 'char' ||
        castType === 'uint8_t' ||
        castType === 'uint16_t' ||
        castType === 'uint32_t' ||
        castType === 'int8_t' ||
        castType === 'int16_t' ||
        castType === 'int32_t';
      return isIntCast ? { kind: 'unary', op: '(int)', expr: inner } : inner;
    }

    const t = this.peek();
    if (t && (t.value === '!' || t.value === '-' || t.value === '+' || t.value === '~')) {
      this.next();
      return { kind: 'unary', op: t.value, expr: this.parseUnary() };
    }
    if (t && t.value === '&') {
      // Address-of pass-through (e.g. Adafruit_SSD1306 display(128, 64, &Wire, -1))
      this.next();
      return this.parseUnary();
    }
    if (t && (t.value === '++' || t.value === '--')) {
      this.next();
      const target = this.parsePostfix();
      if (target.kind === 'var') {
        return { kind: 'update', op: t.value, name: target.name, prefix: true };
      }
      if (target.kind === 'index') {
        return { kind: 'update', op: t.value, name: target.array, indexExpr: target.index, prefix: true };
      }
      return target;
    }
    return this.parsePostfix();
  }

  private parsePostfix(): ExprNode {
    let expr = this.parsePrimary();
    while (this.match('[')) {
      const idxExpr = this.parseExpression();
      this.expect(']', 'Expected "]" after array index');
      if (expr.kind === 'var') {
        expr = { kind: 'index', array: expr.name, index: idxExpr };
      }
    }
    const t = this.peek();
    if (t && (t.value === '++' || t.value === '--')) {
      if (expr.kind === 'var') {
        this.next();
        return { kind: 'update', op: t.value, name: expr.name, prefix: false };
      }
      if (expr.kind === 'index') {
        this.next();
        return { kind: 'update', op: t.value, name: expr.array, indexExpr: expr.index, prefix: false };
      }
    }
    return expr;
  }

  private parsePrimary(): ExprNode {
    const t = this.peek();
    if (!t) {
      this.errors.push({ line: 1, message: 'Unexpected end of input in expression' });
      return { kind: 'lit', value: 0 };
    }

    if (t.kind === 'number') {
      this.next();
      return { kind: 'lit', value: Number(t.value) };
    }
    if (t.kind === 'string') {
      this.next();
      return { kind: 'lit', value: t.value };
    }
    if (t.value === '(') {
      this.next();
      const inner = this.parseExpression();
      this.expect(')', 'Missing closing ")"');
      return inner;
    }
    if (t.kind === 'ident') {
      if (t.value === 'sizeof' && this.peek(1)?.value === '(') {
        this.next();
        this.expect('(');
        if (this.isTypeStart()) {
          this.skipTypeSpecifiers();
          this.expect(')');
          return { kind: 'lit', value: 4 };
        }
        const arg = this.parseExpression();
        this.expect(')');
        if (arg.kind === 'var') {
          return { kind: 'call', callee: '__sizeof', args: [{ kind: 'lit', value: arg.name }], line: t.line };
        }
        return { kind: 'lit', value: 4 };
      }
      this.next();
      let calleeName = t.value;
      while (this.peek()?.value === '.' && this.peek(1)?.kind === 'ident') {
        this.next(); // .
        calleeName += `.${this.next()!.value}`;
      }
      if (this.match('(')) {
        const args: ExprNode[] = [];
        if (this.peek()?.value !== ')') {
          args.push(this.parseExpression());
          while (this.match(',')) {
            args.push(this.parseExpression());
          }
        }
        this.expect(')', 'Missing closing ")" in function call');
        return { kind: 'call', callee: calleeName, args, line: t.line };
      }
      if (calleeName === 'HIGH' || calleeName === 'true') return { kind: 'lit', value: 1 };
      if (calleeName === 'LOW' || calleeName === 'false') return { kind: 'lit', value: 0 };
      if (calleeName === 'HEX' || calleeName === 'BIN' || calleeName === 'OCT' || calleeName === 'DEC') {
        return { kind: 'lit', value: calleeName };
      }
      if (calleeName === 'PI') return { kind: 'lit', value: Math.PI };
      if (calleeName === 'HALF_PI') return { kind: 'lit', value: Math.PI / 2 };
      if (calleeName === 'TWO_PI') return { kind: 'lit', value: Math.PI * 2 };
      if (calleeName === 'DEG_TO_RAD') return { kind: 'lit', value: Math.PI / 180 };
      if (calleeName === 'RAD_TO_DEG') return { kind: 'lit', value: 180 / Math.PI };
      if (calleeName === 'INPUT' || calleeName === 'INPUT_PULLUP' || calleeName === 'OUTPUT') {
        return { kind: 'lit', value: calleeName };
      }
      return { kind: 'var', name: calleeName };
    }

    this.errors.push({ line: t.line, message: `Unexpected token "${t.value}" in expression` });
    this.next();
    return { kind: 'lit', value: 0 };
  }
}

/** Relocates jump targets in an IR array by an index offset (leaving 999999 RET sentinels intact). */
function offsetIrJumps(instrs: IrInstr[], offset: number): IrInstr[] {
  return instrs.map((ins) => {
    if (ins.op === 'JUMP' || ins.op === 'JUMP_IF_FALSE') {
      if (ins.target >= 999999) return ins;
      return { ...ins, target: ins.target + offset };
    }
    return ins;
  });
}

export function compileMcuFirmware(source: string, boardType: McuBoardType): McuCompileResult {
  const profile = BOARD_PROFILES[boardType];
  const { tokens, defines, errors: lexErrors } = preprocessAndTokenize(source);
  const parser = new FirmwareParser(tokens);
  const parsed = parser.parseProgram();
  const errors = [...lexErrors, ...parser.errors];

  const setupInstrs: IrInstr[] = [
    ...parsed.globalDecls.map((expr): IrInstr => ({ op: 'EXPR', expr })),
    ...offsetIrJumps(parsed.setupInstrs, parsed.globalDecls.length),
  ];

  const ok = errors.length === 0;
  const fnInstrCount = Object.values(parsed.functions).reduce((s, fn) => s + fn.instrs.length, 0);
  const instrCount = setupInstrs.length + parsed.loopInstrs.length + fnInstrCount;
  const programBytes = ok ? profile.baseRuntimeBytes + instrCount * 28 : 0;
  const sramBytes = ok ? profile.baseSramBytes + parsed.globalDecls.length * 4 : 0;

  return {
    ok,
    errors,
    warnings: parser.warnings,
    programBytes,
    sramBytes,
    maxFlashBytes: profile.maxFlashBytes,
    maxSramBytes: profile.maxSramBytes,
    program: ok
      ? {
          boardType,
          setupInstrs,
          loopInstrs: parsed.loopInstrs,
          functions: parsed.functions,
          defines,
          programBytes,
          sramBytes,
        }
      : null,
  };
}

// ---------------- NON-BLOCKING DETERMINISTIC VM ----------------

export interface FirmwareStepInput {
  program: CompiledMcuProgram;
  boardType: McuBoardType;
  revision: number;
  inputVoltages: Record<string, number>;
  simTimeSec: number;
  powered: boolean;
  advanceState: boolean;
  prevVm?: McuVmState;
}

function toNum(v: number | boolean | string): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function toBool(v: number | boolean | string): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  return v.length > 0 && v !== '0' && v.toLowerCase() !== 'false' && v.toUpperCase() !== 'LOW';
}

export function formatSerialArgument(
  val: number | boolean | string,
  fmt?: number | boolean | string
): string {
  if (fmt === undefined) return String(val);
  const num = Math.trunc(toNum(val));
  if (fmt === 'HEX' || fmt === 16) return (num >>> 0).toString(16).toUpperCase();
  if (fmt === 'BIN' || fmt === 2) return (num >>> 0).toString(2);
  if (fmt === 'OCT' || fmt === 8) return (num >>> 0).toString(8);
  if (fmt === 'DEC' || fmt === 10) return String(num);
  if (typeof val === 'number' && typeof fmt === 'number') {
    const dec = Math.max(0, Math.min(8, Math.floor(fmt)));
    return val.toFixed(dec);
  }
  return String(val);
}

export function applyCompoundAssignOp(
  op: string,
  cur: number,
  rNum: number
): number {
  switch (op) {
    case '+=':
      return cur + rNum;
    case '-=':
      return cur - rNum;
    case '*=':
      return cur * rNum;
    case '/=':
      return rNum !== 0 ? cur / rNum : cur;
    case '%=':
      return rNum !== 0 ? cur % rNum : cur;
    case '&=':
      return Math.trunc(cur) & Math.trunc(rNum);
    case '|=':
      return Math.trunc(cur) | Math.trunc(rNum);
    case '^=':
      return Math.trunc(cur) ^ Math.trunc(rNum);
    case '<<=':
      return Math.trunc(cur) << (Math.trunc(rNum) & 31);
    case '>>=':
      return Math.trunc(cur) >> (Math.trunc(rNum) & 31);
    default:
      return rNum;
  }
}

export function evalBuiltinMathOrBitCall(
  fn: string,
  evalArgs: () => Array<number | boolean | string>,
  vars: Record<string, number | boolean | string>
): { handled: boolean; result: number | boolean | string } {
  switch (fn) {
    case '__sizeof': {
      const a = evalArgs();
      const arrName = String(a[0] ?? '');
      const len = toNum(vars[`__arr_len_${arrName}`] ?? 1);
      return { handled: true, result: Math.max(1, len) };
    }
    case 'sin':
      return { handled: true, result: Math.sin(toNum(evalArgs()[0] ?? 0)) };
    case 'cos':
      return { handled: true, result: Math.cos(toNum(evalArgs()[0] ?? 0)) };
    case 'tan':
      return { handled: true, result: Math.tan(toNum(evalArgs()[0] ?? 0)) };
    case 'sqrt':
      return { handled: true, result: Math.sqrt(Math.max(0, toNum(evalArgs()[0] ?? 0))) };
    case 'pow': {
      const a = evalArgs();
      return { handled: true, result: Math.pow(toNum(a[0] ?? 0), toNum(a[1] ?? 1)) };
    }
    case 'sq': {
      const x = toNum(evalArgs()[0] ?? 0);
      return { handled: true, result: x * x };
    }
    case 'floor':
      return { handled: true, result: Math.floor(toNum(evalArgs()[0] ?? 0)) };
    case 'ceil':
      return { handled: true, result: Math.ceil(toNum(evalArgs()[0] ?? 0)) };
    case 'round':
      return { handled: true, result: Math.round(toNum(evalArgs()[0] ?? 0)) };
    case 'atan2': {
      const a = evalArgs();
      return { handled: true, result: Math.atan2(toNum(a[0] ?? 0), toNum(a[1] ?? 1)) };
    }
    case 'randomSeed': {
      const a = evalArgs();
      vars.__rngSeed = Math.trunc(toNum(a[0] ?? 1)) || 1;
      return { handled: true, result: 0 };
    }
    case 'random': {
      const a = evalArgs();
      const seed = (Math.trunc(toNum(vars.__rngSeed ?? 12345)) * 1664525 + 1013904223) >>> 0;
      vars.__rngSeed = seed;
      const lo = a.length >= 2 ? Math.trunc(toNum(a[0])) : 0;
      const hi = a.length >= 2 ? Math.trunc(toNum(a[1])) : Math.max(1, Math.trunc(toNum(a[0] ?? 100)));
      const span = Math.max(1, hi - lo);
      return { handled: true, result: lo + (seed % span) };
    }
    case 'bit': {
      const n = Math.trunc(toNum(evalArgs()[0] ?? 0)) & 31;
      return { handled: true, result: 1 << n };
    }
    case 'bitRead': {
      const a = evalArgs();
      const x = Math.trunc(toNum(a[0] ?? 0));
      const n = Math.trunc(toNum(a[1] ?? 0)) & 31;
      return { handled: true, result: (x >> n) & 1 };
    }
    case 'bitSet': {
      const a = evalArgs();
      const x = Math.trunc(toNum(a[0] ?? 0));
      const n = Math.trunc(toNum(a[1] ?? 0)) & 31;
      return { handled: true, result: x | (1 << n) };
    }
    case 'bitClear': {
      const a = evalArgs();
      const x = Math.trunc(toNum(a[0] ?? 0));
      const n = Math.trunc(toNum(a[1] ?? 0)) & 31;
      return { handled: true, result: x & ~(1 << n) };
    }
    case 'bitWrite': {
      const a = evalArgs();
      const x = Math.trunc(toNum(a[0] ?? 0));
      const n = Math.trunc(toNum(a[1] ?? 0)) & 31;
      const b = toBool(a[2] ?? 0);
      return { handled: true, result: b ? x | (1 << n) : x & ~(1 << n) };
    }
    case 'lowByte': {
      const x = Math.trunc(toNum(evalArgs()[0] ?? 0));
      return { handled: true, result: x & 0xff };
    }
    case 'highByte': {
      const x = Math.trunc(toNum(evalArgs()[0] ?? 0));
      return { handled: true, result: (x >> 8) & 0xff };
    }
    default:
      return { handled: false, result: 0 };
  }
}

export function createInitialVmState(revision: number): McuVmState {
  return {
    vars: {},
    pinModes: {},
    outputs: {},
    analogOutputs: {},
    pc: 0,
    setupDone: false,
    waitUntilMs: 0,
    booted: false,
    revision,
    serialBaud: 0,
    serialBuffer: '',
    consoleLines: [],
    eepromWrites: {},
  };
}

export function executeMcuFirmwareStep(params: FirmwareStepInput): McuVmState {
  const profile = BOARD_PROFILES[params.boardType];
  if (!params.powered) {
    const next = createInitialVmState(params.revision);
    if (params.prevVm?.eepromWrites) {
      next.eepromWrites = { ...params.prevVm.eepromWrites };
    }
    return next;
  }

  const prev = params.prevVm;
  const needsReboot = !prev || !prev.booted || prev.revision !== params.revision;
  const state: McuVmState = needsReboot
    ? {
        ...createInitialVmState(params.revision),
        booted: true,
        eepromWrites: prev?.eepromWrites ? { ...prev.eepromWrites } : {},
      }
    : {
        vars: { ...prev.vars },
        pinModes: { ...prev.pinModes },
        outputs: { ...prev.outputs },
        analogOutputs: { ...prev.analogOutputs },
        pc: prev.pc,
        setupDone: prev.setupDone,
        waitUntilMs: prev.waitUntilMs,
        booted: true,
        revision: params.revision,
        serialBaud: prev.serialBaud ?? 0,
        serialBuffer: prev.serialBuffer,
        consoleLines: [...prev.consoleLines],
        eepromWrites: prev.eepromWrites ? { ...prev.eepromWrites } : {},
      };

  for (const pin of profile.outputPins) {
    if (state.outputs[pin] === undefined) state.outputs[pin] = false;
  }

  if (!params.advanceState) {
    return state;
  }

  const simTimeMs = Math.round(params.simTimeSec * 1000);
  if (simTimeMs < state.waitUntilMs - 0.5) {
    return state;
  }
  state.waitUntilMs = 0;

  const appendSerial = (text: string, newline: boolean) => {
    state.serialBuffer += text;
    if (newline || state.serialBuffer.includes('\n')) {
      const combined = state.serialBuffer + (newline ? '\n' : '');
      const parts = combined.split('\n');
      state.serialBuffer = parts.pop() ?? '';
      for (const line of parts) {
        const ts = `[${(simTimeMs / 1000).toFixed(2)}s] ${line}`;
        state.consoleLines.push(ts);
      }
      if (state.consoleLines.length > 250) {
        state.consoleLines = state.consoleLines.slice(-250);
      }
    }
  };

  const evalPinArg = (node: ExprNode | undefined): string | null => {
    if (!node) return null;
    if (node.kind === 'var') {
      const direct = resolveMcuPinAlias(node.name, params.boardType);
      if (direct && state.vars[node.name] === undefined) return direct;
      if (state.vars[node.name] !== undefined) {
        return resolveMcuPinAlias(String(state.vars[node.name]), params.boardType);
      }
      return direct;
    }
    const v = evalExpr(node);
    return resolveMcuPinAlias(String(v), params.boardType);
  };

  let callDepth = 0;

  const resolveVarKey = (name: string, indexExpr?: ExprNode): string => {
    if (!indexExpr) return name;
    const idx = Math.max(0, Math.floor(toNum(evalExpr(indexExpr))));
    return `__arr_${name}_${idx}`;
  };

  const evalExpr = (node: ExprNode): number | boolean | string => {
    switch (node.kind) {
      case 'lit':
        return node.value;
      case 'seq': {
        let last: number | boolean | string = 0;
        for (const e of node.exprs) last = evalExpr(e);
        return last;
      }
      case 'index': {
        const idx = Math.max(0, Math.floor(toNum(evalExpr(node.index))));
        return state.vars[`__arr_${node.array}_${idx}`] ?? 0;
      }
      case 'var': {
        const alias = resolveMcuPinAlias(node.name, params.boardType);
        if (alias && state.vars[node.name] === undefined) return alias;
        return state.vars[node.name] ?? 0;
      }
      case 'unary': {
        const v = evalExpr(node.expr);
        if (node.op === '!') return !toBool(v);
        if (node.op === '-') return -toNum(v);
        if (node.op === '~') return ~Math.trunc(toNum(v));
        if (node.op === '(int)') return Math.trunc(toNum(v));
        return +toNum(v);
      }
      case 'update': {
        const key = resolveVarKey(node.name, node.indexExpr);
        const cur = toNum(state.vars[key] ?? 0);
        const next = node.op === '++' ? cur + 1 : cur - 1;
        state.vars[key] = next;
        return node.prefix ? next : cur;
      }
      case 'assign': {
        const key = resolveVarKey(node.name, node.indexExpr);
        const rhs = evalExpr(node.expr);
        if (node.op === '=') {
          state.vars[key] = rhs;
          return rhs;
        }
        const cur = toNum(state.vars[key] ?? 0);
        const rNum = toNum(rhs);
        const updated = applyCompoundAssignOp(node.op, cur, rNum);
        state.vars[key] = updated;
        return updated;
      }
      case 'ternary':
        return toBool(evalExpr(node.cond)) ? evalExpr(node.whenTrue) : evalExpr(node.whenFalse);
      case 'binary': {
        if (node.op === '&&') return toBool(evalExpr(node.left)) && toBool(evalExpr(node.right));
        if (node.op === '||') return toBool(evalExpr(node.left)) || toBool(evalExpr(node.right));
        const l = evalExpr(node.left);
        const r = evalExpr(node.right);
        if (node.op === '+' && (typeof l === 'string' || typeof r === 'string')) {
          return `${String(l)}${String(r)}`;
        }
        const ln = toNum(l);
        const rn = toNum(r);
        switch (node.op) {
          case '+':
            return ln + rn;
          case '-':
            return ln - rn;
          case '*':
            return ln * rn;
          case '/':
            return rn !== 0 ? ln / rn : 0;
          case '%':
            return rn !== 0 ? ln % rn : 0;
          case '&':
            return Math.trunc(ln) & Math.trunc(rn);
          case '|':
            return Math.trunc(ln) | Math.trunc(rn);
          case '^':
            return Math.trunc(ln) ^ Math.trunc(rn);
          case '<<':
            return Math.trunc(ln) << (Math.trunc(rn) & 31);
          case '>>':
            return Math.trunc(ln) >> (Math.trunc(rn) & 31);
          case '==':
            return typeof l === 'string' && typeof r === 'string' ? l === r : ln === rn;
          case '!=':
            return typeof l === 'string' && typeof r === 'string' ? l !== r : ln !== rn;
          case '<':
            return ln < rn;
          case '<=':
            return ln <= rn;
          case '>':
            return ln > rn;
          case '>=':
            return ln >= rn;
          default:
            return 0;
        }
      }
      case 'call': {
        const fn = node.callee;
        if (fn === 'millis') return simTimeMs;
        if (fn === 'micros') return simTimeMs * 1000;
        if (fn === 'pinMode') {
          const pin = evalPinArg(node.args[0]);
          const modeVal = String(node.args[1] ? evalExpr(node.args[1]) : 'OUTPUT').toUpperCase();
          if (pin) {
            state.pinModes[pin] =
              modeVal === 'INPUT' || modeVal === 'INPUT_PULLUP' ? modeVal : 'OUTPUT';
          }
          return 0;
        }
        if (fn === 'digitalWrite') {
          const pin = evalPinArg(node.args[0]);
          const high = node.args[1] ? toBool(evalExpr(node.args[1])) : false;
          if (pin) {
            state.outputs[pin] = high;
            delete state.analogOutputs[pin];
            delete state.vars[`__toneFreq_${pin}`];
          }
          return 0;
        }
        if (fn === 'analogWrite' || fn === 'ledcWrite') {
          const pin = evalPinArg(node.args[0]);
          const duty = Math.max(0, Math.min(255, toNum(node.args[1] ? evalExpr(node.args[1]) : 0)));
          if (pin) {
            const vOut = Number(((duty / 255) * profile.logicVoltage).toFixed(3));
            state.analogOutputs[pin] = vOut;
            state.outputs[pin] = duty >= 16;
          }
          return 0;
        }
        if (fn === 'digitalRead') {
          const pin = evalPinArg(node.args[0]);
          if (!pin) return 0;
          if (state.pinModes[pin] === 'OUTPUT') {
            return state.outputs[pin] ? 1 : 0;
          }
          const rawV = params.inputVoltages[pin];
          if (state.pinModes[pin] === 'INPUT_PULLUP' && rawV === undefined) {
            return 1;
          }
          return (rawV ?? 0) >= profile.logicHighThresholdV ? 1 : 0;
        }
        if (fn === 'analogRead') {
          const pin = evalPinArg(node.args[0]);
          if (!pin) return 0;
          const v = Math.max(0, Math.min(profile.logicVoltage, params.inputVoltages[pin] ?? 0));
          return Math.round((v / profile.logicVoltage) * profile.adcMax);
        }
        if (fn === 'Serial.begin') {
          const baud = node.args[0] ? Math.round(toNum(evalExpr(node.args[0]))) : 115200;
          state.serialBaud = baud > 0 ? baud : 115200;
          return 0;
        }
        if (fn === 'Serial.print' || fn === 'Serial.println') {
          const val = node.args[0] ? evalExpr(node.args[0]) : '';
          const fmt = node.args[1] ? evalExpr(node.args[1]) : undefined;
          appendSerial(formatSerialArgument(val, fmt), fn === 'Serial.println');
          return 0;
        }
        if (fn === 'map' && node.args.length >= 5) {
          const x = toNum(evalExpr(node.args[0]));
          const inMin = toNum(evalExpr(node.args[1]));
          const inMax = toNum(evalExpr(node.args[2]));
          const outMin = toNum(evalExpr(node.args[3]));
          const outMax = toNum(evalExpr(node.args[4]));
          if (inMax === inMin) return outMin;
          return ((x - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin;
        }
        if (fn === 'constrain' && node.args.length >= 3) {
          const x = toNum(evalExpr(node.args[0]));
          const lo = toNum(evalExpr(node.args[1]));
          const hi = toNum(evalExpr(node.args[2]));
          return Math.max(lo, Math.min(hi, x));
        }
        if (fn === 'min' && node.args.length >= 2) {
          return Math.min(toNum(evalExpr(node.args[0])), toNum(evalExpr(node.args[1])));
        }
        if (fn === 'max' && node.args.length >= 2) {
          return Math.max(toNum(evalExpr(node.args[0])), toNum(evalExpr(node.args[1])));
        }
        if (fn === 'abs' && node.args.length >= 1) {
          return Math.abs(toNum(evalExpr(node.args[0])));
        }
        if (fn === 'EEPROM.begin' || fn === 'EEPROM.commit') {
          return 1;
        }
        if (fn === 'EEPROM.length') {
          return 1024;
        }
        if (fn === 'EEPROM.read' && node.args.length >= 1) {
          const addr = Math.max(0, Math.floor(toNum(evalExpr(node.args[0])))) & 0x0fff;
          return state.eepromWrites?.[addr] ?? 0xff;
        }
        if ((fn === 'EEPROM.write' || fn === 'EEPROM.update') && node.args.length >= 2) {
          const addr = Math.max(0, Math.floor(toNum(evalExpr(node.args[0])))) & 0x0fff;
          const byteVal = Math.trunc(toNum(evalExpr(node.args[1]))) & 0xff;
          if (!state.eepromWrites) state.eepromWrites = {};
          state.eepromWrites[addr] = byteVal;
          return 0;
        }
        if (fn.endsWith('.attach') && node.args.length >= 1) {
          const objName = fn.slice(0, -'.attach'.length);
          const pin = evalPinArg(node.args[0]);
          if (pin) {
            state.vars[`__servoPin_${objName}`] = pin;
            state.pinModes[pin] = 'OUTPUT';
          }
          return 0;
        }
        if (fn.endsWith('.write') && node.args.length >= 1) {
          const objName = fn.slice(0, -'.write'.length);
          const rawPin = state.vars[`__servoPin_${objName}`];
          const pin = typeof rawPin === 'string' && rawPin ? rawPin : null;
          const deg = Math.max(0, Math.min(180, toNum(evalExpr(node.args[0]))));
          if (pin) {
            state.analogOutputs[pin] = Number(((deg / 180) * profile.logicVoltage).toFixed(3));
            state.outputs[pin] = deg > 0;
            state.vars[`__servoAngle_${objName}`] = deg;
            state.vars[`__servoPinDeg_${pin}`] = deg;
          }
          return deg;
        }
        if (fn.endsWith('.read')) {
          const objName = fn.slice(0, -'.read'.length);
          return toNum(state.vars[`__servoAngle_${objName}`] ?? 90);
        }
        if (fn === 'tone' && node.args.length >= 1) {
          const pin = evalPinArg(node.args[0]);
          const freqRaw = node.args[1] ? toNum(evalExpr(node.args[1])) : 1000;
          const freqHz = Number.isFinite(freqRaw) && freqRaw > 0 ? Math.max(20, Math.min(20000, freqRaw)) : 1000;
          if (pin) {
            state.pinModes[pin] = 'OUTPUT';
            state.outputs[pin] = true;
            state.analogOutputs[pin] = Number((profile.logicVoltage * 0.5).toFixed(3));
            state.vars[`__toneFreq_${pin}`] = freqHz;
          }
          return 0;
        }
        if (fn === 'noTone' && node.args.length >= 1) {
          const pin = evalPinArg(node.args[0]);
          if (pin) {
            state.outputs[pin] = false;
            delete state.analogOutputs[pin];
            delete state.vars[`__toneFreq_${pin}`];
          }
          return 0;
        }
        const builtinRes = evalBuiltinMathOrBitCall(fn, () => node.args.map((a) => evalExpr(a)), state.vars);
        if (builtinRes.handled) {
          return builtinRes.result;
        }
        const userFn = params.program.functions?.[fn];
        if (userFn && callDepth < 8) {
          const argValues = node.args.map((a) => evalExpr(a));
          const savedVars: Record<string, number | boolean | string | undefined> = {};
          const savedRet = state.vars.__retVal;
          userFn.params.forEach((pName, pIdx) => {
            savedVars[pName] = state.vars[pName];
            state.vars[pName] = argValues[pIdx] ?? 0;
          });
          state.vars.__retVal = 0;
          callDepth++;
          let fnPc = 0;
          let fnBudget = 200;
          while (fnPc < userFn.instrs.length && fnBudget-- > 0) {
            const fIns = userFn.instrs[fnPc];
            if (fIns.op === 'EXPR') {
              evalExpr(fIns.expr);
              fnPc++;
            } else if (fIns.op === 'JUMP') {
              fnPc = fIns.target;
            } else if (fIns.op === 'JUMP_IF_FALSE') {
              fnPc = toBool(evalExpr(fIns.cond)) ? fnPc + 1 : fIns.target;
            } else if (fIns.op === 'DELAY') {
              const ms = Math.max(0, toNum(evalExpr(fIns.msExpr)));
              if (ms > 0) state.waitUntilMs = Math.max(state.waitUntilMs, simTimeMs + ms);
              fnPc++;
            }
          }
          callDepth--;
          const retResult = state.vars.__retVal ?? 0;
          if (savedRet === undefined) delete state.vars.__retVal;
          else state.vars.__retVal = savedRet;
          userFn.params.forEach((pName) => {
            if (savedVars[pName] === undefined) delete state.vars[pName];
            else state.vars[pName] = savedVars[pName]!;
          });
          return retResult;
        }
        const evaluatedArgs = node.args.map((a) => evalExpr(a));
        const peripheralRes = handleMcuPeripheralCall(fn, evaluatedArgs, state.vars);
        if (peripheralRes.handled) {
          return peripheralRes.result;
        }
        return 0;
      }
    }
  };

  let budget = 400;
  const runInstrs = (instrs: IrInstr[], isLoop: boolean) => {
    while (budget-- > 0) {
      if (state.pc >= instrs.length) {
        if (!isLoop) {
          state.setupDone = true;
          state.pc = 0;
          return 'SETUP_DONE';
        }
        state.pc = 0;
        return 'LOOP_END';
      }

      const ins = instrs[state.pc];
      if (ins.op === 'EXPR') {
        evalExpr(ins.expr);
        state.pc++;
      } else if (ins.op === 'JUMP') {
        state.pc = ins.target;
      } else if (ins.op === 'JUMP_IF_FALSE') {
        state.pc = toBool(evalExpr(ins.cond)) ? state.pc + 1 : ins.target;
      } else if (ins.op === 'DELAY') {
        const ms = Math.max(0, toNum(evalExpr(ins.msExpr)));
        state.pc++;
        if (ms > 0) {
          state.waitUntilMs = simTimeMs + ms;
          return 'YIELD_DELAY';
        }
      }
    }
    return 'BUDGET_EXHAUSTED';
  };

  if (!state.setupDone) {
    const res = runInstrs(params.program.setupInstrs, false);
    if (res === 'YIELD_DELAY' || res === 'BUDGET_EXHAUSTED') {
      return state;
    }
  }

  if (params.program.loopInstrs.length > 0) {
    runInstrs(params.program.loopInstrs, true);
  }

  return state;
}

function formatDisplayArg(
  val: number | boolean | string | undefined,
  prec?: number | boolean | string
): string {
  if (val === undefined) return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (prec !== undefined) {
      const decimals = Math.max(0, Math.min(6, Math.floor(Number(prec) || 0)));
      return val.toFixed(decimals);
    }
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
  }
  return String(val);
}

/**
 * Shared peripheral call evaluator executed cleanly by both synchronous VM steps and
 * cycle-accurate AVR/ARM/Xtensa worker slices. Stores live LCD/OLED screen text rows
 * inside `state.vars` so `electricalSolver.ts` projects them onto wired `lcd_16x2` / `oled_ssd1306` panels.
 */
export function handleMcuPeripheralCall(
  fn: string,
  args: Array<number | boolean | string>,
  vars: Record<string, number | boolean | string>
): { handled: boolean; result: number | boolean | string } {
  if (fn === 'String') {
    return { handled: true, result: formatDisplayArg(args[0], args[1]) };
  }

  if (fn.startsWith('__ctor.')) {
    const rest = fn.slice('__ctor.'.length);
    const dot = rest.indexOf('.');
    const clsType = dot >= 0 ? rest.slice(0, dot) : rest;
    const objName = dot >= 0 ? rest.slice(dot + 1) : '';
    if (objName) {
      vars[`__objType_${objName}`] = clsType;
    }
    if (clsType === 'LiquidCrystal' || clsType === 'LiquidCrystal_I2C') {
      vars.__lcdLine0 = '';
      vars.__lcdLine1 = '';
      vars.__lcdCol = 0;
      vars.__lcdRow = 0;
    } else if (clsType === 'Adafruit_SSD1306') {
      for (let i = 0; i < 4; i++) {
        vars[`__oledLine${i}`] = '';
        vars[`__oledBuf${i}`] = '';
      }
      vars.__oledCol = 0;
      vars.__oledRow = 0;
    }
    return { handled: true, result: 0 };
  }

  if (
    fn === 'Wire.begin' ||
    fn === 'Wire.beginTransmission' ||
    fn === 'Wire.write' ||
    fn === 'Wire.endTransmission'
  ) {
    return { handled: true, result: 0 };
  }

  const dotIdx = fn.indexOf('.');
  if (dotIdx <= 0) return { handled: false, result: 0 };

  const obj = fn.slice(0, dotIdx);
  const method = fn.slice(dotIdx + 1);
  if (obj === 'Serial' || obj === 'EEPROM') return { handled: false, result: 0 };

  const objType = String(vars[`__objType_${obj}`] ?? '');
  const isOled =
    objType === 'Adafruit_SSD1306' ||
    method === 'clearDisplay' ||
    method === 'display' ||
    method === 'setTextSize' ||
    method === 'setTextColor' ||
    /oled|ssd|disp|screen/i.test(obj);

  const isLcd =
    !isOled &&
    (objType === 'LiquidCrystal' ||
      objType === 'LiquidCrystal_I2C' ||
      method === 'clear' ||
      method === 'home' ||
      method === 'backlight' ||
      method === 'noBacklight' ||
      method === 'init' ||
      /lcd/i.test(obj));

  if (isOled) {
    if (method === 'begin') {
      for (let i = 0; i < 4; i++) {
        if (vars[`__oledLine${i}`] === undefined) vars[`__oledLine${i}`] = '';
        if (vars[`__oledBuf${i}`] === undefined) vars[`__oledBuf${i}`] = '';
      }
      vars.__oledCol = 0;
      vars.__oledRow = 0;
      return { handled: true, result: 1 };
    }
    if (method === 'clearDisplay') {
      for (let i = 0; i < 4; i++) vars[`__oledBuf${i}`] = '';
      vars.__oledCol = 0;
      vars.__oledRow = 0;
      return { handled: true, result: 0 };
    }
    if (method === 'setTextSize') {
      vars.__oledTextSize = Math.max(1, Math.floor(Number(args[0] ?? 1)));
      return { handled: true, result: 0 };
    }
    if (method === 'setTextColor' || method === 'cp437' || method === 'invertDisplay') {
      return { handled: true, result: 0 };
    }
    if (method === 'setCursor') {
      const xVal = Math.max(0, Math.floor(Number(args[0] ?? 0)));
      const yVal = Math.max(0, Math.floor(Number(args[1] ?? 0)));
      const row = yVal === 0 ? 0 : yVal <= 3 ? yVal : yVal <= 18 ? 1 : yVal <= 35 ? 2 : 3;
      const col = xVal >= 6 ? Math.min(20, Math.floor(xVal / 6)) : xVal;
      vars.__oledRow = row;
      vars.__oledCol = col;
      return { handled: true, result: 0 };
    }
    if (method === 'print' || method === 'println') {
      const row = Math.max(0, Math.min(3, Math.floor(Number(vars.__oledRow ?? 0))));
      const col = Math.max(0, Math.min(20, Math.floor(Number(vars.__oledCol ?? 0))));
      const txt = formatDisplayArg(args[0], args[1]);
      const cur = String(vars[`__oledBuf${row}`] ?? '');
      const padded = cur.padEnd(col, ' ');
      const merged = (padded.slice(0, col) + txt + padded.slice(col + txt.length)).slice(0, 21);
      vars[`__oledBuf${row}`] = merged;
      vars.__oledCol = Math.min(21, col + txt.length);
      if (method === 'println') {
        vars.__oledRow = Math.min(3, row + 1);
        vars.__oledCol = 0;
      }
      return { handled: true, result: txt.length };
    }
    if (method === 'display') {
      for (let i = 0; i < 4; i++) {
        vars[`__oledLine${i}`] = String(vars[`__oledBuf${i}`] ?? '');
      }
      return { handled: true, result: 0 };
    }
    if (method === 'drawFastHLine' || method === 'fillRect' || method === 'drawRect' || method === 'drawLine') {
      return { handled: true, result: 0 };
    }
  }

  if (isLcd) {
    if (method === 'begin' || method === 'init' || method === 'backlight' || method === 'noBacklight') {
      if (vars.__lcdLine0 === undefined) vars.__lcdLine0 = '';
      if (vars.__lcdLine1 === undefined) vars.__lcdLine1 = '';
      vars.__lcdRow = Number(vars.__lcdRow ?? 0);
      vars.__lcdCol = Number(vars.__lcdCol ?? 0);
      return { handled: true, result: 1 };
    }
    if (method === 'clear') {
      vars.__lcdLine0 = '';
      vars.__lcdLine1 = '';
      vars.__lcdRow = 0;
      vars.__lcdCol = 0;
      return { handled: true, result: 0 };
    }
    if (method === 'home') {
      vars.__lcdRow = 0;
      vars.__lcdCol = 0;
      return { handled: true, result: 0 };
    }
    if (method === 'setCursor') {
      const col = Math.max(0, Math.min(15, Math.floor(Number(args[0] ?? 0))));
      const row = Math.max(0, Math.min(1, Math.floor(Number(args[1] ?? 0))));
      vars.__lcdCol = col;
      vars.__lcdRow = row;
      return { handled: true, result: 0 };
    }
    if (method === 'print' || method === 'println') {
      const row = Math.max(0, Math.min(1, Math.floor(Number(vars.__lcdRow ?? 0))));
      const col = Math.max(0, Math.min(15, Math.floor(Number(vars.__lcdCol ?? 0))));
      const txt = formatDisplayArg(args[0], args[1]);
      const cur = String(vars[`__lcdLine${row}`] ?? '');
      const padded = cur.padEnd(col, ' ');
      const merged = (padded.slice(0, col) + txt + padded.slice(col + txt.length)).slice(0, 16);
      vars[`__lcdLine${row}`] = merged;
      vars.__lcdCol = Math.min(16, col + txt.length);
      if (method === 'println') {
        vars.__lcdRow = 1;
        vars.__lcdCol = 0;
      }
      return { handled: true, result: txt.length };
    }
  }

  return { handled: false, result: 0 };
}
