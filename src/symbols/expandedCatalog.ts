import { DomainMode, PortDef } from '../types/circuit';

export interface ExpandedSymbolDef {
  id: string;
  name: string;
  shortName: string;
  domain: DomainMode;
  category: string;
  ports: PortDef[];
  defaults: Record<string, number | string | boolean>;
  defaultSize?: [number, number];
  meta?: {
    spec: string;
    wiring: string;
    sensing: string;
  };
}

export type SmdPackageCode = 'SOIC-8' | 'MSOP-10' | 'QFN-12' | 'SOIC-14' | 'QFN-16';

export interface SmdPackageInfo {
  packageCode: SmdPackageCode;
  pinCount: 8 | 10 | 12 | 14 | 16;
  accentColor: string;
  familyLabel: string;
}

export type ExpandedFluidGlyphKind =
  | 'hyd_pump'
  | 'hyd_cylinder'
  | 'hyd_motor'
  | 'hyd_valve_dir'
  | 'hyd_valve_press'
  | 'hyd_valve_flow'
  | 'hyd_accumulator'
  | 'hyd_filter_cooler'
  | 'hyd_sensor_acc'
  | 'pneu_source_prep'
  | 'pneu_cylinder'
  | 'pneu_gripper_rotary'
  | 'pneu_valve_dir'
  | 'pneu_logic_flow'
  | 'pneu_vacuum'
  | 'pneu_sensor_acc';

function makeDualSidePorts(leftLabels: string[], rightLabels: string[]): PortDef[] {
  const ports: PortDef[] = [];
  const leftCount = leftLabels.length;
  const rightCount = rightLabels.length;
  leftLabels.forEach((label, idx) => {
    const offset = Number(((idx + 0.5) / leftCount).toFixed(4));
    ports.push({ side: 'left', label, offset });
  });
  rightLabels.forEach((label, idx) => {
    const offset = Number(((idx + 0.5) / rightCount).toFixed(4));
    ports.push({ side: 'right', label, offset });
  });
  return ports;
}

const SMD_TIMER_SPECS = [
  'TLC555ID Precision CMOS Timer',
  'NE555DR General Purpose Timer',
  'LMC555CM Low-Power 3MHz Timer',
  'ICM7555IB Ultra-Low Current Timer',
  'MIC1555YM5 RC Oscillator Timer',
  'LM358DR Dual Op-Amp Comparator',
  'TL072IDR Low-Noise JFET Op-Amp',
  'OPA2134UA Audio Precision Op-Amp',
  'MCP6002T Rail-to-Rail Dual Op-Amp',
  'LM393DR Dual Voltage Comparator',
  'MAX44246 Low-Offset Precision Amp',
  'AD8605 Precision CMOS Op-Amp',
  'INA199A1 Current-Shunt Monitor',
  'TC4427A Dual 1.5A MOSFET Driver',
  'IR2104S Half-Bridge Gate Driver',
];

const SMD_ADC_SPECS = [
  'ADS1115 16-Bit 4-Ch I2C ADC',
  'ADS1015 12-Bit High-Speed I2C ADC',
  'MCP4728 Quad 12-Bit I2C DAC',
  'INA226 16-Bit Power/Current Monitor',
  'MAX31856 Thermocouple Digital Conv',
  'TMP117 High-Accuracy Temp Sensor IC',
  'ADXL345 3-Axis Digital Accelerometer',
  'MCP3204 12-Bit 4-Ch SPI SAR ADC',
  'DAC8552 Dual 16-Bit Rail-to-Rail DAC',
  'LTC2400 24-Bit Delta-Sigma ADC',
  'BH1750FVI Digital Ambient Light IC',
  'SHT40 Precision Humidity/Temp IC',
  'VL53L1X Time-of-Flight Laser IC',
  'MLX90614 IR Thermal Sensor IC',
  'BMP390 Barometric Pressure IC',
];

const SMD_PMIC_SPECS = [
  'TPS63020 High-Eff Buck-Boost PMIC',
  'TPS54331 3A Step-Down DC-DC Conv',
  'MP1584EN 3A 1.5MHz Buck Regulator',
  'BQ24075 Li-Ion Charger Power Path',
  'TPS61022 5V Boost Converter IC',
  'LM2596S-5.0 Switching Regulator',
  'LT3045 Ultra-Low Noise LDO PMIC',
  'ADP5054 Quad Buck Power Manager',
  'LTC3588 Energy Harvesting PMIC',
  'TPS25982 eFuse Hot-Swap Controller',
  'MAX77654 Multi-Rail Wearable PMIC',
  'IP5306 Power Bank Boost/Charge IC',
  'XL4015E1 5A Buck Converter IC',
  'MT3608 2A Step-Up Boost PMIC',
];

const SMD_LOGIC_SPECS = [
  '74HC00D Quad 2-Input NAND Gate',
  '74HC02D Quad 2-Input NOR Gate',
  '74HC04D Hex High-Speed Inverter',
  '74HC08D Quad 2-Input AND Gate',
  '74HC14D Hex Schmitt Trigger Inv',
  '74HC32D Quad 2-Input OR Gate',
  '74HC74D Dual D-Type Flip-Flop',
  '74HC86D Quad 2-Input XOR Gate',
  '74HC125D Quad 3-State Bus Buffer',
  '74HC132D Quad Schmitt NAND Gate',
  '74LVC1G08 Low-Voltage Logic Array',
  'CD4011BM Quad CMOS NAND Array',
  'CD4069UBM Hex Unbuffered Inverter',
  'SN74AHC00 High-Speed CMOS NAND',
  'MC74VHC08 High-Speed Quad AND',
];

const SMD_RF_IO_SPECS = [
  'ESP8285 Wi-Fi SoC Transceiver IC',
  'CC2540 2.4GHz BLE RF Transceiver',
  'nRF24L01+ 2.4GHz Wireless Radio IC',
  'SX1278 LoRa Sub-GHz RF Transceiver',
  '74HC595D 8-Bit Shift Register IC',
  '74HC165D Parallel-In Shift Register',
  'CD4051BM 8-Ch Analog Multiplexer',
  'PCA9685 16-Ch 12-Bit PWM Driver',
  'MCP23017 16-Bit I2C GPIO Expander',
  'MCP2515 CAN-Bus SPI Controller IC',
  'MAX3485E 3.3V RS-485 Transceiver',
  'CH340G USB-to-UART Bridge IC',
  'CP2102N USB-to-Serial Interface IC',
  'DRV8833 Dual H-Bridge Motor Driver',
  'TMC2209 Silent Stepper Driver IC',
];

const SMD_PACKAGE_LOOKUP: Record<string, SmdPackageInfo> = {};

/**
 * 143 Modern SMD ICs with authentic 8, 10, 12, 14, and 16-pin packages
 * (SOIC-8, MSOP-10, QFN-12, SOIC-14, QFN-16).
 */
export const EXPANDED_MODERN_SMD_SYMBOLS: ExpandedSymbolDef[] = Array.from(
  { length: 143 },
  (_, i) => {
    const num = i + 1;
    const padNum = String(num).padStart(3, '0');
    const id = `modern_smd_ic_${padNum}`;

    let packageCode: SmdPackageCode;
    let pinCount: 8 | 10 | 12 | 14 | 16;
    let ports: PortDef[];
    let defaultSize: [number, number];
    let domain: DomainMode;
    let name: string;
    let shortName: string;
    let accentColor: string;
    let familyLabel: string;
    let wiring: string;

    if (i < 30) {
      packageCode = 'SOIC-8';
      pinCount = 8;
      ports = makeDualSidePorts(
        ['GND', 'TRIG', 'OUT', 'RST'],
        ['CTRL', 'THR', 'DIS', 'VCC']
      );
      defaultSize = [108, 96];
      domain = 'electrical';
      const base = SMD_TIMER_SPECS[i % SMD_TIMER_SPECS.length];
      const rev = i < SMD_TIMER_SPECS.length ? '' : ' Rev-B';
      name = `${base}${rev} (SOIC-8)`;
      shortName = `TMR8-${padNum}`;
      accentColor = '#f59e0b';
      familyLabel = 'SOIC-8';
      wiring = '8-Pin SOIC: GND/TRIG/OUT/RST | CTRL/THR/DIS/VCC';
    } else if (i < 60) {
      packageCode = 'MSOP-10';
      pinCount = 10;
      ports = makeDualSidePorts(
        ['VDD', 'GND', 'AIN0', 'AIN1', 'AIN2'],
        ['AIN3', 'SCL', 'SDA', 'ALRT', 'VREF']
      );
      defaultSize = [116, 112];
      domain = 'electrical';
      const idx = i - 30;
      const base = SMD_ADC_SPECS[idx % SMD_ADC_SPECS.length];
      const rev = idx < SMD_ADC_SPECS.length ? '' : ' Pro';
      name = `${base}${rev} (MSOP-10)`;
      shortName = `ADC10-${padNum}`;
      accentColor = '#38bdf8';
      familyLabel = 'MSOP-10';
      wiring = '10-Pin MSOP: VDD/GND/AIN0..3 + I2C SCL/SDA/ALRT/VREF';
    } else if (i < 88) {
      packageCode = 'QFN-12';
      pinCount = 12;
      ports = makeDualSidePorts(
        ['VIN', 'EN', 'SW1', 'SW2', 'PGND', 'AGND'],
        ['VOUT', 'FB', 'PG', 'MODE', 'SYNC', 'VAUX']
      );
      defaultSize = [122, 128];
      domain = 'electrical';
      const idx = i - 60;
      const base = SMD_PMIC_SPECS[idx % SMD_PMIC_SPECS.length];
      const rev = idx < SMD_PMIC_SPECS.length ? '' : ' HV';
      name = `${base}${rev} (QFN-12)`;
      shortName = `PMIC12-${padNum}`;
      accentColor = '#fb7185';
      familyLabel = 'QFN-12';
      wiring = '12-Pin QFN: VIN/EN/SW1-2/GND -> VOUT/FB/PG/SYNC';
    } else if (i < 118) {
      packageCode = 'SOIC-14';
      pinCount = 14;
      ports = makeDualSidePorts(
        ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND'],
        ['3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC']
      );
      defaultSize = [126, 144];
      domain = 'digital';
      const idx = i - 88;
      const base = SMD_LOGIC_SPECS[idx % SMD_LOGIC_SPECS.length];
      const rev = idx < SMD_LOGIC_SPECS.length ? '' : ' SMD';
      name = `${base}${rev} (SOIC-14)`;
      shortName = `HC14-${padNum}`;
      accentColor = '#a78bfa';
      familyLabel = 'SOIC-14';
      wiring = '14-Pin SOIC: Gates 1..4 (A/B/Y) + VCC/GND';
    } else {
      packageCode = 'QFN-16';
      pinCount = 16;
      ports = makeDualSidePorts(
        ['VCC', 'GND', 'EN', 'TXD', 'RXD', 'SCK', 'MISO', 'MOSI'],
        ['CS', 'IO0', 'IO2', 'IO4', 'IO5', 'RST', 'ANT', 'LED']
      );
      defaultSize = [134, 160];
      domain = 'digital';
      const idx = i - 118;
      const base = SMD_RF_IO_SPECS[idx % SMD_RF_IO_SPECS.length];
      const rev = idx < SMD_RF_IO_SPECS.length ? '' : ' V2';
      name = `${base}${rev} (QFN-16)`;
      shortName = `IO16-${padNum}`;
      accentColor = '#2dd4bf';
      familyLabel = 'QFN-16';
      wiring = '16-Pin QFN: SPI/UART/GPIO + VCC/GND/RST/ANT';
    }

    SMD_PACKAGE_LOOKUP[id] = {
      packageCode,
      pinCount,
      accentColor,
      familyLabel,
    };

    return {
      id,
      name,
      shortName,
      domain,
      category: 'Modern SMD ICs',
      ports,
      defaults: { voltage: 3.3, pin_count: pinCount, package: packageCode },
      defaultSize,
      meta: {
        spec: `${packageCode} (${pinCount}-Pin) Surface Mount IC`,
        wiring,
        sensing: `${pinCount}-Pin SMD Package`,
      },
    };
  }
);

