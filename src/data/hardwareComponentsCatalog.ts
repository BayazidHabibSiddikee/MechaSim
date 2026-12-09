export type HardwareComponentCategory = 'Sensors' | 'Actuators' | 'ICs' | 'Power';

export const HARDWARE_COMPONENT_CATEGORIES: ReadonlyArray<HardwareComponentCategory> = [
  'Sensors',
  'Actuators',
  'ICs',
  'Power',
];

export type HardwarePackageType = 'dip' | 'module' | 'two_pin' | 'three_pin' | 'power_rail';

export interface HardwarePartSpec {
  id: string;
  name: string;
  partNumber: string;
  category: HardwareComponentCategory;
  packageType: HardwarePackageType;
  pinCount: number;
  colSpan: number;
  straddlesTrench?: boolean;
  voltageRating: string;
  pins: string[];
  accentColor: string;
  description: string;
  codeSnippet?: string;
}

export type BreadboardRow = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J';

export const BREADBOARD_TOP_ROWS: ReadonlyArray<BreadboardRow> = ['E', 'D', 'C', 'B', 'A'];
export const BREADBOARD_BOTTOM_ROWS: ReadonlyArray<BreadboardRow> = ['F', 'G', 'H', 'I', 'J'];
export const BREADBOARD_ALL_ROWS: ReadonlyArray<BreadboardRow> = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
];
export const BREADBOARD_COLS = 30;

export interface BreadboardPinMapping {
  pinName: string;
  row: BreadboardRow;
  col: number;
  coord: string;
}

export interface PlacedBreadboardPart {
  instanceId: string;
  partId: string;
  row: BreadboardRow;
  col: number;
  label: string;
  pinMappings: BreadboardPinMapping[];
}

