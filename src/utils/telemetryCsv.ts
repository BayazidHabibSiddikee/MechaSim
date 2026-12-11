import { DisplacementStepPoint, TelemetryPoint } from '../components/TelemetryGraph';

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export interface FormatTelemetryCsvOptions {
  isElectricalOrMeter?: boolean;
  defaultUnit?: string;
}

/**
 * Formats live oscilloscope telemetry samples into RFC-4180 CSV text
 * for spreadsheet / MATLAB / Python post-processing.
 */
export function formatTelemetryCsv(
  componentName: string,
  series: TelemetryPoint[],
  includePressureB = false,
  options?: FormatTelemetryCsvOptions
): string {
  const safeName = escapeCsvCell(componentName);

  if (options?.isElectricalOrMeter) {
    const headers = [
      'component',
      'time_s',
      'voltage_v',
      'current_a',
      'measured_value',
      'measured_unit',
    ];
    const rows = [headers.join(',')];
    for (const pt of series) {
      const voltage = pt.voltage ?? 0;
      const currentA = pt.currentA ?? 0;
      const measuredVal = pt.measuredValue ?? pt.voltage ?? 0;
      const unit = escapeCsvCell(pt.measuredUnit ?? options.defaultUnit ?? 'V');
      rows.push(
        [
          safeName,
          pt.t.toFixed(3),
          voltage.toFixed(4),
          currentA.toFixed(4),
          measuredVal.toFixed(4),
          unit,
        ].join(',')
      );
    }
    return rows.join('\n') + '\n';
  }

  const headers = includePressureB
    ? ['component', 'time_s', 'pressure_a_bar', 'pressure_b_bar', 'flow_lpm']
    : ['component', 'time_s', 'pressure_bar', 'flow_lpm'];

  const rows = [headers.join(',')];
  for (const pt of series) {
    if (includePressureB) {
      rows.push(
        [
          safeName,
          pt.t.toFixed(3),
          pt.pressure.toFixed(3),
          (pt.pressureB ?? 0).toFixed(3),
          pt.flow.toFixed(3),
        ].join(',')
      );
    } else {
      rows.push([safeName, pt.t.toFixed(3), pt.pressure.toFixed(3), pt.flow.toFixed(3)].join(','));
    }
  }
  return rows.join('\n') + '\n';
}

export function formatDisplacementStepCsv(
  displacementSeries: DisplacementStepPoint[],
  columns: Array<{ key: string; label: string }>
): string {
  const header = ['time_s', ...columns.map((c) => escapeCsvCell(c.label))].join(',');
  const rows = displacementSeries.map((pt) =>
    [pt.t.toFixed(3), ...columns.map((c) => String(pt[c.key] ?? 0))].join(',')
  );
  return [header, ...rows].join('\n') + '\n';
}

export function buildTelemetryCsvFilename(componentName: string): string {
  const slug = componentName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'component';
  return `fluidsim-telemetry-${slug}.csv`;
}