export function getExpandedSmdPackageInfo(type: string): SmdPackageInfo | null {
  return SMD_PACKAGE_LOOKUP[type] ?? null;
}

interface FluidSeed {
  id: string;
  name: string;
  shortName: string;
  category: string;
  glyph: ExpandedFluidGlyphKind;
  ports: PortDef[];
  defaults: Record<string, number | string | boolean>;
  defaultSize?: [number, number];
  spec: string;
}

const HYDRAULIC_SEEDS: FluidSeed[] = [
  // ---- HYDRAULIC SOURCES (12) ----
  {
    id: 'hyd_ext_axial_piston_pump',
    name: 'Axial Piston Swashplate Pump',
    shortName: 'Axial Pump',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }, { side: 'right', label: 'L' }],
    defaults: { running: true, pressure_max: 350, flow_rate: 65, rpm: 1800, displacement_cc: 45 },
    spec: '350 bar Variable Swashplate Axial Piston Pump w/ Case Drain',
  },
  {
    id: 'hyd_ext_bent_axis_pump',
    name: 'Bent-Axis Piston Pump',
    shortName: 'Bent-Axis',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }],
    defaults: { running: true, pressure_max: 400, flow_rate: 80, rpm: 1500, efficiency: 96 },
    spec: '400 bar Heavy-Duty Bent-Axis Piston Pump',
  },
  {
    id: 'hyd_ext_radial_piston_pump',
    name: 'Radial Piston High-Pressure Pump',
    shortName: 'Radial Pump',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }],
    defaults: { running: true, pressure_max: 600, flow_rate: 18, rpm: 1450 },
    spec: '600 bar Ultra-High Pressure Radial Piston Pump',
  },
  {
    id: 'hyd_ext_internal_gear_pump',
    name: 'Internal Crescent Gear Pump',
    shortName: 'Int. Gear',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }],
    defaults: { running: true, pressure_max: 250, flow_rate: 38, rpm: 1500 },
    spec: 'Low-Noise Internal Gear Hydraulic Pump',
  },
  {
    id: 'hyd_ext_screw_pump',
    name: 'Triple-Screw Quiet Hydraulic Pump',
    shortName: 'Screw Pump',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }],
    defaults: { running: true, pressure_max: 140, flow_rate: 95, rpm: 1800 },
    spec: 'Pulsation-Free Triple-Screw Lube & Hydraulic Pump',
  },
  {
    id: 'hyd_ext_hand_pump',
    name: 'Manual Emergency Hand Pump',
    shortName: 'Hand Pump',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }],
    defaults: { pressure_max: 300, flow_rate: 4, displacement_cc: 25 },
    spec: 'Double-Acting Emergency Manual Hydraulic Hand Pump',
  },
  {
    id: 'hyd_ext_tandem_gear_pump',
    name: 'Tandem Dual-Stage Gear Pump',
    shortName: 'Tandem Pump',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [
      { side: 'top', label: 'P1', offset: 0.28 },
      { side: 'top', label: 'P2', offset: 0.72 },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { running: true, pressure_max: 210, flow_rate: 55, rpm: 1500 },
    spec: 'Dual-Outlet Tandem Hydraulic Gear Pump',
  },
  {
    id: 'hyd_ext_load_sensing_pump',
    name: 'Load-Sensing Variable Pump (LS)',
    shortName: 'LS Pump',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }, { side: 'left', label: 'LS' }],
    defaults: { running: true, pressure_max: 280, flow_rate: 72, ls_margin_bar: 18 },
    spec: 'Pressure-Compensated Load-Sensing Pump',
  },
  {
    id: 'hyd_ext_pressure_intensifier',
    name: 'Hydraulic Pressure Intensifier (4:1)',
    shortName: 'Intensifier',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [
      { side: 'left', label: 'P_IN' },
      { side: 'right', label: 'P_HP' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { ratio: 4, pressure_max: 640, flow_rate: 12 },
    spec: '4:1 Inline Hydraulic Pressure Booster',
  },
  {
    id: 'hyd_ext_servo_power_pack',
    name: 'Electro-Hydraulic Servo Power Pack',
    shortName: 'Servo Pack',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }, { side: 'left', label: 'CMD' }],
    defaults: { running: true, pressure_max: 220, flow_rate: 45, rpm: 2400 },
    spec: 'Variable-Speed Servo Motor Hydraulic Power Pack',
  },
  {
    id: 'hyd_ext_hi_lo_pump',
    name: 'Hi-Lo Dual-Pressure Log Press Pump',
    shortName: 'Hi-Lo Pump',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }],
    defaults: { running: true, pressure_max: 250, flow_rate: 60, unloading_bar: 50 },
    spec: 'Two-Stage High-Flow / High-Pressure Press Pump',
  },
  {
    id: 'hyd_ext_charge_pump',
    name: 'Closed-Loop Charge Booster Pump',
    shortName: 'Charge Pump',
    category: 'Sources',
    glyph: 'hyd_pump',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }],
    defaults: { running: true, pressure_max: 30, flow_rate: 22, rpm: 1800 },
    spec: 'Hydrostatic Closed-Loop Replenishing Charge Pump',
  },

  // ---- HYDRAULIC ACTUATORS (12) ----
  {
    id: 'hyd_ext_tie_rod_cyl',
    name: 'NFPA Tie-Rod Hydraulic Cylinder',
    shortName: 'Tie-Rod Cyl',
    category: 'Actuators',
    glyph: 'hyd_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 80, rod_diameter: 36, stroke: 300, load_mass: 120 },
    defaultSize: [120, 64],
    spec: 'ISO 6020 / NFPA Heavy Tie-Rod Hydraulic Cylinder',
  },
  {
    id: 'hyd_ext_mill_duty_cyl',
    name: 'Mill-Duty Welded Hydraulic Cylinder',
    shortName: 'Mill Cyl',
    category: 'Actuators',
    glyph: 'hyd_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 125, rod_diameter: 56, stroke: 400, load_mass: 450 },
    defaultSize: [124, 64],
    spec: '250 bar Steel Mill Welded Cylinder',
  },
  {
    id: 'hyd_ext_double_rod_cyl',
    name: 'Double-Rod Through Hydraulic Cylinder',
    shortName: 'Dbl-Rod Cyl',
    category: 'Actuators',
    glyph: 'hyd_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 63, rod_diameter: 28, stroke: 250, load_mass: 80 },
    defaultSize: [126, 60],
    spec: 'Equal-Area Symmetric Double-Rod Cylinder',
  },
  {
    id: 'hyd_ext_tandem_cyl',
    name: 'Tandem High-Force Hydraulic Cylinder',
    shortName: 'Tandem Cyl',
    category: 'Actuators',
    glyph: 'hyd_cylinder',
    ports: [
      { side: 'bottom', label: 'A1', offset: 0.2 },
      { side: 'bottom', label: 'A2', offset: 0.5 },
      { side: 'bottom', label: 'B', offset: 0.8 },
    ],
    defaults: { bore: 80, rod_diameter: 36, stroke: 200, load_mass: 300 },
    defaultSize: [128, 64],
    spec: 'Dual-Piston Tandem Force Multiplier Cylinder',
  },
  {
    id: 'hyd_ext_hollow_jack_cyl',
    name: 'Hollow-Plunger Hydraulic Jack (700 bar)',
    shortName: 'Hollow Jack',
    category: 'Actuators',
    glyph: 'hyd_cylinder',
    ports: [{ side: 'bottom', label: 'A' }],
    defaults: { bore: 100, rod_diameter: 65, stroke: 150, load_mass: 1000 },
    defaultSize: [112, 64],
    spec: '700 bar Center-Hole Tensioning Jack',
  },
  {
    id: 'hyd_ext_servo_cyl_lvdt',
    name: 'Electro-Hydraulic Servo Cylinder w/ LVDT',
    shortName: 'Servo Cyl',
    category: 'Actuators',
    glyph: 'hyd_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
      { side: 'top', label: 'LVDT' },
    ],
    defaults: { bore: 63, rod_diameter: 32, stroke: 300, load_mass: 90 },
    defaultSize: [124, 68],
    spec: 'Closed-Loop Servo Cylinder with Integrated Position Sensor',
  },
  {
    id: 'hyd_ext_clamping_cyl',
    name: 'Hydraulic Swing-Clamp Workholding Cyl',
    shortName: 'Swing Clamp',
    category: 'Actuators',
    glyph: 'hyd_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.28 },
      { side: 'bottom', label: 'B', offset: 0.72 },
    ],
    defaults: { bore: 40, rod_diameter: 20, stroke: 45, load_mass: 35 },
    defaultSize: [108, 60],
    spec: '90° Rotating CNC Fixture Hydraulic Clamp',
  },
  {
    id: 'hyd_ext_rotary_vane_act',
    name: 'Hydraulic Rotary Vane Actuator (270°)',
    shortName: 'Hyd Vane',
    category: 'Actuators',
    glyph: 'hyd_motor',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { displacement_cc: 120, pressure_max: 210, angle_deg: 270 },
    spec: 'High-Torque 270° Hydraulic Semi-Rotary Actuator',
  },
  {
    id: 'hyd_ext_rack_pinion_act',
    name: 'Rack-and-Pinion Hydraulic Rotary Actuator',
    shortName: 'Rack Rotary',
    category: 'Actuators',
    glyph: 'hyd_motor',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { displacement_cc: 180, pressure_max: 250, angle_deg: 180 },
    spec: 'Zero-Backlash Dual-Rack Hydraulic Rotary Actuator',
  },
  {
    id: 'hyd_ext_radial_piston_motor',
    name: 'Radial Piston LSHT Hydraulic Motor',
    shortName: 'LSHT Motor',
    category: 'Actuators',
    glyph: 'hyd_motor',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }, { side: 'bottom', label: 'L' }],
    defaults: { displacement_cc: 400, pressure_max: 300, efficiency: 92 },
    spec: 'Low-Speed High-Torque 5-Star Radial Piston Motor',
  },
  {
    id: 'hyd_ext_gerotor_motor',
    name: 'Orbital Gerotor Hydraulic Motor',
    shortName: 'Gerotor Mot',
    category: 'Actuators',
    glyph: 'hyd_motor',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { displacement_cc: 160, pressure_max: 175, efficiency: 88 },
    spec: 'Compact Orbital Gerotor Conveyor/Winch Motor',
  },
  {
    id: 'hyd_ext_axial_piston_motor',
    name: 'Variable Axial Piston Hydraulic Motor',
    shortName: 'Var. Motor',
    category: 'Actuators',
    glyph: 'hyd_motor',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }, { side: 'bottom', label: 'L' }],
    defaults: { displacement_cc: 85, pressure_max: 380, efficiency: 95 },
    spec: 'High-Speed Bent-Axis Variable Hydraulic Motor',
  },

  // ---- HYDRAULIC DIRECTIONAL VALVES (14) ----
  {
    id: 'hyd_ext_4_3_tandem_valve',
    name: '4/3 Tandem-Center Solenoid Valve',
    shortName: '4/3 Tandem',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'top', label: 'A', offset: 0.28 },
      { side: 'top', label: 'B', offset: 0.72 },
      { side: 'bottom', label: 'P', offset: 0.28 },
      { side: 'bottom', label: 'T', offset: 0.72 },
    ],
    defaults: { position: 1, center_type: 'tandem', solenoid_a: 'Y1', solenoid_b: 'Y2' },
    defaultSize: [112, 60],
    spec: 'CETOP-03 4/3 Tandem-Center Pump-Unload Valve',
  },
  {
    id: 'hyd_ext_4_3_float_valve',
    name: '4/3 Float-Center Hydraulic Valve',
    shortName: '4/3 Float',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'top', label: 'A', offset: 0.28 },
      { side: 'top', label: 'B', offset: 0.72 },
      { side: 'bottom', label: 'P', offset: 0.28 },
      { side: 'bottom', label: 'T', offset: 0.72 },
    ],
    defaults: { position: 1, center_type: 'float', solenoid_a: 'Y1', solenoid_b: 'Y2' },
    defaultSize: [112, 60],
    spec: '4/3 Float-Center (A & B to Tank) Hydraulic Motor Valve',
  },
  {
    id: 'hyd_ext_4_3_open_valve',
    name: '4/3 Open-Center Hydraulic Valve',
    shortName: '4/3 Open',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'top', label: 'A', offset: 0.28 },
      { side: 'top', label: 'B', offset: 0.72 },
      { side: 'bottom', label: 'P', offset: 0.28 },
      { side: 'bottom', label: 'T', offset: 0.72 },
    ],
    defaults: { position: 1, center_type: 'open' },
    defaultSize: [112, 60],
    spec: '4/3 Open-Center All-Ports-Connected Valve',
  },
  {
    id: 'hyd_ext_4_3_servo_valve',
    name: '4/3 High-Response Servo Valve (Flapper)',
    shortName: 'Servo Valve',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'top', label: 'A', offset: 0.28 },
      { side: 'top', label: 'B', offset: 0.72 },
      { side: 'bottom', label: 'P', offset: 0.28 },
      { side: 'bottom', label: 'T', offset: 0.72 },
      { side: 'left', label: 'CMD' },
    ],
    defaults: { command: 0, bandwidth_hz: 120, flow_rate: 40 },
    defaultSize: [118, 64],
    spec: 'Nozzle-Flapper Electro-Hydraulic Servo Valve',
  },
  {
    id: 'hyd_ext_cartridge_2way',
    name: '2-Way Slip-In Logic Cartridge Valve',
    shortName: 'Cartridge 2W',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'left', label: 'A' },
      { side: 'bottom', label: 'B' },
      { side: 'top', label: 'X' },
    ],
    defaults: { area_ratio: 0.5, cracking_pressure: 2 },
    spec: 'DIN 24342 High-Flow 2-Way Slip-In Cartridge Element',
  },
  {
    id: 'hyd_ext_pilot_dir_4_3',
    name: 'Pilot-Operated 4/3 Heavy Spool Valve',
    shortName: 'Pilot 4/3',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'top', label: 'A', offset: 0.28 },
      { side: 'top', label: 'B', offset: 0.72 },
      { side: 'bottom', label: 'P', offset: 0.28 },
      { side: 'bottom', label: 'T', offset: 0.72 },
      { side: 'left', label: 'X' },
      { side: 'right', label: 'Y' },
    ],
    defaults: { position: 1, flow_rate: 250 },
    defaultSize: [118, 64],
    spec: 'CETOP-08 External Pilot-Operated High-Flow Valve',
  },
  {
    id: 'hyd_ext_lever_monoblock',
    name: 'Manual Lever 4/3 Monoblock Valve',
    shortName: 'Lever 4/3',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'top', label: 'A', offset: 0.28 },
      { side: 'top', label: 'B', offset: 0.72 },
      { side: 'bottom', label: 'P', offset: 0.28 },
      { side: 'bottom', label: 'T', offset: 0.72 },
    ],
    defaults: { position: 1, operator: 'lever' },
    defaultSize: [112, 60],
    spec: 'Mobile Hydraulic Manual Joystick Spool Valve',
  },
  {
    id: 'hyd_ext_regen_valve',
    name: 'Regenerative Rapid-Advance Valve',
    shortName: 'Regen Valve',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'top', label: 'A', offset: 0.28 },
      { side: 'top', label: 'B', offset: 0.72 },
      { side: 'bottom', label: 'P', offset: 0.28 },
      { side: 'bottom', label: 'T', offset: 0.72 },
    ],
    defaults: { position: 0, regen_cutoff_bar: 100 },
    defaultSize: [112, 60],
    spec: 'Differential Regenerative Rapid-Extend Valve',
  },
  {
    id: 'hyd_ext_prefill_valve',
    name: 'Hydraulic Press Pre-Fill Surge Valve',
    shortName: 'Pre-Fill',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'top', label: 'T' },
      { side: 'bottom', label: 'A' },
      { side: 'left', label: 'X' },
    ],
    defaults: { cracking_pressure: 0.5, flow_rate: 600 },
    spec: 'Large-Bore Press Gravity Pre-Fill & Decompression Valve',
  },
  {
    id: 'hyd_ext_decel_cam_valve',
    name: 'Cam-Operated Deceleration Valve',
    shortName: 'Decel Valve',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [{ side: 'left', label: 'P' }, { side: 'right', label: 'A' }],
    defaults: { opening: 100, roller_actuated: false },
    spec: 'Mechanical Roller-Cam Smooth End-Stroke Decelerator',
  },
  {
    id: 'hyd_ext_ball_shutoff',
    name: 'High-Pressure 2-Way Ball Shutoff Valve',
    shortName: 'Ball Valve',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [{ side: 'left', label: 'P' }, { side: 'right', label: 'A' }],
    defaults: { open: true, pressure_max: 500 },
    spec: '500 bar Manual Forged-Steel Isolation Ball Valve',
  },
  {
    id: 'hyd_ext_diverter_6_2',
    name: '6/2 Solenoid Selector Diverter Valve',
    shortName: '6/2 Diverter',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'left', label: 'P1', offset: 0.28 },
      { side: 'left', label: 'P2', offset: 0.72 },
      { side: 'top', label: 'A1', offset: 0.28 },
      { side: 'top', label: 'B1', offset: 0.72 },
      { side: 'bottom', label: 'A2', offset: 0.28 },
      { side: 'bottom', label: 'B2', offset: 0.72 },
    ],
    defaults: { position: 0, flow_rate: 80 },
    defaultSize: [116, 68],
    spec: '6-Port 2-Position Dual-Circuit Hydraulic Diverter',
  },
  {
    id: 'hyd_ext_manifold_4st',
    name: '4-Station CETOP-03 Subplate Manifold',
    shortName: 'Manifold 4S',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'left', label: 'P', offset: 0.3 },
      { side: 'left', label: 'T', offset: 0.7 },
      { side: 'top', label: 'S1', offset: 0.2 },
      { side: 'top', label: 'S2', offset: 0.4 },
      { side: 'top', label: 'S3', offset: 0.6 },
      { side: 'top', label: 'S4', offset: 0.8 },
    ],
    defaults: { stations: 4, pressure_max: 315 },
    defaultSize: [124, 64],
    spec: 'Parallel 4-Station Bar-Manifold Block w/ Relief Cavity',
  },
  {
    id: 'hyd_ext_manifold_6st',
    name: '6-Station CETOP-05 Heavy Manifold',
    shortName: 'Manifold 6S',
    category: 'Directional Valves',
    glyph: 'hyd_valve_dir',
    ports: [
      { side: 'left', label: 'P', offset: 0.3 },
      { side: 'left', label: 'T', offset: 0.7 },
      { side: 'top', label: 'S1', offset: 0.2 },
      { side: 'top', label: 'S2', offset: 0.5 },
      { side: 'top', label: 'S3', offset: 0.8 },
      { side: 'right', label: 'M' },
    ],
    defaults: { stations: 6, pressure_max: 350 },
    defaultSize: [128, 68],
    spec: 'Industrial 6-Station CETOP-05 Hydraulic Manifold',
  },

  // ---- HYDRAULIC PRESSURE & FLOW CONTROL (14) ----
  {
    id: 'hyd_ext_pilot_relief',
    name: 'Pilot-Operated Relief Valve w/ Vent',
    shortName: 'Pilot Relief',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_press',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'bottom', label: 'T' },
      { side: 'top', label: 'X' },
    ],
    defaults: { cracking_pressure: 180, vent_open: false },
    spec: 'Balanced-Piston Pilot Relief with Remote Vent Port',
  },
  {
    id: 'hyd_ext_prop_relief',
    name: 'Proportional Electro-Hydraulic Relief',
    shortName: 'Prop. Relief',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_press',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'bottom', label: 'T' },
      { side: 'right', label: 'CMD' },
    ],
    defaults: { cracking_pressure: 150, command: 50 },
    spec: '0-10V Proportional Pressure Relief Valve',
  },
  {
    id: 'hyd_ext_unloading_valve',
    name: 'Accumulator Unloading Relief Valve',
    shortName: 'Unloading',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_press',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'bottom', label: 'T' },
      { side: 'right', label: 'X' },
    ],
    defaults: { cracking_pressure: 160, cut_in_pct: 85 },
    spec: 'Pump-Unloading Accumulator Charging Valve',
  },
  {
    id: 'hyd_ext_brake_overcenter',
    name: 'Overcenter Motion-Control Brake Valve',
    shortName: 'Overcenter',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_press',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'right', label: 'A' },
      { side: 'bottom', label: 'X' },
    ],
    defaults: { cracking_pressure: 210, pilot_ratio: 3 },
    spec: '3:1 Pilot-Ratio Load-Holding Overcenter Valve',
  },
  {
    id: 'hyd_ext_dual_counterbalance',
    name: 'Dual Cross-Port Counterbalance Valve',
    shortName: 'Dual CBV',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_press',
    ports: [
      { side: 'bottom', label: 'V1', offset: 0.28 },
      { side: 'bottom', label: 'V2', offset: 0.72 },
      { side: 'top', label: 'C1', offset: 0.28 },
      { side: 'top', label: 'C2', offset: 0.72 },
    ],
    defaults: { cracking_pressure: 200, pilot_ratio: 4.5 },
    defaultSize: [108, 64],
    spec: 'Dual-Acting Crane/Boom Counterbalance Block',
  },
  {
    id: 'hyd_ext_dual_po_check',
    name: 'Dual Pilot-Operated Check Lock Block',
    shortName: 'Dual POCV',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_press',
    ports: [
      { side: 'bottom', label: 'V1', offset: 0.28 },
      { side: 'bottom', label: 'V2', offset: 0.72 },
      { side: 'top', label: 'C1', offset: 0.28 },
      { side: 'top', label: 'C2', offset: 0.72 },
    ],
    defaults: { cracking_pressure: 1.5, pilot_ratio: 4 },
    defaultSize: [108, 64],
    spec: 'Zero-Leakage Double Pilot Check Load-Lock Valve',
  },
  {
    id: 'hyd_ext_pc_flow_control',
    name: 'Pressure-Compensated Flow Control',
    shortName: 'PC Flow Ctrl',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_flow',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { flow_set_lpm: 25, opening: 60 },
    spec: '2-Way Pressure- & Temp-Compensated Flow Regulator',
  },
  {
    id: 'hyd_ext_3way_pc_flow',
    name: '3-Way Priority Flow Control Valve',
    shortName: 'Priority Flow',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_flow',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'right', label: 'REG' },
      { side: 'bottom', label: 'BYP' },
    ],
    defaults: { flow_set_lpm: 20, pressure_max: 250 },
    spec: 'Priority Regulated Flow + Excess Bypass Port',
  },
  {
    id: 'hyd_ext_flow_divider',
    name: '50/50 Spool Flow Divider / Combiner',
    shortName: 'Flow Divider',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_flow',
    ports: [
      { side: 'bottom', label: 'P' },
      { side: 'top', label: 'A', offset: 0.28 },
      { side: 'top', label: 'B', offset: 0.72 },
    ],
    defaults: { split_ratio: 50, flow_rate: 60 },
    spec: 'Synchronizing Dual-Cylinder 50:50 Flow Divider',
  },
  {
    id: 'hyd_ext_geared_divider',
    name: 'Precision Geared Rotary Flow Divider',
    shortName: 'Gear Divider',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_flow',
    ports: [
      { side: 'bottom', label: 'P' },
      { side: 'top', label: 'A', offset: 0.28 },
      { side: 'top', label: 'B', offset: 0.72 },
    ],
    defaults: { accuracy_pct: 98.5, flow_rate: 90 },
    spec: 'High-Accuracy Rotary Gear Synchronizing Divider',
  },
  {
    id: 'hyd_ext_prop_reducer',
    name: 'Proportional Pressure Reducing Valve',
    shortName: 'Prop. Reduc',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_press',
    ports: [
      { side: 'left', label: 'P' },
      { side: 'right', label: 'A' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { set_pressure: 80, command: 50 },
    spec: '3-Way Proportional Reducing/Relieving Valve',
  },
  {
    id: 'hyd_ext_hyd_shuttle',
    name: 'High-Pressure Hydraulic Shuttle Valve',
    shortName: 'Hyd Shuttle',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_flow',
    ports: [
      { side: 'left', label: 'X1' },
      { side: 'right', label: 'X2' },
      { side: 'top', label: 'LS' },
    ],
    defaults: { pressure_max: 350 },
    spec: 'Load-Sense High-Pressure Resolver Shuttle',
  },
  {
    id: 'hyd_ext_cushion_relief',
    name: 'Cross-Port Motor Cushion Relief Block',
    shortName: 'Cross Relief',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_press',
    ports: [
      { side: 'left', label: 'A1', offset: 0.28 },
      { side: 'left', label: 'B1', offset: 0.72 },
      { side: 'right', label: 'A2', offset: 0.28 },
      { side: 'right', label: 'B2', offset: 0.72 },
    ],
    defaults: { cracking_pressure: 190 },
    spec: 'Dual Anti-Shock Cross-Line Motor Relief',
  },
  {
    id: 'hyd_ext_hose_burst_valve',
    name: 'Velocity Fuse / Hose-Burst Safety Valve',
    shortName: 'Hose Fuse',
    category: 'Pressure & Flow',
    glyph: 'hyd_valve_flow',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { cutoff_flow_lpm: 45, tripped: false },
    spec: 'ISO 4413 Excess-Flow Pipe-Rupture Safety Valve',
  },

  // ---- HYDRAULIC CONDITIONING, ACCUMULATORS & SENSORS (18) ----
  {
    id: 'hyd_ext_piston_accum',
    name: 'High-Volume Piston Accumulator (20L)',
    shortName: 'Piston Acc.',
    category: 'Accessories',
    glyph: 'hyd_accumulator',
    ports: [{ side: 'bottom', label: 'P' }],
    defaults: { volume: 20, precharge: 110, pressure_max: 350 },
    spec: '20L Nitrogen-Charged Cylindrical Piston Accumulator',
  },
  {
    id: 'hyd_ext_diaphragm_accum',
    name: 'Compact Diaphragm Accumulator (1.4L)',
    shortName: 'Diaph. Acc.',
    category: 'Accessories',
    glyph: 'hyd_accumulator',
    ports: [{ side: 'bottom', label: 'P' }],
    defaults: { volume: 1.4, precharge: 60, pressure_max: 250 },
    spec: 'Welded Spherical Shock-Absorber Diaphragm Accumulator',
  },
  {
    id: 'hyd_ext_pulsation_damper',
    name: 'Inline Hydraulic Pulsation Damper',
    shortName: 'Pulse Damper',
    category: 'Accessories',
    glyph: 'hyd_accumulator',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { volume: 0.75, precharge: 90 },
    spec: 'Inline Pump Ripple & Water-Hammer Suppressor',
  },
  {
    id: 'hyd_ext_hp_inline_filter',
    name: 'High-Pressure Inline Filter (3 µm)',
    shortName: 'HP Filter',
    category: 'Accessories',
    glyph: 'hyd_filter_cooler',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { micron_rating: 3, bypass_bar: 6, clogging_pct: 12 },
    spec: '420 bar Servo-Grade 3-Micron Pressure Filter w/ Bypass',
  },
  {
    id: 'hyd_ext_return_filter',
    name: 'Tank-Top Return-Line Spin-On Filter',
    shortName: 'Return Filt.',
    category: 'Accessories',
    glyph: 'hyd_filter_cooler',
    ports: [{ side: 'left', label: 'A' }, { side: 'bottom', label: 'T' }],
    defaults: { micron_rating: 10, bypass_bar: 1.7 },
    spec: '10-Micron Return Filter with Magnetic Pre-Trap',
  },
  {
    id: 'hyd_ext_suction_strainer',
    name: 'Submerged Suction Mesh Strainer (125 µm)',
    shortName: 'Strainer',
    category: 'Accessories',
    glyph: 'hyd_filter_cooler',
    ports: [{ side: 'top', label: 'P' }, { side: 'bottom', label: 'T' }],
    defaults: { micron_rating: 125 },
    spec: '125-Micron Stainless Wire-Mesh Suction Strainer',
  },
  {
    id: 'hyd_ext_kidney_filter',
    name: 'Offline Kidney-Loop Filtration Cart',
    shortName: 'Kidney Loop',
    category: 'Accessories',
    glyph: 'hyd_filter_cooler',
    ports: [{ side: 'left', label: 'IN' }, { side: 'right', label: 'OUT' }],
    defaults: { micron_rating: 1, flow_rate: 15 },
    spec: '1-Micron Water-Removal Offline Conditioning Loop',
  },
  {
    id: 'hyd_ext_water_cooler',
    name: 'Water-Cooled Shell & Tube Oil Cooler',
    shortName: 'Water Cooler',
    category: 'Accessories',
    glyph: 'hyd_filter_cooler',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { cooling_kw: 25, target_temp_c: 45 },
    spec: '25 kW Brazed-Plate / Shell-Tube Oil Cooler',
  },
  {
    id: 'hyd_ext_air_blast_cooler',
    name: 'Air-Blast Fan Hydraulic Oil Cooler',
    shortName: 'Air Cooler',
    category: 'Accessories',
    glyph: 'hyd_filter_cooler',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { cooling_kw: 18, fan_on: true },
    spec: 'Electric Fan Finned Aluminum Hydraulic Oil Cooler',
  },
  {
    id: 'hyd_ext_tank_heater',
    name: 'Immersion Hydraulic Oil Tank Heater',
    shortName: 'Oil Heater',
    category: 'Accessories',
    glyph: 'hyd_filter_cooler',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { heating_kw: 3, setpoint_c: 35 },
    spec: 'Cold-Start Thermostatic Oil Pre-Heater',
  },
  {
    id: 'hyd_ext_thermal_bypass',
    name: 'Thermostatic Cooler Bypass Valve',
    shortName: 'Therm. Byp',
    category: 'Accessories',
    glyph: 'hyd_filter_cooler',
    ports: [
      { side: 'left', label: 'IN' },
      { side: 'right', label: 'CLR' },
      { side: 'bottom', label: 'T' },
    ],
    defaults: { crack_temp_c: 50 },
    spec: '50°C Wax-Element Oil Cooler Bypass Valve',
  },
  {
    id: 'hyd_ext_quick_coupling',
    name: 'Flat-Face Quick-Disconnect Coupling',
    shortName: 'QD Coupling',
    category: 'Accessories',
    glyph: 'hyd_sensor_acc',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { pressure_max: 350, coupled: true },
    spec: 'ISO 16028 Non-Spill Flat-Face Quick Coupling',
  },
  {
    id: 'hyd_ext_swivel_joint',
    name: '360° High-Pressure Rotary Swivel Joint',
    shortName: 'Swivel Joint',
    category: 'Accessories',
    glyph: 'hyd_sensor_acc',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { pressure_max: 400 },
    spec: 'Live-Swivel High-Pressure Hydraulic Hose Joint',
  },
  {
    id: 'hyd_ext_pressure_transducer',
    name: 'Electronic Pressure Transducer (4-20mA)',
    shortName: 'P-Transducer',
    category: 'Sensors',
    glyph: 'hyd_sensor_acc',
    ports: [{ side: 'bottom', label: 'P' }, { side: 'top', label: 'OUT' }],
    defaults: { range_bar: 400, output_ma: 4 },
    spec: '0-400 bar Stainless 4-20mA Pressure Transmitter',
  },
  {
    id: 'hyd_ext_turbine_flow_sensor',
    name: 'Inline Turbine Hydraulic Flow Sensor',
    shortName: 'Flow Sensor',
    category: 'Sensors',
    glyph: 'hyd_sensor_acc',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }, { side: 'top', label: 'OUT' }],
    defaults: { range_lpm: 150 },
    spec: 'High-Pressure Digital Turbine Flow Transmitter',
  },
  {
    id: 'hyd_ext_clogging_indicator',
    name: 'Differential Filter Clogging Switch',
    shortName: 'Clog Switch',
    category: 'Sensors',
    glyph: 'hyd_sensor_acc',
    ports: [{ side: 'left', label: 'P1' }, { side: 'right', label: 'P2' }, { side: 'top', label: 'ALRM' }],
    defaults: { delta_p_bar: 5 },
    spec: 'Visual + Electrical ΔP Filter Clogging Indicator',
  },
  {
    id: 'hyd_ext_oil_level_switch',
    name: 'Reservoir Oil Level & Temp Sight Switch',
    shortName: 'Level Switch',
    category: 'Sensors',
    glyph: 'hyd_sensor_acc',
    ports: [{ side: 'bottom', label: 'T' }, { side: 'top', label: 'ALRM' }],
    defaults: { level_pct: 82, temp_c: 42 },
    spec: 'Float Level + Thermal Cutoff Reservoir Monitor',
  },
  {
    id: 'hyd_ext_test_point',
    name: 'Minimess M16x2 Diagnostic Test Point',
    shortName: 'Test Point',
    category: 'Sensors',
    glyph: 'hyd_sensor_acc',
    ports: [{ side: 'bottom', label: 'P' }],
    defaults: { pressure_max: 630 },
    spec: '630 bar Live-Pressure Diagnostic Coupling Port',
  },
];