export const HARDWARE_COMPONENTS_CATALOG: ReadonlyArray<HardwarePartSpec> = [
  // ── Sensors ──────────────────────────────────────────────────────────────
  {
    id: 'hw_hcsr04',
    name: 'Ultrasonic Distance',
    partNumber: 'HC-SR04',
    category: 'Sensors',
    packageType: 'module',
    pinCount: 4,
    colSpan: 4,
    voltageRating: '5V DC',
    pins: ['VCC', 'TRIG', 'ECHO', 'GND'],
    accentColor: '#0284c7',
    description: 'Non-contact sonar rangefinder (2 cm – 400 cm, 15° beam).',
    codeSnippet: '#define TRIG_PIN 5\n#define ECHO_PIN 18',
  },
  {
    id: 'hw_dht22',
    name: 'Temp & Humidity',
    partNumber: 'DHT22 / AM2302',
    category: 'Sensors',
    packageType: 'module',
    pinCount: 4,
    colSpan: 4,
    voltageRating: '3.3V–5V',
    pins: ['VCC', 'DATA', 'NC', 'GND'],
    accentColor: '#0ea5e9',
    description: 'Digital calibrated temperature (-40..80°C) & RH% sensor.',
    codeSnippet: '#define DHT_PIN 4',
  },
  {
    id: 'hw_ir_obstacle',
    name: 'IR Obstacle Sensor',
    partNumber: 'FC-51',
    category: 'Sensors',
    packageType: 'module',
    pinCount: 3,
    colSpan: 3,
    voltageRating: '3.3V–5V',
    pins: ['VCC', 'GND', 'OUT'],
    accentColor: '#2563eb',
    description: 'Active infrared proximity module with trimmer threshold.',
    codeSnippet: '#define IR_SENSOR_PIN 19',
  },
  {
    id: 'hw_pir_motion',
    name: 'PIR Motion Sensor',
    partNumber: 'HC-SR501',
    category: 'Sensors',
    packageType: 'module',
    pinCount: 3,
    colSpan: 3,
    voltageRating: '5V DC',
    pins: ['VCC', 'OUT', 'GND'],
    accentColor: '#1d4ed8',
    description: 'Passive pyroelectric infrared human/object motion detector.',
    codeSnippet: '#define PIR_PIN 23',
  },
  {
    id: 'hw_ldr',
    name: 'Photoresistor LDR',
    partNumber: 'GL5528',
    category: 'Sensors',
    packageType: 'two_pin',
    pinCount: 2,
    colSpan: 3,
    voltageRating: 'Analog',
    pins: ['LEAD_A', 'LEAD_B'],
    accentColor: '#ca8a04',
    description: 'Cadmium-sulfide light-dependent resistor for ambient lux sensing.',
    codeSnippet: '#define LDR_ADC_PIN 34',
  },
  {
    id: 'hw_potentiometer',
    name: 'Rotary Potentiometer',
    partNumber: 'B10K 10kΩ',
    category: 'Sensors',
    packageType: 'three_pin',
    pinCount: 3,
    colSpan: 3,
    voltageRating: '0–5V',
    pins: ['VCC', 'WIPER', 'GND'],
    accentColor: '#0369a1',
    description: 'Linear 10kΩ trimmer potentiometer for analog setpoint input.',
    codeSnippet: '#define POT_ADC_PIN 35',
  },
  {
    id: 'hw_bmp280',
    name: 'Barometric Pressure',
    partNumber: 'BMP280 I2C',
    category: 'Sensors',
    packageType: 'module',
    pinCount: 4,
    colSpan: 4,
    voltageRating: '3.3V',
    pins: ['VCC', 'GND', 'SCL', 'SDA'],
    accentColor: '#7c3aed',
    description: 'I2C digital pressure (300–1100 hPa) and temperature breakout.',
    codeSnippet: '// I2C: SDA=21, SCL=22 (0x76)',
  },
  {
    id: 'hw_hall_effect',
    name: 'Hall Magnetic Switch',
    partNumber: 'A3144',
    category: 'Sensors',
    packageType: 'three_pin',
    pinCount: 3,
    colSpan: 3,
    voltageRating: '4.5V–24V',
    pins: ['VCC', 'GND', 'OUT'],
    accentColor: '#334155',
    description: 'Unipolar Hall-effect magnetic field switch for RPM/endstop sensing.',
    codeSnippet: '#define HALL_PIN 27',
  },

  // ── Actuators ────────────────────────────────────────────────────────────
  {
    id: 'hw_servo_sg90',
    name: 'Micro Servo Motor',
    partNumber: 'SG90 9g',
    category: 'Actuators',
    packageType: 'three_pin',
    pinCount: 3,
    colSpan: 3,
    voltageRating: '4.8V–6V',
    pins: ['PWM', 'VCC', 'GND'],
    accentColor: '#ea580c',
    description: '180° PWM rotary position servo (50 Hz, 500–2400 µs pulse).',
    codeSnippet: '#define SERVO_PIN 13',
  },
  {
    id: 'hw_led_5mm',
    name: '5mm Indicator LED',
    partNumber: 'LED-5MM',
    category: 'Actuators',
    packageType: 'two_pin',
    pinCount: 2,
    colSpan: 2,
    voltageRating: '2.0V–3.3V',
    pins: ['A(+)', 'K(-)'],
    accentColor: '#dc2626',
    description: 'Standard diffused 5mm status LED (pair with 220Ω–330Ω resistor).',
    codeSnippet: '#define STATUS_LED_PIN 2',
  },
  {
    id: 'hw_buzzer',
    name: 'Piezo Buzzer',
    partNumber: '5V Active',
    category: 'Actuators',
    packageType: 'two_pin',
    pinCount: 2,
    colSpan: 3,
    voltageRating: '3.3V–5V',
    pins: ['VCC(+)', 'GND(-)'],
    accentColor: '#1e293b',
    description: '2.7 kHz electromagnetic/piezo tone sounder for fault alarms.',
    codeSnippet: '#define BUZZER_PIN 14',
  },
  {
    id: 'hw_relay_5v',
    name: '5V Relay Module',
    partNumber: 'SRD-05VDC',
    category: 'Actuators',
    packageType: 'module',
    pinCount: 3,
    colSpan: 4,
    voltageRating: '5V DC',
    pins: ['VCC', 'GND', 'IN'],
    accentColor: '#0284c7',
    description: 'Opto-isolated SPDT relay driver for solenoids and AC/DC loads.',
    codeSnippet: '#define RELAY_PIN 12',
  },
  {
    id: 'hw_oled_ssd1306',
    name: '0.96" OLED Display',
    partNumber: 'SSD1306 I2C',
    category: 'Actuators',
    packageType: 'module',
    pinCount: 4,
    colSpan: 4,
    voltageRating: '3.3V–5V',
    pins: ['GND', 'VCC', 'SCL', 'SDA'],
    accentColor: '#0f766e',
    description: '128×64 monochrome I2C OLED display module (address 0x3C).',
    codeSnippet: '#include <Adafruit_SSD1306.h>',
  },
  {
    id: 'hw_stepper_a4988',
    name: 'Stepper Driver',
    partNumber: 'A4988',
    category: 'Actuators',
    packageType: 'dip',
    pinCount: 16,
    colSpan: 8,
    straddlesTrench: true,
    voltageRating: '3.3V–5V / 35V',
    pins: [
      'EN', 'MS1', 'MS2', 'MS3', 'RST', 'SLP', 'STEP', 'DIR',
      'GND', 'VDD', '1B', '1A', '2A', '2B', 'GND_M', 'VMOT',
    ],
    accentColor: '#b91c1c',
    description: 'Microstepping bipolar stepper carrier (up to 1/16 step, 2A).',
    codeSnippet: '#define STEP_PIN 26\n#define DIR_PIN 25',
  },
  {
    id: 'hw_dc_motor',
    name: 'DC Hobby Motor',
    partNumber: 'RF-130 5V',
    category: 'Actuators',
    packageType: 'two_pin',
    pinCount: 2,
    colSpan: 3,
    voltageRating: '3V–6V',
    pins: ['M+', 'M-'],
    accentColor: '#d97706',
    description: 'Brushed permanent-magnet DC motor (drive via transistor/H-bridge).',
    codeSnippet: '#define MOTOR_PWM_PIN 16',
  },

  // ── ICs ──────────────────────────────────────────────────────────────────
  {
    id: 'hw_ne555',
    name: '555 Precision Timer',
    partNumber: 'NE555P DIP-8',
    category: 'ICs',
    packageType: 'dip',
    pinCount: 8,
    colSpan: 4,
    straddlesTrench: true,
    voltageRating: '4.5V–16V',
    pins: ['GND', 'TRIG', 'OUT', 'RESET', 'CTRL', 'THRS', 'DISCH', 'VCC'],
    accentColor: '#1e293b',
    description: 'Classic 8-pin DIP astable/monostable oscillator & PWM timer IC.',
  },
  {
    id: 'hw_lm358',
    name: 'Dual Op-Amp',
    partNumber: 'LM358N DIP-8',
    category: 'ICs',
    packageType: 'dip',
    pinCount: 8,
    colSpan: 4,
    straddlesTrench: true,
    voltageRating: '3V–32V',
    pins: ['OUT1', 'IN1-', 'IN1+', 'GND', 'IN2+', 'IN2-', 'OUT2', 'VCC'],
    accentColor: '#1e293b',
    description: 'Low-power dual operational amplifier for signal conditioning.',
  },
  {
    id: 'hw_74hc595',
    name: '8-Bit Shift Register',
    partNumber: '74HC595 DIP-16',
    category: 'ICs',
    packageType: 'dip',
    pinCount: 16,
    colSpan: 8,
    straddlesTrench: true,
    voltageRating: '2V–6V',
    pins: [
      'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'GND',
      'QH*', 'SRCLR', 'SRCLK', 'RCLK', 'OE', 'SER', 'QA', 'VCC',
    ],
    accentColor: '#1e293b',
    description: 'Serial-in, parallel-out 8-bit latched shift register GPIO expander.',
    codeSnippet: '#define DATA_PIN 23\n#define CLOCK_PIN 18\n#define LATCH_PIN 5',
  },
  {
    id: 'hw_l293d',
    name: 'Quad H-Bridge Driver',
    partNumber: 'L293D DIP-16',
    category: 'ICs',
    packageType: 'dip',
    pinCount: 16,
    colSpan: 8,
    straddlesTrench: true,
    voltageRating: '4.5V–36V',
    pins: [
      'EN12', '1A', '1Y', 'GND1', 'GND2', '2Y', '2A', 'VCC2',
      'VCC1', '4A', '4Y', 'GND4', 'GND3', '3Y', '3A', 'EN34',
    ],
    accentColor: '#1e293b',
    description: 'Dual bidirectional DC motor / solenoid H-bridge driver with diodes.',
  },
  {
    id: 'hw_74hc08',
    name: 'Quad 2-Input AND',
    partNumber: '74HC08 DIP-14',
    category: 'ICs',
    packageType: 'dip',
    pinCount: 14,
    colSpan: 7,
    straddlesTrench: true,
    voltageRating: '2V–6V',
    pins: [
      '1A', '1B', '1Y', '2A', '2B', '2Y', 'GND',
      '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC',
    ],
    accentColor: '#1e293b',
    description: 'High-speed CMOS quad 2-input AND logic gate DIP-14 package.',
  },
  {
    id: 'hw_mcp3008',
    name: '10-Bit SPI ADC',
    partNumber: 'MCP3008 DIP-16',
    category: 'ICs',
    packageType: 'dip',
    pinCount: 16,
    colSpan: 8,
    straddlesTrench: true,
    voltageRating: '2.7V–5.5V',
    pins: [
      'CH0', 'CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7',
      'DGND', 'CS', 'DIN', 'DOUT', 'CLK', 'AGND', 'VREF', 'VDD',
    ],
    accentColor: '#1e293b',
    description: '8-channel 10-bit successive-approximation ADC over SPI bus.',
  },

  // ── Power ────────────────────────────────────────────────────────────────
  {
    id: 'hw_lm7805',
    name: '5V Linear Regulator',
    partNumber: 'LM7805 TO-220',
    category: 'Power',
    packageType: 'three_pin',
    pinCount: 3,
    colSpan: 3,
    voltageRating: '7V–35V → 5V',
    pins: ['IN', 'GND', 'OUT'],
    accentColor: '#059669',
    description: '1.5A fixed +5V positive linear regulator for logic rails.',
  },
  {
    id: 'hw_ams1117',
    name: '3.3V LDO Regulator',
    partNumber: 'AMS1117-3.3',
    category: 'Power',
    packageType: 'three_pin',
    pinCount: 3,
    colSpan: 3,
    voltageRating: '4.5V–12V → 3.3V',
    pins: ['GND', 'VOUT', 'VIN'],
    accentColor: '#10b981',
    description: 'Low-dropout 800 mA 3.3V regulator for ESP32 / I2C sensors.',
  },
  {
    id: 'hw_mb102',
    name: 'Breadboard PSU',
    partNumber: 'MB102 3.3V/5V',
    category: 'Power',
    packageType: 'power_rail',
    pinCount: 4,
    colSpan: 4,
    voltageRating: '5V / 3.3V',
    pins: ['+5V', 'GND', '+3.3V', 'GND'],
    accentColor: '#16a34a',
    description: 'Dual-rail breadboard power module with jumper-selectable 3.3V/5V.',
  },
  {
    id: 'hw_lm2596',
    name: 'DC Buck Converter',
    partNumber: 'LM2596 Adj',
    category: 'Power',
    packageType: 'module',
    pinCount: 4,
    colSpan: 4,
    voltageRating: '4V–40V → Adj',
    pins: ['IN+', 'IN-', 'OUT+', 'OUT-'],
    accentColor: '#0d9488',
    description: 'High-efficiency 3A step-down switching regulator module.',
  },
  {
    id: 'hw_9v_battery',
    name: '9V Battery Snap',
    partNumber: 'PP3 9V DC',
    category: 'Power',
    packageType: 'two_pin',
    pinCount: 2,
    colSpan: 2,
    voltageRating: '9V DC',
    pins: ['+9V', 'GND'],
    accentColor: '#65a30d',
    description: 'Portable 9V DC battery header for breadboard power rails.',
  },
  {
    id: 'hw_cap_100uf',
    name: 'Decoupling Cap',
    partNumber: '100µF 25V',
    category: 'Power',
    packageType: 'two_pin',
    pinCount: 2,
    colSpan: 2,
    voltageRating: '25V',
    pins: ['+(ANODE)', '-(CATHODE)'],
    accentColor: '#047857',
    description: 'Electrolytic bulk bypass capacitor to smooth power rail ripple.',
  },
];

