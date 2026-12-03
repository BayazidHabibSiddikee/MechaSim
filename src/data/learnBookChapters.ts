export interface BookTableRow {
  term: string;
  detail: string;
}

export interface BookSection {
  heading: string;
  paragraphs: string[];
  steps?: string[];
  table?: {
    columns: [string, string];
    rows: BookTableRow[];
  };
  tip?: string;
}

export interface LearnChapter {
  id: string;
  chapterNumber: number;
  title: string;
  subtitle: string;
  readingTime: string;
  summary: string;
  sections: BookSection[];
  examples?: Array<{
    presetId: string;
    label: string;
    description: string;
  }>;
}

export const LEARN_BOOK_CHAPTERS: LearnChapter[] = [
  {
    id: 'workbench-anatomy',
    chapterNumber: 1,
    title: 'Welcome & Workbench Anatomy',
    subtitle: 'Understanding the four-zone CAD workspace, domain selector, and visual themes',
    readingTime: '3 min',
    summary:
      'MechaSim (From Simulation To Creation) is a multi-domain mechatronics engineering environment uniting Hydraulic, Pneumatic, Electrical, Digital Logic, PLC Ladder, Microcontroller Firmware, and 3D Digital Twin views inside a single synchronized workspace.',
    sections: [
      {
        heading: '1.1 What Is Inside MechaSim',
        paragraphs: [
          'Every project in MechaSim runs on real-time coupled physics solvers. Fluid lines calculate nodal pressure (bar) and volumetric flow (L/min); mechanical actuators integrate Newton’s second law (F = P · A − F_load − F_friction) at deterministic frame steps; electrical networks solve AC/DC voltages, branch currents, impedance, and breaker trips; and programmable PLC or microcontroller cores execute real scan cycles.',
          'Rather than separating hydraulic design from electronics or software, you can inspect a single domain cleanly or switch to Master mode to wire 24 V relays, Arduino/ESP32 microcontrollers, PLC outputs, and hydraulic solenoids on the exact same drawing.',
        ],
      },
      {
        heading: '1.2 The Four Workspace Zones',
        paragraphs: [
          'The screen is organized around a central drawing viewport surrounded by collapsible engineering drawers so your schematic always stays dominant.',
        ],
        table: {
          columns: ['Workspace Zone', 'Purpose & Controls'],
          rows: [
            {
              term: 'Top Command Toolbar',
              detail:
                'Domain mode selector (Hydraulic, Pneumatic, Electrical, Master), File menu & Presets, Undo/Redo, Tools (Select V, Wire W, Place P, Actuate A, Delete X), Simulation Play/Pause/Step/Reset, Speed (0.5x–4x), and View Switcher (2D / Split / 3D / PLC).',
            },
            {
              term: 'Left Panel (Symbols / Files)',
              detail:
                'Switch between the filtered ISO/IEC Symbol Library (searchable by category or domain) and the Project Explorer managing open schematic sheets, 3D CAD assets, and project snapshots.',
            },
            {
              term: 'Central Viewport',
              detail:
                'Interactive 2D SVG schematic sheet, 3D WebGL Digital Twin mechanical assembly, Side-by-Side Split view, or IEC 61131-3 Ladder Editor.',
            },
            {
              term: 'Right Inspector & Bottom Bar',
              detail:
                'Context-sensitive Properties Panel for sizing bore/stroke/pressure/resistance and injecting diagnostic faults. Bottom bar toggles Panels, 5 UI Themes, Simulation Scope, Parts List (BOM), Settings, Diagnostics, and this Learn Handbook.',
            },
          ],
        },
      },
      {
        heading: '1.3 Domain Filter vs. Master Mode',
        paragraphs: [
          'Use the Domain dropdown at the top-left of the toolbar to keep the Left Symbol Library focused. Selecting Hydraulic displays pumps, directional valves, relief valves, accumulators, and hydraulic cylinders; Pneumatic displays compressors, FRL units, silencers, and pneumatic actuators; Electrical displays AC/DC supplies, R/L/C passives, power electronics, Proteus-style sensors, meters, and microcontrollers.',
          'When building electro-hydraulic or PLC-controlled rigs, choose Master (All Systems) so every domain symbol family appears cleanly grouped side by side.',
        ],
        tip: 'Press F1 at any time for a compact keyboard cheat sheet, or use the 5-swatch selector in the bottom bar to switch between Dark Engineering, Light Paper, Blueprint CAD, High-Contrast Lab, and Warm Studio themes.',
      },
    ],
    examples: [
      {
        presetId: 'hydraulic_double_acting',
        label: 'Load Double-Acting Hydraulic Rig',
        description: 'Open a ready-to-run gear pump, 4/2 valve, pressure gauge, tank, and cylinder schematic.',
      },
    ],
  },
  {
    id: 'drafting-wiring-safety',
    chapterNumber: 2,
    title: 'Drafting, Orthogonal Wiring & Safety Rules',
    subtitle: 'Placing components, routing T-junctions & bridge arcs, and cross-domain fault protection',
    readingTime: '4 min',
    summary:
      'Clean ISO 1219 and IEC schematics rely on snap-to-grid alignment, orthogonal multi-waypoint routing, unambiguous T-junction dots, and automatic validation against unsafe fluid/electrical cross-connections.',
    sections: [
      {
        heading: '2.1 Placing, Selecting & Rotating Components',
        paragraphs: [
          'Click any symbol in the Left Panel to enter Place mode (P), then click on the canvas to drop it aligned to the active grid. Hold Shift while clicking to stamp multiple copies quickly. You can also drag symbols directly from the library onto the grid.',
        ],
        steps: [
          'Press V (Select) to drag components, box-select groups, or edit wire connections.',
          'Press R to rotate the selected component in 90-degree increments around its center.',
          'Use Ctrl+D to duplicate a component with its tuned parameters, or Del/Backspace to remove it.',
          'Double-click any directional valve, push button, or breaker in Select mode—or single-click in Actuate mode (A)—to toggle its state live.',
        ],
      },
      {
        heading: '2.2 Routing Wires, Hoses & T-Junctions',
        paragraphs: [
          'You do not need to switch out of Select mode to wire: hover over any port dot until it glows green, then drag directly to a target port or onto an existing line to create an electrical or fluid T-junction.',
          'MechaSim draws solid junction dots strictly at true branch tees and renders semicircular bridge hop-overs wherever unrelated lines cross without connecting.',
        ],
        table: {
          columns: ['Wiring Action', 'How It Works'],
          rows: [
            {
              term: 'Direct Drag-Wire',
              detail: 'In Select mode (V), pointer-down on any port and drag to another port or wire segment.',
            },
            {
              term: 'Waypoint Routing (W)',
              detail: 'In Wire mode, click a start port, click intermediate corner waypoints, and finish on a target port.',
            },
            {
              term: 'Wire-to-Wire T-Tap',
              detail: 'Drop a wire end onto any existing line of the same medium to insert a live tee junction dot.',
            },
            {
              term: 'Live Flow Chevrons',
              detail: 'During simulation, active hoses and conductors display animated flow/current pulses plus directional chevrons.',
            },
          ],
        },
      },
      {
        heading: '2.3 Cross-Domain Medium Mismatch Detection',
        paragraphs: [
          'Just like industrial CAD safety checkers and FluidSIM 5 diagnostics, connecting a hydraulic or pneumatic fluid port to an electrical copper conductor—or mixing pressurized oil ports with compressed air lines—triggers an immediate red fault connection with a MEDIUM MISMATCH badge and blocks unsafe actuation.',
          'Always bridge control and fluid domains properly using Solenoid Actuators (tag Y1), Limit/Reed Switches, Pressure Switches, or Relay Contacts.',
        ],
      },
    ],
  },
  {
    id: 'hydraulic-pneumatic-physics',
    chapterNumber: 3,
    title: 'Hydraulic & Pneumatic Physics Engine',
    subtitle: 'Pumps, compressors, 2/2–5/3 valve centers, relief protection, and cylinder dynamics',
    readingTime: '5 min',
    summary:
      'Explore how pressure, flow rate, valve center configurations, throttle restrictions, and cylinder bore/rod geometry interact in the pure FluidSolver and MechanicalSolver.',
    sections: [
      {
        heading: '3.1 Sources, Reservoirs & Conditioning',
        paragraphs: [
          'Hydraulic circuits begin with a Gear, Vane, Piston, or Variable Pump drawing from a Tank (0 bar atmospheric return) and protected by a Pressure Relief Valve. Pneumatic circuits use a Compressor or Air Supply coupled to an FRL Air Service Unit, venting return ports cleanly through Exhaust Silencers.',
        ],
        table: {
          columns: ['Element', 'Physical Role & Key Parameters'],
          rows: [
            {
              term: 'Hydraulic Pump / Air Supply',
              detail: 'Sets maximum pressure limit (bar), nominal flow (L/min), shaft RPM, and volumetric efficiency (η%).',
            },
            {
              term: 'Pressure Relief Valve',
              detail: 'Stays shut below Cracking Pressure (bar), then opens smoothly to Tank above setpoint to cap system pressure.',
            },
            {
              term: 'Throttle / One-Way Flow Control',
              detail: 'Meter-in or meter-out speed regulation by throttling Kv in one direction while bypassing freely through a check ball in reverse.',
            },
            {
              term: 'Hydraulic Accumulator',
              detail: 'Stores pressurized oil against pre-charge gas pressure to damp spikes and supply emergency holding flow.',
            },
          ],
        },
      },
      {
        heading: '3.2 Directional Valve Center Types',
        paragraphs: [
          'Multi-position 4/3 and 5/3 valves feature selectable neutral centers in the Properties Panel:',
        ],
        table: {
          columns: ['Center Type', 'Neutral Spool Behavior (A, B, P, T/R)'],
          rows: [
            {
              term: 'Closed Center',
              detail: 'All ports (P, A, B, T) blocked in neutral—holds actuator load rigidly while pump builds relief pressure.',
            },
            {
              term: 'Tandem Center',
              detail: 'A and B are blocked to lock the cylinder, while P unloads directly to T at near-zero backpressure.',
            },
            {
              term: 'Open Center',
              detail: 'P, A, B, and T all interconnected—frees the actuator and unloads the pump simultaneously.',
            },
            {
              term: 'Float Center',
              detail: 'P blocked while A and B vent to T—allows external loads to back-drive the cylinder freely.',
            },
          ],
        },
      },
      {
        heading: '3.3 Actuators & Solenoid Tag Linking',
        paragraphs: [
          'Cylinder force obeys F = P_A · A_bore − P_B · A_annular. Adjusting Bore Diameter (mm), Rod Diameter (mm), Stroke (mm), Moving Mass (kg), and External Load (N) in the Properties Panel changes real acceleration, velocity, and stall pressure.',
          'To actuate any directional valve electrically, set a Solenoid Tag such as Y1 or Y2 on the valve (and on the matching Electrical Solenoid Coil). When the electrical coil receives voltage above its pull-in threshold, the valve shifts automatically.',
        ],
        tip: 'In single-acting spring-return pneumatic cylinders, try adding a One-Way Flow Control valve on the exhaust path to smooth out fast piston slam (meter-out throttling).',
      },
    ],
    examples: [
      {
        presetId: 'pneumatic_single_acting',
        label: 'Load Pneumatic Throttle Cylinder',
        description: 'Compressed air supply, 3/2 valve, silencer, and metered single-acting cylinder.',
      },
      {
        presetId: 'relief_check_protection',
        label: 'Load Relief Valve & Motor Loop',
        description: 'High-pressure relief valve protecting a 4/3 closed-center hydraulic motor circuit.',
      },
    ],
  },
  {
    id: 'electrical-power-sensors',
    chapterNumber: 4,
    title: 'Electrical AC/DC, Power Electronics & Sensors',
    subtitle: 'Kirchhoff nodal analysis, RLC impedance, rectifiers, VFDs, and Proteus-style sensors',
    readingTime: '5 min',
    summary:
      'Build control ladders, AC/DC power stages, full-wave rectifiers, protective breakers, and closed-loop sensor feedback using real electrical nodal equations.',
    sections: [
      {
        heading: '4.1 Power Supplies, Passives & Protection',
        paragraphs: [
          'Electrical circuits use either 24 V DC / 0 V IEC Rails, adjustable DC Bench Supplies, Batteries, Single-Phase AC Sources (adjustable Vrms and Hz), or 3-Phase Supplies. Add Resistors (Ω), Inductors (mH, inductive reactance XL = 2πfL), and Capacitors (µF, capacitive reactance XC = 1/(2πfC)) alongside Diodes, Bridge Rectifiers, Transformers, and Voltage Regulators.',
          'Place Fuses or Miniature Circuit Breakers (MCBs) upstream of heavy loads or experimental shorts: when branch current exceeds the configured trip rating (A), the protective device opens automatically until reset.',
        ],
      },
      {
        heading: '4.2 Power Switching & Precision Instrumentation',
        paragraphs: [
          'Drive high-current coils, motors, or heaters safely through Relays (Coil K1 linked by tag to NO/NC Contacts K1), Solid-State Relays (SSR), 2-Channel Opto-Relay Modules, Buck Converters, or Variable Frequency Drives (VFDs).',
          'Measure live voltage, current, real power (W), and resistance directly on schematic wires using panel Ammeters, Voltmeters, Wattmeters, and Digital Multimeters.',
        ],
      },
      {
        heading: '4.3 Industrial & Proteus-Grade Embedded Sensors',
        paragraphs: [
          'MechaSim includes mechanical cylinder Limit/Reed Switches plus non-contact Proteus-style sensors whose detection thresholds react in real time when you adjust Target Distance (mm) or Ambient Values in the Properties Panel:',
        ],
        table: {
          columns: ['Sensor Family', 'Physical Stimulus & Output Behavior'],
          rows: [
            {
              term: 'Inductive / Capacitive / Optical Proximity',
              detail: 'Energizes 24 V/5 V PNP/NPN output when simulated target distance enters the sensing range (mm).',
            },
            {
              term: 'Ultrasonic & IR Obstacle Sensors',
              detail: 'Detects object distance across 20–4000 mm; emits both switched digital trigger and proportional analog feedback.',
            },
            {
              term: 'PIR Motion, LDR Light, LM35 Temp & Hall',
              detail: 'Respond to motion state, Lux illumination, temperature (°C), or magnetic flux—ideal for Arduino/ESP32 inputs.',
            },
            {
              term: 'Cylinder Reed Switches (a0, a1)',
              detail: 'Link tag & position (mm) to any cylinder stroke so contacts trip cleanly at retracted or extended end-stops.',
            },
          ],
        },
      },
    ],
    examples: [
      {
        presetId: 'ac_rectifier_scope_lab',
        label: 'Load AC Rectifier & Scope Lab',
        description: '24 V 50 Hz AC source, MCB breaker, Graetz diode bridge, filter capacitor, wattmeter, and LED load.',
      },
      {
        presetId: 'electro_hydraulic_solenoid',
        label: 'Load Electro-Hydraulic Solenoid',
        description: '24 V relay latching K1 driving hydraulic solenoid Y1 with accumulator support.',
      },
    ],
  },
  {
    id: 'plc-and-microcontrollers',
    chapterNumber: 5,
    title: 'IEC 61131-3 PLC Ladder & Microcontrollers',
    subtitle: 'Programming the Compact 8I/8O PLC and flashing C++ firmware on Arduino, ESP32 & STM32',
    readingTime: '5 min',
    summary:
      'Automate sequential pneumatic cycles with IEC 61131-3 Ladder Logic or write and compile real C++ sketches inside the built-in Microcontroller IDE.',
    sections: [
      {
        heading: '5.1 Compact 8I/8O PLC & Ladder Editor',
        paragraphs: [
          'Drop a PLC 8I/8O controller onto the sheet, wire sensors/push-buttons to physical input terminals I0.0–I0.7, and wire lamps, relays, or solenoid valves to output terminals Q0.0–Q0.7. Double-clicking the PLC (or clicking Open Ladder Editor in the Properties Panel) switches to the live Ladder Rung & Timing Diagram view.',
        ],
        steps: [
          'Add rungs using NO Contacts (XIC), NC Contacts (XIO), Output Coils (OTE), Set/Reset latches (SR), On-Delay Timers (TON), and Up Counters (CTU).',
          'Start Simulation (F5): energized rungs glow live, timers count elapsed ms in real time, and I/O LEDs mirror physical terminal voltages.',
          'Inspect the Timing Diagram panel underneath the ladder rungs to verify A+ A− sequence handshakes and dead-times.',
        ],
      },
      {
        heading: '5.2 Real-Code Microcontrollers (ATmega328P / ESP32 / STM32)',
        paragraphs: [
          'Select an Arduino Uno (ATmega328P), ESP32 DevKit, or STM32 Nucleo/BluePill from the Electrical -> Microcontrollers category, then click Open MCU C++ IDE in the Properties Panel.',
          'The MCU runtime parses and executes your setup() and loop() code—supporting pinMode(), digitalRead(), digitalWrite(), analogRead(), analogWrite() PWM duty cycles, delay(), millis(), Serial.println(), and if/else state machines—while driving physical schematic GPIO pins and lighting onboard TX/RX/Status LEDs.',
        ],
        tip: 'For safe high-voltage or 24 V hydraulic solenoid switching from 3.3 V/5 V GPIO pins, route MCU outputs into the 2-Ch Opto-Isolated Relay Module IN1/IN2 ports, and switch the 24 V solenoid load across the relay COM/NO terminals.',
      },
    ],
    examples: [
      {
        presetId: 'plc_electro_pneumatic_cycle',
        label: 'Load PLC Auto Cycle (A+ A−)',
        description: 'PLC 8I/8O reading reed switches a0/a1 to cycle a 5/2 bistable pneumatic cylinder.',
      },
      {
        presetId: 'arduino_opto_relay_lab',
        label: 'Load Arduino Opto-Relay Lab',
        description: 'ATmega328P running C++ firmware wired into a 2-channel opto-relay and panel LEDs.',
      },
      {
        presetId: 'esp32_relay_hydraulic',
        label: 'Load ESP32 Hydraulic Rig',
        description: 'ESP32 firmware controlling a 24 V hydraulic valve solenoid and status lamp.',
      },
    ],
  },
  {
    id: 'diagnostics-faults-bom',
    chapterNumber: 6,
    title: 'Diagnostics, Fault Simulation & Parts List',
    subtitle: 'Troubleshooting training with realistic fault injection and automated BOM documentation',
    readingTime: '4 min',
    summary:
      'Modeled directly after Festo FluidSIM 5 educational diagnostics: inject realistic electrical or fluid faults to practice systematic root-cause troubleshooting, and generate printable Parts Lists (BOM).',
    sections: [
      {
        heading: '6.1 Diagnostic Fault Simulation (Troubleshooting Training)',
        paragraphs: [
          'Real machines fail—coils burn open, insulation shorts to ground, valve spools seize from varnish, intake strainers clog, and cylinder piston seals wear out. You can inject any applicable fault onto any selected component inside the Right Properties Panel under Diagnostic Fault Simulation.',
        ],
        table: {
          columns: ['Fault Mode', 'Simulated Physical Effect'],
          rows: [
            {
              term: 'Open Circuit / Broken Wire',
              detail: 'Electrical stage drops to infinite resistance (100 MΩ) or dead output; current drops to 0.00 A.',
            },
            {
              term: 'Internal Short Circuit',
              detail: 'Component impedance collapses to 0.05 Ω, causing heavy current surge that trips upstream MCBs or fuses.',
            },
            {
              term: 'Stuck / Seized',
              detail: 'Valve spools, cylinder rods, or relay contacts freeze in their current state and ignore actuation commands.',
            },
            {
              term: 'Blocked / Clogged',
              detail: 'Fluid element shuts to Kv = 0 or 0 L/min delivery; pressure downstream collapses.',
            },
            {
              term: 'Internal Leak / Seal Wear',
              detail: 'Bleeds pressurized fluid internally across chambers or pump slip, lowering holding pressure and cylinder force.',
            },
          ],
        },
        tip: 'Faulted parts display a crisp FAULT badge above the symbol and report a warning in the bottom-right Circuit Diagnostics drawer. Click Clear Fault in the Properties Panel after diagnosing the failure.',
      },
      {
        heading: '6.2 Parts List & Bill of Materials (BOM)',
        paragraphs: [
          'Click BOM / Parts List in the bottom workbench bar to generate a live FluidSIM-style parts schedule of your active circuit. Switch between Itemized by Tag (showing each designation, symbol, domain, spec, and fault status) and Grouped Summary (counting identical part specifications automatically), click any row to locate it on the schematic, or export the full schedule as a CSV spreadsheet.',
        ],
      },
    ],
  },
  {
    id: 'scope-and-telemetry',
    chapterNumber: 7,
    title: 'Telemetry Graph & Simulation Scope',
    subtitle: 'Wire probe markers, Edge Trigger, Stacked/Overlay plots, Peak Hold, FFT harmonics & Math channels',
    readingTime: '5 min',
    summary:
      'Analyze transient pressure spikes, AC ripple, PWM waveforms, and phase relationships with a full laboratory oscilloscope and multi-channel telemetry recorder.',
    sections: [
      {
        heading: '7.1 Live Wire Probe Markers',
        paragraphs: [
          'Click Scope in the bottom bar to open the Simulation Scope drawer, then click Add Wire Probe to drop floating Probe Markers directly onto your schematic. Drag any probe badge onto a hose or wire—it snaps magnetically and streams isolated Pressure, Flow, Voltage, Current, or Digital state straight to its dedicated scope channel.',
        ],
      },
      {
        heading: '7.2 Oscilloscope Analysis Tools',
        paragraphs: [
          'MechaSim’s Simulation Scope provides lab-grade inspection features comparable to benchtop digital storage oscilloscopes:',
        ],
        table: {
          columns: ['Scope Feature', 'Usage & Engineering Benefit'],
          rows: [
            {
              term: 'Stacked vs. Overlay Layout',
              detail: 'Switch between separated channel rows or a unified single-plot overlay to compare phase & timing directly.',
            },
            {
              term: 'Rising / Falling Edge Trigger',
              detail: 'Lock periodic AC, PWM, or valve-switching waveforms at a selected threshold level so traces hold steady.',
            },
            {
              term: 'Peak Hold Envelope',
              detail: 'Renders faint dashed historical Max/Min envelopes to catch brief relief-valve spikes or breaker inrush surges.',
            },
            {
              term: 'FFT Frequency Spectrum',
              detail: 'Switches to the frequency domain to identify fundamental Hz, 50/100 Hz rectifier harmonics, and THD.',
            },
            {
              term: 'Math Channel (A+B, A−B, A×B)',
              detail: 'Compute differential voltage drops (A−B), summed flows (A+B), or instantaneous power consumption (V×I Watts).',
            },
            {
              term: 'CSV Export',
              detail: 'Download the recorded time-series buffer as a clean CSV file for external reporting or Python/MATLAB analysis.',
            },
          ],
        },
      },
      {
        heading: '7.3 Displacement-Step & Telemetry Historian',
        paragraphs: [
          'Toggle the Telemetry Graph button in the top toolbar to plot FluidSIM-standard Displacement-Step curves (Cylinder Position in mm, System Pressure in bar, and Flow Rate in L/min) against simulation time.',
        ],
      },
    ],
    examples: [
      {
        presetId: 'digital_electrical_logic',
        label: 'Load 24 V Interlock & Logic Circuit',
        description: 'Practice snapping Scope Wire Probes onto +24 V rails, switches, AND gates, and indicator lamps.',
      },
    ],
  },
  {
    id: 'digital-twin-master-reference',
    chapterNumber: 8,
    title: '3D Digital Twin, CAD Import & Reference',
    subtitle: '2D/Split/3D synchronized views, importing STL/OBJ/STEP assemblies, and full shortcut guide',
    readingTime: '4 min',
    summary:
      'Bridge schematics to physical machinery with the interactive 3D Digital Twin viewport, custom CAD mesh linking, project file persistence, and complete keyboard shortcuts.',
    sections: [
      {
        heading: '8.1 2D, Split & 3D Digital Twin Views',
        paragraphs: [
          'Use the View Switcher in the top toolbar (2D / Split / 3D) to inspect your circuit as an interactive Three.js 3D mechanical benchtop assembly synchronized frame-for-frame with your active SimulationSnapshot. Split mode displays the 2D schematic on the left and live 3D machine motion on the right—so clicking a valve in 2D drives the physical 3D piston rod immediately.',
        ],
      },
      {
        heading: '8.2 Importing Custom 3D CAD Assets',
        paragraphs: [
          'Open Import CAD inside the top-right "..." → Import & Export menu (or from the Project Files panel / 3D Digital Twin toolbar) to bring in STL, OBJ, or STEP/IGES/FreeCAD/Fusion/SolidWorks assemblies. Once placed into the 3D scene, select any imported CAD model to bind Kinematic Links in the Properties Panel so mechanical parts slide or rotate directly from live cylinder strokes or hydraulic motor RPM.',
        ],
      },
      {
        heading: '8.3 Saving, Snapshots & Keyboard Reference',
        paragraphs: [
          'MechaSim saves circuits cleanly as standard .json/.ct schematic packages or unified .prj multi-sheet projects, with optional Local Folder Auto-Save and project Restore Snapshots inside Add-ons.',
        ],
        table: {
          columns: ['Shortcut', 'Action'],
          rows: [
            { term: 'F5 / F6 / F7', detail: 'Start or Pause Simulation / Step Single Frame / Reset State' },
            { term: 'V / W / P / A / X', detail: 'Select / Wire / Place / Actuate / Delete Tool' },
            { term: 'R / G / Ctrl+D', detail: 'Rotate 90° / Toggle Grid Snap / Duplicate Selection' },
            { term: 'Ctrl+Z / Ctrl+Y / Ctrl+S', detail: 'Undo / Redo / Export Circuit File' },
            { term: 'Ctrl+0 / Wheel', detail: 'Fit Schematic to View / Zoom Toward Cursor' },
            { term: 'F1 / Esc', detail: 'Open Shortcut Cheat Sheet / Close Dialog or Return to Select' },
          ],
        },
      },
    ],
  },
];