const PNEUMATIC_SEEDS: FluidSeed[] = [
  // ---- PNEUMATIC SOURCES & AIR PREPARATION (14) ----
  {
    id: 'pneu_ext_screw_compressor',
    name: 'Rotary Screw Plant Air Compressor',
    shortName: 'Screw Comp.',
    category: 'Sources',
    glyph: 'pneu_source_prep',
    ports: [{ side: 'top', label: 'P' }],
    defaults: { running: true, pressure_max: 10, flow_rate: 450 },
    spec: '10 bar Continuous-Duty Industrial Rotary Screw Compressor',
  },
  {
    id: 'pneu_ext_scroll_compressor',
    name: 'Oil-Free Medical/Lab Scroll Compressor',
    shortName: 'Scroll Comp.',
    category: 'Sources',
    glyph: 'pneu_source_prep',
    ports: [{ side: 'top', label: 'P' }],
    defaults: { running: true, pressure_max: 8, flow_rate: 180 },
    spec: 'ISO 8573-1 Class 0 Oil-Free Scroll Air Compressor',
  },
  {
    id: 'pneu_ext_refrig_dryer',
    name: 'Refrigerated Compressed Air Dryer',
    shortName: 'Refrig Dryer',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { dewpoint_c: 3, pressure_max: 12 },
    spec: '+3°C Pressure Dewpoint Refrigerated Air Dryer',
  },
  {
    id: 'pneu_ext_desiccant_dryer',
    name: 'Twin-Tower Desiccant Adsorption Dryer',
    shortName: 'Desic. Dryer',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { dewpoint_c: -40, pressure_max: 12 },
    spec: '-40°C Dewpoint Heatless Desiccant Air Dryer',
  },
  {
    id: 'pneu_ext_coalescing_filter',
    name: 'Coalescing Sub-Micron Air Filter (0.01µm)',
    shortName: 'Coalescer',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { micron_rating: 0.01 },
    spec: '0.01 µm Oil-Aerosol Coalescing Fine Filter',
  },
  {
    id: 'pneu_ext_carbon_filter',
    name: 'Activated Carbon Oil-Vapor Filter',
    shortName: 'Carbon Filt.',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { oil_vapor_mg: 0.003 },
    spec: 'Food/Cleanroom Activated Carbon Odor & Vapor Filter',
  },
  {
    id: 'pneu_ext_water_separator',
    name: 'Cyclone Bulk Water Separator',
    shortName: 'Water Sep.',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }, { side: 'bottom', label: 'D' }],
    defaults: { separation_pct: 99 },
    spec: 'Centrifugal Bulk Condensate Separator w/ Auto-Drain',
  },
  {
    id: 'pneu_ext_ep_regulator',
    name: 'Proportional Electro-Pneumatic Regulator',
    shortName: 'E/P Reg.',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
      { side: 'bottom', label: '3' },
      { side: 'top', label: 'CMD' },
    ],
    defaults: { set_pressure: 5, command: 50 },
    spec: '0-10V Closed-Loop Electronic Pressure Regulator',
  },
  {
    id: 'pneu_ext_soft_start_valve',
    name: 'Soft-Start & Fast-Dump Safety Valve',
    shortName: 'Soft-Start',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
      { side: 'bottom', label: '3' },
    ],
    defaults: { ramp_sec: 2.5, energized: true },
    spec: 'ISO 13849 Gradual Pressurization & Emergency Dump',
  },
  {
    id: 'pneu_ext_loto_shutoff',
    name: '3/2 Lockout-Tagout Manual Air Shutoff',
    shortName: 'LOTO 3/2',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
      { side: 'bottom', label: '3' },
    ],
    defaults: { open: true },
    spec: 'Padlockable OSHA Maintenance Exhaust Shutoff Valve',
  },
  {
    id: 'pneu_ext_oil_lubricator',
    name: 'Proportional Oil-Mist Air Lubricator',
    shortName: 'Lubricator',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { drip_rate: 4 },
    spec: 'Sight-Dome Proportional Pneumatic Tool Lubricator',
  },
  {
    id: 'pneu_ext_air_booster',
    name: '2:1 Pneumatic Pressure Booster Regulator',
    shortName: 'Air Booster',
    category: 'Sources',
    glyph: 'pneu_source_prep',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
      { side: 'bottom', label: '3' },
    ],
    defaults: { ratio: 2, pressure_max: 16 },
    spec: 'Self-Cycling 2:1 Local Compressed Air Pressure Booster',
  },
  {
    id: 'pneu_ext_dist_header',
    name: '6-Port Anodized Air Distribution Block',
    shortName: 'Air Header',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [
      { side: 'left', label: '1' },
      { side: 'top', label: '2A', offset: 0.2 },
      { side: 'top', label: '2B', offset: 0.5 },
      { side: 'top', label: '2C', offset: 0.8 },
      { side: 'right', label: '2D' },
    ],
    defaults: { pressure_max: 12 },
    spec: 'Anodized Aluminum Multi-Tap Pneumatic Header',
  },
  {
    id: 'pneu_ext_condensate_trap',
    name: 'Zero-Air-Loss Auto Condensate Drain',
    shortName: 'Auto Drain',
    category: 'Accessories',
    glyph: 'pneu_source_prep',
    ports: [{ side: 'top', label: 'IN' }, { side: 'bottom', label: 'DRN' }],
    defaults: { level_sensor: true },
    spec: 'Capacitive Zero-Loss Automatic Condensate Trap',
  },

  // ---- PNEUMATIC ACTUATORS & GRIPPERS (16) ----
  {
    id: 'pneu_ext_compact_iso_cyl',
    name: 'Compact ISO 21287 Air Cylinder',
    shortName: 'ISO Compact',
    category: 'Actuators',
    glyph: 'pneu_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 32, rod_diameter: 12, stroke: 50, load_mass: 3 },
    defaultSize: [108, 56],
    spec: 'Short-Stroke Magnetic Piston ISO 21287 Cylinder',
  },
  {
    id: 'pneu_ext_twin_rod_cyl',
    name: 'Twin-Rod Non-Rotating Guided Cylinder',
    shortName: 'Twin-Rod',
    category: 'Actuators',
    glyph: 'pneu_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 25, rod_diameter: 10, stroke: 100, load_mass: 5 },
    defaultSize: [116, 60],
    spec: 'Double-Force Anti-Rotation Twin-Piston Actuator',
  },
  {
    id: 'pneu_ext_slide_table',
    name: 'Precision Guided Pneumatic Slide Table',
    shortName: 'Slide Table',
    category: 'Actuators',
    glyph: 'pneu_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.25 },
      { side: 'bottom', label: 'B', offset: 0.75 },
    ],
    defaults: { bore: 20, stroke: 75, load_mass: 4 },
    defaultSize: [120, 58],
    spec: 'Linear Ball-Bearing Pick-and-Place Air Slide',
  },
  {
    id: 'pneu_ext_multi_pos_cyl',
    name: '3-Position Multi-Stop Pneumatic Cylinder',
    shortName: '3-Pos Cyl',
    category: 'Actuators',
    glyph: 'pneu_cylinder',
    ports: [
      { side: 'bottom', label: 'A1', offset: 0.2 },
      { side: 'bottom', label: 'A2', offset: 0.5 },
      { side: 'bottom', label: 'B', offset: 0.8 },
    ],
    defaults: { bore: 40, stroke: 150, load_mass: 6 },
    defaultSize: [124, 60],
    spec: 'Back-to-Back 3-Position Diverting Air Cylinder',
  },
  {
    id: 'pneu_ext_stopper_cyl',
    name: 'Conveyor Roller-Lever Stopper Cylinder',
    shortName: 'Stopper Cyl',
    category: 'Actuators',
    glyph: 'pneu_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.3 },
      { side: 'bottom', label: 'B', offset: 0.7 },
    ],
    defaults: { bore: 32, stroke: 30, load_mass: 15 },
    defaultSize: [104, 56],
    spec: 'Heavy Side-Load Pallet Stopper Air Cylinder',
  },
  {
    id: 'pneu_ext_swing_clamp',
    name: 'Pneumatic 90° Swing-Clamp Cylinder',
    shortName: 'Air Clamp',
    category: 'Actuators',
    glyph: 'pneu_cylinder',
    ports: [
      { side: 'bottom', label: 'A', offset: 0.3 },
      { side: 'bottom', label: 'B', offset: 0.7 },
    ],
    defaults: { bore: 25, stroke: 25, load_mass: 2 },
    spec: 'Automated Assembly Fixture Pneumatic Swing Clamp',
  },
  {
    id: 'pneu_ext_fluidic_muscle',
    name: 'Pneumatic Fluidic Muscle Actuator',
    shortName: 'Air Muscle',
    category: 'Actuators',
    glyph: 'pneu_cylinder',
    ports: [{ side: 'left', label: 'A' }],
    defaults: { bore: 20, stroke: 60, contraction_pct: 25 },
    spec: 'Aramid-Braided Contraction Membrane Actuator',
  },
  {
    id: 'pneu_ext_rotary_table',
    name: 'Pneumatic Rotary Indexing Table (180°)',
    shortName: 'Rotary Tbl',
    category: 'Actuators',
    glyph: 'pneu_gripper_rotary',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { angle_deg: 180, torque_nm: 8.5 },
    spec: 'Twin-Piston Rack-Pinion 0-180° Indexing Table',
  },
  {
    id: 'pneu_ext_vane_rotary',
    name: 'Semi-Rotary Pneumatic Vane Actuator',
    shortName: 'Air Vane',
    category: 'Actuators',
    glyph: 'pneu_gripper_rotary',
    ports: [{ side: 'left', label: 'A' }, { side: 'right', label: 'B' }],
    defaults: { angle_deg: 270, torque_nm: 4.2 },
    spec: 'Adjustable Swivel-Angle Pneumatic Vane Actuator',
  },
  {
    id: 'pneu_ext_parallel_gripper',
    name: 'Parallel 2-Jaw Precision Air Gripper',
    shortName: '2-Jaw Grip',
    category: 'Actuators',
    glyph: 'pneu_gripper_rotary',
    ports: [{ side: 'bottom', label: 'A', offset: 0.3 }, { side: 'bottom', label: 'B', offset: 0.7 }],
    defaults: { grip_force_n: 85, stroke: 16 },
    spec: 'T-Slot Guided Parallel Robotic Air Gripper',
  },
  {
    id: 'pneu_ext_angular_gripper',
    name: '180° Angular Toggle Air Gripper',
    shortName: '180° Grip',
    category: 'Actuators',
    glyph: 'pneu_gripper_rotary',
    ports: [{ side: 'bottom', label: 'A', offset: 0.3 }, { side: 'bottom', label: 'B', offset: 0.7 }],
    defaults: { grip_force_n: 60, angle_deg: 180 },
    spec: 'Wide-Opening 180° Angular Robotic Gripper',
  },
  {
    id: 'pneu_ext_3jaw_chuck',
    name: '3-Jaw Concentric Pneumatic Gripper Chuck',
    shortName: '3-Jaw Grip',
    category: 'Actuators',
    glyph: 'pneu_gripper_rotary',
    ports: [{ side: 'bottom', label: 'A', offset: 0.3 }, { side: 'bottom', label: 'B', offset: 0.7 }],
    defaults: { grip_force_n: 140, stroke: 12 },
    spec: 'Self-Centering 3-Point Cylindrical Part Gripper',
  },
  {
    id: 'pneu_ext_bernoulli_gripper',
    name: 'Bernoulli Non-Contact Wafer Air Gripper',
    shortName: 'Bernoulli',
    category: 'Actuators',
    glyph: 'pneu_vacuum',
    ports: [{ side: 'top', label: '1' }],
    defaults: { lift_force_n: 12, flow_rate: 45 },
    spec: 'Zero-Contact Vortex Air Cushion Handling Gripper',
  },
  {
    id: 'pneu_ext_bellows_pad',
    name: 'Multi-Bellows Vacuum Suction Cup',
    shortName: 'Bellows Cup',
    category: 'Actuators',
    glyph: 'pneu_vacuum',
    ports: [{ side: 'top', label: 'V' }],
    defaults: { diameter_mm: 50, vacuum_kpa: -80 },
    spec: '2.5-Fold Silicone Compensating Vacuum Suction Pad',
  },
  {
    id: 'pneu_ext_impact_hammer',
    name: 'Pneumatic Percussion Impact Hammer',
    shortName: 'Air Hammer',
    category: 'Actuators',
    glyph: 'pneu_cylinder',
    ports: [{ side: 'top', label: '1' }],
    defaults: { impact_j: 24, pressure_max: 6 },
    spec: 'Single-Blow Pneumatic Stamping / Hopper Knocker',
  },
  {
    id: 'pneu_ext_air_knife',
    name: 'Coanda Laminar Air Knife Blow-Off Nozzle',
    shortName: 'Air Knife',
    category: 'Actuators',
    glyph: 'pneu_vacuum',
    ports: [{ side: 'left', label: '1' }],
    defaults: { flow_rate: 120, pressure_max: 6 },
    spec: 'High-Velocity Air Curtain Drying & Blow-Off Bar',
  },

  // ---- PNEUMATIC DIRECTIONAL VALVES & LOGIC (22) ----
  {
    id: 'pneu_ext_5_2_single_sol',
    name: '5/2 Single-Solenoid Spring Return Valve',
    shortName: '5/2 S-Sol',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '4', offset: 0.28 },
      { side: 'top', label: '2', offset: 0.72 },
      { side: 'bottom', label: '5', offset: 0.2 },
      { side: 'bottom', label: '1', offset: 0.5 },
      { side: 'bottom', label: '3', offset: 0.8 },
    ],
    defaults: { position: 0, solenoid_a: 'Y1', spring_return: true },
    defaultSize: [112, 60],
    spec: 'ISO 5599 5/2 Monostable Pilot Solenoid Valve',
  },
  {
    id: 'pneu_ext_5_2_double_sol',
    name: '5/2 Double-Solenoid Impulse Valve',
    shortName: '5/2 D-Sol',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '4', offset: 0.28 },
      { side: 'top', label: '2', offset: 0.72 },
      { side: 'bottom', label: '5', offset: 0.2 },
      { side: 'bottom', label: '1', offset: 0.5 },
      { side: 'bottom', label: '3', offset: 0.8 },
    ],
    defaults: { position: 0, solenoid_a: 'Y1', solenoid_b: 'Y2' },
    defaultSize: [112, 60],
    spec: 'ISO 5599 5/2 Bistable Memory Double-Solenoid Valve',
  },
  {
    id: 'pneu_ext_5_3_closed_ctr',
    name: '5/3 Closed-Center Pneumatic Valve',
    shortName: '5/3 Closed',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '4', offset: 0.28 },
      { side: 'top', label: '2', offset: 0.72 },
      { side: 'bottom', label: '5', offset: 0.2 },
      { side: 'bottom', label: '1', offset: 0.5 },
      { side: 'bottom', label: '3', offset: 0.8 },
    ],
    defaults: { position: 1, center_type: 'closed' },
    defaultSize: [118, 60],
    spec: '5/3 All-Ports-Blocked Mid-Position Stop Valve',
  },
  {
    id: 'pneu_ext_5_3_exhaust_ctr',
    name: '5/3 Exhaust-Center Pneumatic Valve',
    shortName: '5/3 Exhaust',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '4', offset: 0.28 },
      { side: 'top', label: '2', offset: 0.72 },
      { side: 'bottom', label: '5', offset: 0.2 },
      { side: 'bottom', label: '1', offset: 0.5 },
      { side: 'bottom', label: '3', offset: 0.8 },
    ],
    defaults: { position: 1, center_type: 'exhaust' },
    defaultSize: [118, 60],
    spec: '5/3 Exhaust-Center Safe-De-Energize Valve',
  },
  {
    id: 'pneu_ext_5_3_press_ctr',
    name: '5/3 Pressure-Center Pneumatic Valve',
    shortName: '5/3 Press.',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '4', offset: 0.28 },
      { side: 'top', label: '2', offset: 0.72 },
      { side: 'bottom', label: '5', offset: 0.2 },
      { side: 'bottom', label: '1', offset: 0.5 },
      { side: 'bottom', label: '3', offset: 0.8 },
    ],
    defaults: { position: 1, center_type: 'pressure' },
    defaultSize: [118, 60],
    spec: '5/3 Pressurized-Center Rod-Balanced Valve',
  },
  {
    id: 'pneu_ext_3_2_palm_btn',
    name: '3/2 Palm Mushroom Pushbutton Valve',
    shortName: '3/2 Palm',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '2' },
      { side: 'bottom', label: '1', offset: 0.3 },
      { side: 'bottom', label: '3', offset: 0.7 },
    ],
    defaults: { position: 0, operator: 'mushroom' },
    spec: 'Panel-Mount Emergency/Start 3/2 Mushroom Air Valve',
  },
  {
    id: 'pneu_ext_3_2_foot_pedal',
    name: '3/2 Guarded Foot-Pedal Air Valve',
    shortName: '3/2 Pedal',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '2' },
      { side: 'bottom', label: '1', offset: 0.3 },
      { side: 'bottom', label: '3', offset: 0.7 },
    ],
    defaults: { position: 0, operator: 'pedal' },
    spec: 'Hands-Free Industrial Foot-Actuated 3/2 Valve',
  },
  {
    id: 'pneu_ext_3_2_lever_detent',
    name: '3/2 Manual Lever Detent Air Valve',
    shortName: '3/2 Lever',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '2' },
      { side: 'bottom', label: '1', offset: 0.3 },
      { side: 'bottom', label: '3', offset: 0.7 },
    ],
    defaults: { position: 0, operator: 'detent_lever' },
    spec: 'Maintained-Detent Hand Lever 3/2 Pneumatic Valve',
  },
  {
    id: 'pneu_ext_3_2_whisker_limit',
    name: '3/2 Omnidirectional Whisker Limit Valve',
    shortName: 'Whisker 3/2',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '2' },
      { side: 'bottom', label: '1', offset: 0.3 },
      { side: 'bottom', label: '3', offset: 0.7 },
    ],
    defaults: { position: 0, trigger_stroke: 95 },
    spec: 'Low-Force Spring-Whisker Pneumatic End-Limit Sensor',
  },
  {
    id: 'pneu_ext_3_2_idle_roller',
    name: '3/2 One-Way Idle-Return Roller Valve',
    shortName: 'Idle Roller',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '2' },
      { side: 'bottom', label: '1', offset: 0.3 },
      { side: 'bottom', label: '3', offset: 0.7 },
    ],
    defaults: { position: 0, one_way_trip: true },
    spec: 'Unidirectional Trip Cam 3/2 Pneumatic Limit Valve',
  },
  {
    id: 'pneu_ext_air_jet_prox',
    name: 'Pneumatic Back-Pressure Air-Jet Sensor',
    shortName: 'Air Jet',
    category: 'Sensors',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { detect_mm: 4, triggered: false },
    spec: 'Non-Contact Back-Pressure Air-Nozzle Presence Sensor',
  },
  {
    id: 'pneu_ext_valve_island_4',
    name: '4-Valve Fieldbus Pneumatic Valve Island',
    shortName: 'Valve Island',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'left', label: '1', offset: 0.3 },
      { side: 'left', label: '3', offset: 0.7 },
      { side: 'top', label: 'A1', offset: 0.2 },
      { side: 'top', label: 'A2', offset: 0.4 },
      { side: 'top', label: 'A3', offset: 0.6 },
      { side: 'top', label: 'A4', offset: 0.8 },
    ],
    defaults: { stations: 4, protocol: 'IO-Link' },
    defaultSize: [128, 64],
    spec: 'Modular 4-Station IO-Link/PROFINET Solenoid Valve Terminal',
  },
  {
    id: 'pneu_ext_prop_5_3_flow',
    name: '5/3 Proportional Pneumatic Flow Valve',
    shortName: 'Prop. 5/3',
    category: 'Directional Valves',
    glyph: 'pneu_valve_dir',
    ports: [
      { side: 'top', label: '4', offset: 0.28 },
      { side: 'top', label: '2', offset: 0.72 },
      { side: 'bottom', label: '1', offset: 0.5 },
      { side: 'left', label: 'CMD' },
    ],
    defaults: { command: 0, flow_rate: 700 },
    defaultSize: [116, 60],
    spec: 'Servo-Pneumatic Proportional Directional Control Valve',
  },
  {
    id: 'pneu_ext_logic_not',
    name: 'Pneumatic NOT Inverter Logic Module',
    shortName: 'Air NOT',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [
      { side: 'left', label: '1', offset: 0.28 },
      { side: 'left', label: '12', offset: 0.72 },
      { side: 'right', label: '2' },
    ],
    defaults: { inverted: true },
    spec: 'Sub-Base Pneumatic Boolean NOT Logic Gate',
  },
  {
    id: 'pneu_ext_logic_memory',
    name: 'Pneumatic SR Bistable Memory Module',
    shortName: 'Air Memory',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [
      { side: 'left', label: 'SET', offset: 0.28 },
      { side: 'left', label: 'RST', offset: 0.72 },
      { side: 'right', label: 'Q', offset: 0.28 },
      { side: 'right', label: 'NQ', offset: 0.72 },
    ],
    defaults: { latched: false },
    spec: 'All-Air Pneumatic Flip-Flop Memory Element',
  },
  {
    id: 'pneu_ext_two_hand_safety',
    name: 'Two-Hand Anti-Tie-Down Safety Block',
    shortName: '2-Hand Safe',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [
      { side: 'left', label: 'IN1', offset: 0.28 },
      { side: 'left', label: 'IN2', offset: 0.72 },
      { side: 'right', label: 'OUT' },
    ],
    defaults: { sync_window_ms: 500 },
    spec: 'ISO 13851 Simultaneous Two-Hand Press Safety Block',
  },
  {
    id: 'pneu_ext_pilot_lock_valve',
    name: 'Pilot-Operated Pneumatic Check Lock',
    shortName: 'Air PO Lock',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2' },
      { side: 'bottom', label: '12' },
    ],
    defaults: { cracking_pressure: 0.3 },
    spec: 'Vertical Load-Hold Pneumatic Pilot Check Valve',
  },
  {
    id: 'pneu_ext_exhaust_throttle',
    name: 'Combined Exhaust Throttle & Silencer',
    shortName: 'Exh. Throt',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [{ side: 'left', label: '1' }],
    defaults: { opening: 50, db_reduction: 24 },
    spec: 'Brass Needle Exhaust Speed Controller w/ Muffler',
  },
  {
    id: 'pneu_ext_banjo_flow_ctrl',
    name: '360° Swivel Banjo Meter-Out Flow Ctrl',
    shortName: 'Banjo Flow',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { opening: 45 },
    spec: 'Cylinder-Port Swivel Elbow One-Way Speed Controller',
  },
  {
    id: 'pneu_ext_inline_check',
    name: 'Inline Push-In Pneumatic Check Valve',
    shortName: 'Air Check',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { cracking_pressure: 0.15 },
    spec: 'Low-Cracking 8mm Push-to-Connect Non-Return Valve',
  },
  {
    id: 'pneu_ext_step_sequencer',
    name: '4-Step Pneumatic Cascade Sequencer',
    shortName: 'Step Seq.',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [
      { side: 'left', label: '1', offset: 0.25 },
      { side: 'left', label: 'STEP', offset: 0.75 },
      { side: 'right', label: 'S1', offset: 0.2 },
      { side: 'right', label: 'S2', offset: 0.4 },
      { side: 'right', label: 'S3', offset: 0.6 },
      { side: 'right', label: 'S4', offset: 0.8 },
    ],
    defaults: { active_step: 1 },
    defaultSize: [116, 76],
    spec: 'DIN-Rail 4-Stage Pneumatic Step-Counter Sequencer',
  },
  {
    id: 'pneu_ext_impulse_shaper',
    name: 'Pneumatic Rising-Edge Pulse Shaper',
    shortName: 'Edge Pulse',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { pulse_ms: 250 },
    spec: 'One-Shot Pneumatic Signal Differentiator (Signal Overlap Fix)',
  },

  // ---- PNEUMATIC VACUUM & INSTRUMENTATION (18) ----
  {
    id: 'pneu_ext_multistage_venturi',
    name: 'Multi-Stage Venturi Vacuum Ejector',
    shortName: 'Multi Vent.',
    category: 'Logic & Flow',
    glyph: 'pneu_vacuum',
    ports: [
      { side: 'left', label: '1' },
      { side: 'bottom', label: 'V' },
      { side: 'right', label: '3' },
    ],
    defaults: { vacuum_kpa: -88, flow_rate: 160 },
    spec: 'High-Suction 3-Nozzle Multi-Stage Vacuum Ejector',
  },
  {
    id: 'pneu_ext_smart_ejector',
    name: 'Smart Vacuum Ejector w/ Air-Save & Blow-Off',
    shortName: 'Smart Eject',
    category: 'Logic & Flow',
    glyph: 'pneu_vacuum',
    ports: [
      { side: 'left', label: '1' },
      { side: 'bottom', label: 'V' },
      { side: 'right', label: '3' },
      { side: 'top', label: 'IO' },
    ],
    defaults: { vacuum_kpa: -85, air_save: true, blow_off: false },
    spec: 'Integrated Solenoid + Vacuum Switch + Air-Saving Ejector',
  },
  {
    id: 'pneu_ext_vacuum_relief',
    name: 'Adjustable Vacuum Relief Regulator',
    shortName: 'Vac Relief',
    category: 'Logic & Flow',
    glyph: 'pneu_vacuum',
    ports: [{ side: 'left', label: 'V1' }, { side: 'right', label: 'V2' }],
    defaults: { vacuum_kpa: -55 },
    spec: 'Precision Vacuum Level Limiting Valve',
  },
  {
    id: 'pneu_ext_vacuum_check',
    name: 'Fail-Safe Vacuum Non-Return Valve',
    shortName: 'Vac Check',
    category: 'Logic & Flow',
    glyph: 'pneu_vacuum',
    ports: [{ side: 'left', label: 'V1' }, { side: 'right', label: 'V2' }],
    defaults: { hold_vacuum: true },
    spec: 'Power-Loss Load-Holding Vacuum Check Valve',
  },
  {
    id: 'pneu_ext_vacuum_filter',
    name: 'Transparent Inline Vacuum Particle Filter',
    shortName: 'Vac Filter',
    category: 'Accessories',
    glyph: 'pneu_vacuum',
    ports: [{ side: 'left', label: 'V1' }, { side: 'right', label: 'V2' }],
    defaults: { micron_rating: 10 },
    spec: '10-Micron Polycarbonate Inline Vacuum Cup Filter',
  },
  {
    id: 'pneu_ext_vacuum_switch',
    name: 'Digital OLED Vacuum Pressure Switch',
    shortName: 'Vac Switch',
    category: 'Sensors',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'bottom', label: 'V' }, { side: 'top', label: 'OUT' }],
    defaults: { threshold_kpa: -60 },
    spec: '-100 to 0 kPa Dual-Color Digital Vacuum Switch',
  },
  {
    id: 'pneu_ext_air_rotameter',
    name: 'Pneumatic Mass Air-Flow Rotameter',
    shortName: 'Air Flow',
    category: 'Sensors',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { range_lpm: 500 },
    spec: 'Thermal Mass Flow Digital Compressed Air Meter',
  },
  {
    id: 'pneu_ext_diff_pressure_gauge',
    name: 'Filter Differential Pressure Gauge (ΔP)',
    shortName: 'ΔP Gauge',
    category: 'Sensors',
    glyph: 'pneu_sensor_acc',
    ports: [
      { side: 'left', label: 'P1' },
      { side: 'right', label: 'P2' },
    ],
    defaults: { max_delta_bar: 2 },
    spec: 'Red/Green Zone Coalescing Filter ΔP Indicator Gauge',
  },
  {
    id: 'pneu_ext_bar_psi_gauge',
    name: 'Panel-Mount Dual Bar/PSI Manometer',
    shortName: 'Bar/PSI',
    category: 'Sensors',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'bottom', label: 'P' }],
    defaults: { range_bar: 10 },
    spec: '0-10 bar / 0-145 PSI Glycerin-Free Panel Gauge',
  },
  {
    id: 'pneu_ext_visual_lamp',
    name: 'Pneumatic Pop-Up Visual Indicator Lamp',
    shortName: 'Air Lamp',
    category: 'Sensors',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'bottom', label: '1' }],
    defaults: { color: 'green' },
    spec: 'Zero-Electricity Air-Actuated Panel Status Eye',
  },
  {
    id: 'pneu_ext_acoustic_whistle',
    name: 'Pneumatic Acoustic Alarm Whistle',
    shortName: 'Air Alarm',
    category: 'Sensors',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'bottom', label: '1' }],
    defaults: { spl_db: 95 },
    spec: '95 dB Intrinsically Safe All-Air Audible Alarm',
  },
  {
    id: 'pneu_ext_bulkhead_union',
    name: 'Push-to-Connect Bulkhead Panel Union',
    shortName: 'Bulkhead',
    category: 'Accessories',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { tube_od_mm: 8 },
    spec: '8mm OD Brass/PBT Enclosure Pass-Through Union',
  },
  {
    id: 'pneu_ext_y_splitter',
    name: 'Push-In Y-Branch Pneumatic Splitter',
    shortName: 'Y-Splitter',
    category: 'Accessories',
    glyph: 'pneu_sensor_acc',
    ports: [
      { side: 'left', label: '1' },
      { side: 'right', label: '2A', offset: 0.28 },
      { side: 'right', label: '2B', offset: 0.72 },
    ],
    defaults: { tube_od_mm: 8 },
    spec: '1-to-2 Quick Push-In Pneumatic Branch Fitting',
  },
  {
    id: 'pneu_ext_exhaust_collector',
    name: 'Centralized Exhaust Silencer Collector',
    shortName: 'Exh. Coll.',
    category: 'Accessories',
    glyph: 'pneu_sensor_acc',
    ports: [
      { side: 'top', label: 'E1', offset: 0.28 },
      { side: 'top', label: 'E2', offset: 0.72 },
    ],
    defaults: { db_reduction: 32 },
    spec: 'Cleanroom Sintered-Bronze Multi-Exhaust Muffler',
  },
  {
    id: 'pneu_ext_hose_reel',
    name: 'Retractable Polyurethane Air Hose Reel',
    shortName: 'Hose Reel',
    category: 'Accessories',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { length_m: 15, pressure_max: 12 },
    spec: '15m Spring-Retractable Workstation Air Line Reel',
  },
  {
    id: 'pneu_ext_blow_gun',
    name: 'OSHA Safety Venturi Air Blow Gun',
    shortName: 'Blow Gun',
    category: 'Accessories',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'left', label: '1' }],
    defaults: { nozzle_bar: 2.1 },
    spec: 'Dead-End Safe OSHA Compliant Air Cleaning Gun',
  },
  {
    id: 'pneu_ext_quick_coupler',
    name: 'ISO-B Safety Quick-Disconnect Coupler',
    shortName: 'Air Coupler',
    category: 'Accessories',
    glyph: 'pneu_sensor_acc',
    ports: [{ side: 'left', label: '1' }, { side: 'right', label: '2' }],
    defaults: { coupled: true },
    spec: 'Anti-Whip Push-Button Safety Pneumatic Quick Coupler',
  },
  {
    id: 'pneu_ext_pressure_amplif',
    name: 'Low-Pressure Pneumatic Signal Amplifier',
    shortName: 'Air Amp',
    category: 'Logic & Flow',
    glyph: 'pneu_logic_flow',
    ports: [
      { side: 'left', label: '1', offset: 0.28 },
      { side: 'left', label: 'SIG', offset: 0.72 },
      { side: 'right', label: '2' },
    ],
    defaults: { trigger_mbar: 20 },
    spec: '20 mbar Air-Jet Signal Step-Up Diaphragm Amplifier',
  },
];

