import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Download,
  FileBox,
  Layers,
  Link2,
  Upload,
  X,
} from 'lucide-react';
import {
  CAD_ACCEPT_STRING,
  CadKinematicLink,
  CadMaterialFinish,
  CadUnitSystem,
  ImportedCadModel,
} from '../core/cad/types';
import { importCadFile } from '../core/cad/cadImporter';
import { SAMPLE_CAD_FILES, SampleCadSpec } from '../core/cad/sampleCadGenerator';
import { CircuitComponent } from '../types/circuit';
import {
  FileSystemAddonId,
  createDefaultEnabledAddons,
  resolveFileSupportStatus,
} from '../core/workspace/workspaceSettings';

interface CadImportModalProps {
  open: boolean;
  onClose: () => void;
  components: CircuitComponent[];
  onCommitCadModel: (model: ImportedCadModel, openIn3D: boolean) => void;
  enabledAddons?: Record<FileSystemAddonId, boolean>;
  defaultUnitSystem?: CadUnitSystem;
}

const FORMAT_GROUPS = [
  {
    vendor: 'FreeCAD',
    extensions: '.FCStd · .STEP · .STL · .OBJ',
    detail: 'Reads Document.xml feature tree, parametric bodies, B-Rep bounds & embedded meshes.',
  },
  {
    vendor: 'Autodesk Fusion 360',
    extensions: '.f3d · .f3z · .STEP · .3MF',
    detail: 'Unpacks Fusion design archives, Manifest.dat, assembly hierarchy & bundled meshes.',
  },
  {
    vendor: 'SOLIDWORKS',
    extensions: '.SLDPRT · .SLDASM · .STEP · .STL',
    detail: 'Parses OLE2/CFBF compound containers, FeatureManager streams & PreviewPNG.',
  },
  {
    vendor: 'Universal 3D / 2D CAD',
    extensions: '.STEP · .IGES · .STL · .OBJ · .GLB · .3MF · .DXF',
    detail: 'Direct mesh tessellation and ISO 10303-21 B-Rep face & edge extraction.',
  },
];