export function getHardwarePartSpec(partId: string): HardwarePartSpec | undefined {
  return HARDWARE_COMPONENTS_CATALOG.find((p) => p.id === partId);
}

export function filterHardwareParts(
  parts: ReadonlyArray<HardwarePartSpec>,
  category: 'All' | HardwareComponentCategory,
  searchQuery: string
): HardwarePartSpec[] {
  const q = searchQuery.trim().toLowerCase();
  return parts.filter((part) => {
    if (category !== 'All' && part.category !== category) return false;
    if (!q) return true;
    return (
      part.name.toLowerCase().includes(q) ||
      part.partNumber.toLowerCase().includes(q) ||
      part.category.toLowerCase().includes(q) ||
      part.description.toLowerCase().includes(q) ||
      part.voltageRating.toLowerCase().includes(q) ||
      part.pins.some((pin) => pin.toLowerCase().includes(q))
    );
  });
}

export function clampBreadboardCol(col: number, colSpan: number): number {
  const maxStart = Math.max(1, BREADBOARD_COLS - colSpan + 1);
  return Math.max(1, Math.min(maxStart, Math.round(col)));
}

export function computeBreadboardPinMappings(
  spec: HardwarePartSpec,
  row: BreadboardRow,
  col: number
): BreadboardPinMapping[] {
  const startCol = clampBreadboardCol(col, spec.colSpan);

  if (spec.straddlesTrench) {
    const half = Math.ceil(spec.pins.length / 2);
    const mappings: BreadboardPinMapping[] = [];
    // Bottom side of IC package (pins 1..half left-to-right on row F)
    for (let i = 0; i < half; i++) {
      const c = startCol + i;
      mappings.push({
        pinName: spec.pins[i] ?? `P${i + 1}`,
        row: 'F',
        col: c,
        coord: `F${c}`,
      });
    }
    // Top side of IC package (remaining pins right-to-left on row E, standard DIP numbering)
    for (let i = half; i < spec.pins.length; i++) {
      const offsetFromRight = i - half;
      const c = startCol + (spec.colSpan - 1 - offsetFromRight);
      mappings.push({
        pinName: spec.pins[i] ?? `P${i + 1}`,
        row: 'E',
        col: c,
        coord: `E${c}`,
      });
    }
    return mappings;
  }

  return spec.pins.map((pinName, idx) => {
    const c = Math.min(BREADBOARD_COLS, startCol + idx);
    return {
      pinName,
      row,
      col: c,
      coord: `${row}${c}`,
    };
  });
}

