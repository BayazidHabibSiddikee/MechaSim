import { TelemetryPoint } from '../components/TelemetryGraph';

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Formats live oscilloscope telemetry samples into RFC-4180 CSV text
 * for spreadsheet / MATLAB / Python post-processing.
 */
export function formatTelemetryCsv(
  componentName: string,
  series: TelemetryPoint[],
  includePressureB = false
): string {
  const safeName = escapeCsvCell(componentName);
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

export function buildTelemetryCsvFilename(componentName: string): string {
  const slug = componentName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'component';
  return `fluidsim-telemetry-${slug}.csv`;
}