const FLUID_GLYPH_LOOKUP: Record<string, { domain: 'hydraulic' | 'pneumatic'; glyph: ExpandedFluidGlyphKind }> = {};

export const EXPANDED_HYDRAULIC_SYMBOLS: ExpandedSymbolDef[] = HYDRAULIC_SEEDS.map((s) => {
  FLUID_GLYPH_LOOKUP[s.id] = { domain: 'hydraulic', glyph: s.glyph };
  return {
    id: s.id,
    name: s.name,
    shortName: s.shortName,
    domain: 'hydraulic',
    category: s.category,
    ports: s.ports,
    defaults: s.defaults,
    defaultSize: s.defaultSize ?? [96, 60],
    meta: {
      spec: s.spec,
      wiring: s.ports.map((p) => p.label).join(' / '),
      sensing: 'ISO 1219 Hydraulic Component',
    },
  };
});

export const EXPANDED_PNEUMATIC_SYMBOLS: ExpandedSymbolDef[] = PNEUMATIC_SEEDS.map((s) => {
  FLUID_GLYPH_LOOKUP[s.id] = { domain: 'pneumatic', glyph: s.glyph };
  return {
    id: s.id,
    name: s.name,
    shortName: s.shortName,
    domain: 'pneumatic',
    category: s.category,
    ports: s.ports,
    defaults: s.defaults,
    defaultSize: s.defaultSize ?? [96, 60],
    meta: {
      spec: s.spec,
      wiring: s.ports.map((p) => p.label).join(' / '),
      sensing: 'ISO 1219 Pneumatic Component',
    },
  };
});

export const EXPANDED_SMD_IDS: string[] = EXPANDED_MODERN_SMD_SYMBOLS.map((s) => s.id);
export const EXPANDED_HYDRAULIC_IDS: string[] = EXPANDED_HYDRAULIC_SYMBOLS.map((s) => s.id);
export const EXPANDED_PNEUMATIC_IDS: string[] = EXPANDED_PNEUMATIC_SYMBOLS.map((s) => s.id);

export function getExpandedFluidGlyphInfo(
  type: string
): { domain: 'hydraulic' | 'pneumatic'; glyph: ExpandedFluidGlyphKind } | null {
  return FLUID_GLYPH_LOOKUP[type] ?? null;
}