export function createBreadboardPlacement(
  partId: string,
  targetRow: BreadboardRow,
  targetCol: number,
  instanceId?: string
): PlacedBreadboardPart | null {
  const spec = getHardwarePartSpec(partId);
  if (!spec) return null;

  const col = clampBreadboardCol(targetCol, spec.colSpan);
  const row: BreadboardRow = spec.straddlesTrench ? 'E' : targetRow;
  const pinMappings = computeBreadboardPinMappings(spec, row, col);

  return {
    instanceId:
      instanceId ??
      `bb_${partId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    partId: spec.id,
    row,
    col,
    label: spec.partNumber.split(' ')[0],
    pinMappings,
  };
}

export function findNextAvailableBreadboardSlot(
  partId: string,
  existing: ReadonlyArray<PlacedBreadboardPart>
): { row: BreadboardRow; col: number } {
  const spec = getHardwarePartSpec(partId);
  if (!spec) return { row: 'C', col: 2 };

  const preferredRow: BreadboardRow = spec.straddlesTrench
    ? 'E'
    : spec.category === 'Power'
      ? 'B'
      : spec.category === 'Actuators'
        ? 'H'
        : 'C';

  // Scan columns for a non-overlapping spot on the preferred bank
  for (let c = 2; c <= BREADBOARD_COLS - spec.colSpan + 1; c += 1) {
    const candidateEnd = c + spec.colSpan - 1;
    const collides = existing.some((item) => {
      const itemSpec = getHardwarePartSpec(item.partId);
      const itemEnd = item.col + (itemSpec?.colSpan ?? 2) - 1;
      const sameBank =
        spec.straddlesTrench || itemSpec?.straddlesTrench
          ? true
          : BREADBOARD_TOP_ROWS.includes(preferredRow) === BREADBOARD_TOP_ROWS.includes(item.row);
      if (!sameBank) return false;
      return !(candidateEnd < item.col || c > itemEnd);
    });
    if (!collides) {
      return { row: preferredRow, col: c };
    }
  }

  return { row: preferredRow, col: 2 };
}