export const CadImportModal: React.FC<CadImportModalProps> = ({
  open,
  onClose,
  components,
  onCommitCadModel,
  enabledAddons,
  defaultUnitSystem = 'auto',
}) => {
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewModel, setPreviewModel] = useState<ImportedCadModel | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [openIn3D, setOpenIn3D] = useState(true);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const activeAddons = enabledAddons ?? createDefaultEnabledAddons();

  const handleClose = useCallback(() => {
    setPreviewModel(null);
    setError(null);
    setDragActive(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleClose]);

  if (!open) return null;

  const processBuffer = async (fileName: string, buffer: ArrayBuffer) => {
    const support = resolveFileSupportStatus(fileName, activeAddons);
    if (!support.supported && support.requiredAddon) {
      setError(
        `Cannot import ${fileName}: "${support.requiredAddon.name}" is disabled in Add-ons Manager.`
      );
      setPreviewModel(null);
      return;
    }
    setParsing(true);
    setError(null);
    try {
      const parsed = await importCadFile(fileName, buffer);
      setPreviewModel(
        defaultUnitSystem !== 'auto' && parsed.unitSystem === 'auto'
          ? { ...parsed, unitSystem: defaultUnitSystem }
          : parsed
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse CAD file.');
      setPreviewModel(null);
    } finally {
      setParsing(false);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    const buffer = await file.arrayBuffer();
    await processBuffer(file.name, buffer);
  };

  const handleLoadSample = async (spec: SampleCadSpec) => {
    const buffer = spec.generate();
    await processBuffer(spec.fileName, buffer);
  };

  const handleDownloadSample = (spec: SampleCadSpec) => {
    const buffer = spec.generate();
    const blob = new Blob([buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = spec.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCommit = () => {
    if (!previewModel) return;
    onCommitCadModel(previewModel, openIn3D);
    setPreviewModel(null);
    setError(null);
    onClose();
  };

  const bbox = previewModel?.metadata.boundingBox;

  return (
    <div role=\"button\" tabIndex={0}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div role=\"button\" tabIndex={0}
        className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl overflow-hidden text-[var(--fs-text-1)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] shrink-0">
          <div className="flex items-center gap-2.5">
            <FileBox className="w-4 h-4" style={{ color: 'var(--fs-accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)]">
                Import Mechanical CAD File
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)]">
                FreeCAD, Fusion 360, SolidWorks, and ISO STEP/IGES/STL/OBJ/GLB/3MF/DXF into your FluidSIM project
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close CAD import dialog"
            className="p-1.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <input
            ref={inputRef}
            type="file"
            accept={CAD_ACCEPT_STRING}
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />

          {/* Dropzone */}
          <div role=\"button\" tabIndex={0}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              void handleFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`border border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer ${
              dragActive
                ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)]'
                : 'border-[var(--fs-border-strong)] bg-[var(--fs-input)] hover:border-[var(--fs-accent)]'
            }`}
          >
            <Upload className="w-6 h-6 mx-auto mb-2" style={{ color: 'var(--fs-accent-text)' }} />
            <div className="text-xs font-semibold text-[var(--fs-text-1)]">
              {parsing
                ? 'Parsing CAD geometry & assembly metadata...'
                : 'Drop a CAD file here or click to browse from disk'}
            </div>
            <div className="text-[11px] font-mono text-[var(--fs-text-3)] mt-1">
              .FCStd · .f3d · .f3z · .sldprt · .sldasm · .step · .stp · .iges · .stl · .obj · .glb · .3mf · .dxf
            </div>
          </div>

          {error && (
            <div
              className="flex items-start gap-2 p-3 rounded-md bg-rose-500/15 border border-rose-500/40 text-xs"
              style={{ color: 'var(--fs-err-text)' }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Parsed CAD Preview & Kinematic Binding Panel */}
          {previewModel ? (
            <div className="border border-[var(--fs-border-strong)] rounded-lg bg-[var(--fs-surface-alt)] p-4 space-y-4">
              <div className="flex items-start justify-between gap-4 border-b border-[var(--fs-border)] pb-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--fs-ok-text)' }} />
                    <span className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                      {previewModel.fileName}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--fs-text-3)] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-medium" style={{ color: 'var(--fs-accent-text)' }}>
                      {previewModel.metadata.software}
                    </span>
                    {previewModel.metadata.version && (
                      <>
                        <span>·</span>
                        <span className="font-mono">{previewModel.metadata.version}</span>
                      </>
                    )}
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {previewModel.metadata.triangleCount.toLocaleString()} tris
                    </span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {previewModel.metadata.edgeCount.toLocaleString()} edges
                    </span>
                  </div>
                </div>
                {previewModel.metadata.previewDataUrl && (
                  <img
                    src={previewModel.metadata.previewDataUrl}
                    alt={`${previewModel.name} embedded preview`}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 object-contain rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] shrink-0"
                  />
                )}
              </div>

              {/* Dimensions + Assembly Tree */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-[var(--fs-text-2)] flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" style={{ color: 'var(--fs-accent-text)' }} />
                    Extracted Assembly / Feature Tree ({previewModel.assemblyTree.length})
                  </div>
                  <div className="max-h-32 overflow-y-auto bg-[var(--fs-input)] border border-[var(--fs-border)] rounded p-2 space-y-1 text-[11px]">
                    {previewModel.assemblyTree.map((node) => (
                      <div key={node.id} className="flex items-center justify-between gap-2 text-[var(--fs-text-1)]">
                        <span className="truncate font-mono">{node.name}</span>
                        <span className="text-[10px] text-[var(--fs-text-4)] shrink-0">{node.type}</span>
                      </div>
                    ))}
                  </div>
                  {bbox && (
                    <div className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)]">
                      Bounds: {bbox.size[0].toFixed(1)} × {bbox.size[1].toFixed(1)} ×{' '}
                      {bbox.size[2].toFixed(1)} {previewModel.metadata.originalUnits ?? 'mm'}
                    </div>
                  )}
                </div>

                {/* Mount & Kinematic Binding Options */}
                <div className="space-y-2.5">
                  <div className="text-[11px] font-semibold text-[var(--fs-text-2)] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5" style={{ color: 'var(--fs-warn-text)' }} />
                    Digital Twin Mount & Kinematic Link
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-3)]">Unit Scale</span>
                      <select
                        value={previewModel.unitSystem}
                        onChange={(e) =>
                          setPreviewModel({
                            ...previewModel,
                            unitSystem: e.target.value as CadUnitSystem,
                          })
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1.5 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                      >
                        <option value="auto">Auto-Fit Bench</option>
                        <option value="mm">Millimeters (mm)</option>
                        <option value="cm">Centimeters (cm)</option>
                        <option value="in">Inches (in)</option>
                        <option value="m">Meters (m)</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-3)]">Surface Finish</span>
                      <select
                        value={previewModel.materialFinish}
                        onChange={(e) =>
                          setPreviewModel({
                            ...previewModel,
                            materialFinish: e.target.value as CadMaterialFinish,
                          })
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1.5 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                      >
                        <option value="machined_steel">Machined Steel</option>
                        <option value="anodized_aluminum">Anodized Aluminum</option>
                        <option value="cast_iron">Cast Iron</option>
                        <option value="hydraulic_blue">Hydraulic Enamel Blue</option>
                        <option value="brass">Machined Brass</option>
                        <option value="cad_original">Original CAD Colors</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-3)]">Kinematic Behavior</span>
                      <select
                        value={previewModel.kinematicLink}
                        onChange={(e) =>
                          setPreviewModel({
                            ...previewModel,
                            kinematicLink: e.target.value as CadKinematicLink,
                          })
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1.5 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                      >
                        <option value="static">Static Workbench Fixture</option>
                        <option value="cylinder_rod">Translate w/ Cylinder Rod</option>
                        <option value="motor_rotor">Spin w/ Pump or Motor</option>
                        <option value="valve_spool">Shift w/ Valve Spool</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fs-text-3)]">Target Component</span>
                      <select
                        value={previewModel.linkedComponentId ?? ''}
                        disabled={previewModel.kinematicLink === 'static'}
                        onChange={(e) =>
                          setPreviewModel({
                            ...previewModel,
                            linkedComponentId: e.target.value || null,
                          })
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1.5 text-xs text-[var(--fs-text-1)] disabled:opacity-50 focus:outline-none focus:border-[var(--fs-accent)]"
                      >
                        <option value="">None (Free Mount)</option>
                        {components.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              </div>

              {/* Parser Engineering Notes */}
              {previewModel.metadata.notes.length > 0 && (
                <div className="text-[11px] text-[var(--fs-text-3)] bg-[var(--fs-surface)] border border-[var(--fs-border)] rounded px-3 py-2 space-y-1">
                  {previewModel.metadata.notes.map((n, i) => (
                    <div key={i}>{n}</div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Instant Built-In Sample CAD Files (Real .FCStd, .f3d, .sldprt, .step) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--fs-text-1)]">
                    Test with Authentic Sample CAD Files
                  </span>
                  <span className="text-[11px] text-[var(--fs-text-3)]">
                    Generated in native FreeCAD, Fusion 360, SolidWorks &amp; STEP formats
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {SAMPLE_CAD_FILES.map((sample) => (
                    <div
                      key={sample.id}
                      className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] flex flex-col justify-between gap-2.5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--fs-text-1)]">
                            {sample.label}
                          </span>
                          <span className="text-[11px] font-mono" style={{ color: 'var(--fs-accent-text)' }}>
                            {sample.software}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[var(--fs-text-4)] mt-0.5">
                          {sample.fileName}
                        </div>
                        <p className="text-[11px] text-[var(--fs-text-3)] mt-1 leading-relaxed">
                          {sample.description}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleLoadSample(sample)}
                          className="flex-1 py-1.5 px-2.5 text-[11px] font-medium bg-[var(--fs-accent-soft)] hover:bg-[var(--fs-accent)] hover:text-white border border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] rounded transition-colors cursor-pointer"
                        >
                          Parse &amp; Preview
                        </button>
                        <button
                          type="button"
                          title={`Download ${sample.fileName} to disk`}
                          onClick={() => handleDownloadSample(sample)}
                          className="p-1.5 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] rounded border border-[var(--fs-border)] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Supported CAD Ecosystems */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {FORMAT_GROUPS.map((g) => (
                  <div
                    key={g.vendor}
                    className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]"
                  >
                    <div className="text-xs font-semibold text-[var(--fs-text-1)]">{g.vendor}</div>
                    <div className="text-[11px] font-mono mt-0.5" style={{ color: 'var(--fs-accent-text)' }}>
                      {g.extensions}
                    </div>
                    <div className="text-[11px] text-[var(--fs-text-3)] mt-1 leading-snug">{g.detail}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] shrink-0">
          <label className="flex items-center gap-2 text-xs text-[var(--fs-text-2)] cursor-pointer">
            <input
              type="checkbox"
              checked={openIn3D}
              onChange={(e) => setOpenIn3D(e.target.checked)}
              className="w-3.5 h-3.5 accent-[var(--fs-accent)] rounded cursor-pointer"
            />
            <span>Switch to 3D Digital Twin view after import</span>
          </label>
          <div className="flex items-center gap-2">
            {previewModel && (
              <button
                type="button"
                onClick={() => setPreviewModel(null)}
                className="px-3 py-1.5 text-xs text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] border border-[var(--fs-border)] rounded-md cursor-pointer"
              >
                Choose Another File
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              className="px-3 py-1.5 text-xs text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!previewModel}
              onClick={handleCommit}
              className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] disabled:bg-[var(--fs-elevated)] disabled:text-[var(--fs-text-4)] disabled:cursor-not-allowed text-white transition-colors cursor-pointer"
            >
              <Box className="w-3.5 h-3.5" />
              <span>Add to Project &amp; Mount 3D</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
