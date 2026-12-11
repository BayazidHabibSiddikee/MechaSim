import { describe, expect, it } from 'vitest';
import { parseGerberPreview } from '../components/PcbWorkbenchModal';

describe('Gerber and Excellon artwork preview parser', () => {
  it('parses Gerber line draws using the selected circular aperture width', () => {
    const content = [
      '%FSLAX24Y24*%',
      '%MOMM*%',
      '%ADD10C,0.350*%',
      'D10*',
      'X0100000Y0200000D02*',
      'X0300000Y0200000D01*',
      'M02*',
    ].join('\n');
    expect(parseGerberPreview(content, 'RS-274X')).toEqual([
      { kind: 'line', x1: 10, y1: 20, x2: 30, y2: 20, width: 0.35, height: 0.35, shape: 'circle' },
    ]);
  });

  it('applies Gerber layer rotation to inverse-rotated flash coordinates', () => {
    const content = [
      '%FSLAX24Y24*%',
      '%MOMM*%',
      '%ADD10R,1.400X1.500*%',
      'D10*',
      '%LR90*%',
      'X0200000Y-0100000D03*',
      '%LR0*%',
      'M02*',
    ].join('\n');
    expect(parseGerberPreview(content, 'RS-274X')).toMatchObject([
      { kind: 'flash', x1: 10, y1: 20, width: 1.4, height: 1.5, shape: 'rect', rotation: 90 },
    ]);
  });

  it('parses filled Gerber regions for copper pours and thermal islands', () => {
    const content = [
      '%FSLAX24Y24*%',
      '%MOMM*%',
      '%ADD10C,0.100*%',
      'D10*',
      'G36*',
      'X000000Y000000D02*',
      'X100000Y000000D01*',
      'X100000Y100000D01*',
      'X000000Y100000D01*',
      'G37*',
      'M02*',
    ].join('\\n');
    const preview = parseGerberPreview(content, 'RS-274X');
    expect(preview).toMatchObject([{
      kind: 'region',
      points: [
        { x: 0, y: 0 }, { x: 10, y: 0 },
        { x: 10, y: 10 }, { x: 0, y: 10 },
      ],
    }]);
  });

  it('parses rectangular and obround flashes with their real dimensions', () => {
    const content = [
      '%FSLAX24Y24*%',
      '%ADD10R,1.400X1.500*%',
      'D10*',
      'X0250000Y0350000D03*',
      '%ADD11O,2.000X1.000*%',
      'D11*',
      'X0450000Y0350000D03*',
      'M02*',
    ].join('\n');
    const parsed = parseGerberPreview(content, 'RS-274X');
    expect(parsed[0]).toMatchObject({ kind: 'flash', x1: 25, y1: 35, width: 1.4, height: 1.5, shape: 'rect' });
    expect(parsed[1]).toMatchObject({ kind: 'flash', x1: 45, y1: 35, width: 2, height: 1, shape: 'oval' });
  });

  it('parses Excellon tool tables and uses each drill diameter', () => {
    const content = [
      'M48',
      'METRIC,TZ',
      'T01C0.450',
      'T02C3.200',
      '%',
      'T01',
      'X12.500Y8.000',
      'T02',
      'X5.000Y5.000',
      'M30',
    ].join('\n');
    const parsed = parseGerberPreview(content, 'Excellon');
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ kind: 'drill', x1: 12.5, y1: 8, width: 0.45, height: 0.45 });
    expect(parsed[1]).toMatchObject({ kind: 'drill', x1: 5, y1: 5, width: 3.2, height: 3.2 });
  });

  it('does not attempt to draw CSV pick-and-place data', () => {
    expect(parseGerberPreview('Designator,Mid X,Mid Y\nR1,10,20', 'CSV')).toEqual([]);
  });
});
