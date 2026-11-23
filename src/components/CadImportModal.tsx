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

interface CadImportModalProps {
  open: boolean;
  onClose: () => void;
  components: CircuitComponent[];
  onCommitCadModel: (model: ImportedCadModel, openIn3D: boolean) => void;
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
}) => {
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewModel, setPreviewModel] = useState<ImportedCadModel | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [openIn3D, setOpenIn3D] = useState(true);
  const inputRef = useRef<HTMLInputElement | null>(null);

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
    setParsing(true);
    setError(null);
    try {
      const parsed = await importCadFile(fileName, buffer);
      setPreviewModel(parsed);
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
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-[#1B1F26] border border-[#313948] rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2B313C] shrink-0">
          <div className="flex items-center gap-2.5">
            <FileBox className="w-4 h-4 text-sky-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">Import Mechanical CAD File</h2>
              <p className="text-[11px] text-slate-400">
                FreeCAD, Fusion 360, SolidWorks, and ISO STEP/IGES/STL/OBJ/GLB/3MF/DXF into your FluidSIM project
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close CAD import dialog"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-[#262D3A] cursor-pointer"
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
          <div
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
                ? 'border-sky-400 bg-sky-500/10'
                : 'border-[#384152] bg-[#14171D] hover:border-sky-500/70'
            }`}
          >
            <Upload className="w-6 h-6 text-sky-400 mx-auto mb-2" />
            <div className="text-xs font-semibold text-slate-100">
              {parsing
                ? 'Parsing CAD geometry & assembly metadata...'
                : 'Drop a CAD file here or click to browse from disk'}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
              .FCStd · .f3d · .f3z · .sldprt · .sldasm · .step · .stp · .iges · .stl · .obj · .glb · .3mf · .dxf
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-md bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Parsed CAD Preview & Kinematic Binding Panel */}
          {previewModel ? (
            <div className="border border-[#313948] rounded-lg bg-[#14171D] p-4 space-y-4">
              <div className="flex items-start justify-between gap-4 border-b border-[#252B36] pb-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-sm font-semibold text-white truncate">
                      {previewModel.fileName}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sky-300 font-medium">{previewModel.metadata.software}</span>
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
                    className="w-16 h-16 object-contain rounded border border-[#2E3542] bg-[#1B1F26] shrink-0"
                  />
                )}
              </div>

              {/* Dimensions + Assembly Tree */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-sky-400" />
                    Extracted Assembly / Feature Tree ({previewModel.assemblyTree.length})
                  </div>
                  <div className="max-h-32 overflow-y-auto bg-[#1B1F26] border border-[#2B313C] rounded p-2 space-y-1 text-[11px]">
                    {previewModel.assemblyTree.map((node) => (
                      <div key={node.id} className="flex items-center justify-between gap-2 text-slate-200">
                        <span className="truncate font-mono">{node.name}</span>
                        <span className="text-[10px] text-slate-500 shrink-0">{node.type}</span>
                      </div>
                    ))}
                  </div>
                  {bbox && (
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      Bounds: {bbox.size[0].toFixed(1)} × {bbox.size[1].toFixed(1)} ×{' '}
                      {bbox.size[2].toFixed(1)} {previewModel.metadata.originalUnits ?? 'mm'}
                    </div>
                  )}
                </div>

                {/* Mount & Kinematic Binding Options */}
                <div className="space-y-2.5">
                  <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-amber-400" />
                    Digital Twin Mount & Kinematic Link
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-slate-400">Unit Scale</span>
                      <select
                        value={previewModel.unitSystem}
                        onChange={(e) =>
                          setPreviewModel({
                            ...previewModel,
                            unitSystem: e.target.value as CadUnitSystem,
                          })
                        }
                        className="w-full bg-[#1B1F26] border border-[#2E3542] rounded px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      >
                        <option value="auto">Auto-Fit Bench</option>
                        <option value="mm">Millimeters (mm)</option>
                        <option value="cm">Centimeters (cm)</option>
                        <option value="in">Inches (in)</option>
                        <option value="m">Meters (m)</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] text-slate-400">Surface Finish</span>
                      <select
                        value={previewModel.materialFinish}
                        onChange={(e) =>
                          setPreviewModel({
                            ...previewModel,
                            materialFinish: e.target.value as CadMaterialFinish,
                          })
                        }
                        className="w-full bg-[#1B1F26] border border-[#2E3542] rounded px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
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
                      <span className="text-[11px] text-slate-400">Kinematic Behavior</span>
                      <select
                        value={previewModel.kinematicLink}
                        onChange={(e) =>
                          setPreviewModel({
                            ...previewModel,
                            kinematicLink: e.target.value as CadKinematicLink,
                          })
                        }
                        className="w-full bg-[#1B1F26] border border-[#2E3542] rounded px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      >
                        <option value="static">Static Workbench Fixture</option>
                        <option value="cylinder_rod">Translate w/ Cylinder Rod</option>
                        <option value="motor_rotor">Spin w/ Pump or Motor</option>
                        <option value="valve_spool">Shift w/ Valve Spool</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] text-slate-400">Target Component</span>
                      <select
                        value={previewModel.linkedComponentId ?? ''}
                        disabled={previewModel.kinematicLink === 'static'}
                        onChange={(e) =>
                          setPreviewModel({
                            ...previewModel,
                            linkedComponentId: e.target.value || null,
                          })
                        }
                        className="w-full bg-[#1B1F26] border border-[#2E3542] rounded px-2 py-1.5 text-xs text-slate-100 disabled:opacity-50 focus:outline-none focus:border-sky-500"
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
                <div className="text-[11px] text-slate-400 bg-[#1B1F26] border border-[#2B313C] rounded px-3 py-2 space-y-1">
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
                  <span className="text-xs font-semibold text-slate-200">
                    Test with Authentic Sample CAD Files
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Generated in native FreeCAD, Fusion 360, SolidWorks & STEP formats
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {SAMPLE_CAD_FILES.map((sample) => (
                    <div
                      key={sample.id}
                      className="p-3 rounded-md bg-[#14171D] border border-[#2B313C] flex flex-col justify-between gap-2.5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">
                            {sample.label}
                          </span>
                          <span className="text-[11px] font-mono text-sky-400">
                            {sample.software}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                          {sample.fileName}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                          {sample.description}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleLoadSample(sample)}
                          className="flex-1 py-1.5 px-2.5 text-[11px] font-medium bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/50 text-sky-200 rounded transition-colors cursor-pointer"
                        >
                          Parse & Preview
                        </button>
                        <button
                          type="button"
                          title={`Download ${sample.fileName} to disk`}
                          onClick={() => handleDownloadSample(sample)}
                          className="p-1.5 text-slate-400 hover:text-white bg-[#222730] hover:bg-[#2C3340] rounded border border-[#313948] cursor-pointer"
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
                    className="p-3 rounded-md bg-[#161A20] border border-[#262C37]"
                  >
                    <div className="text-xs font-semibold text-slate-200">{g.vendor}</div>
                    <div className="text-[11px] font-mono text-sky-400/90 mt-0.5">
                      {g.extensions}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 leading-snug">{g.detail}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-[#2B313C] bg-[#161A20] shrink-0">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={openIn3D}
              onChange={(e) => setOpenIn3D(e.target.checked)}
              className="w-3.5 h-3.5 accent-sky-500 rounded cursor-pointer"
            />
            <span>Switch to 3D Digital Twin view after import</span>
          </label>
          <div className="flex items-center gap-2">
            {previewModel && (
              <button
                type="button"
                onClick={() => setPreviewModel(null)}
                className="px-3 py-1.5 text-xs text-slate-300 hover:text-white bg-[#232933] hover:bg-[#2C3442] rounded-md cursor-pointer"
              >
                Choose Another File
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              className="px-3 py-1.5 text-xs text-slate-400 hover:text-white rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!previewModel}
              onClick={handleCommit}
              className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-sky-600 hover:bg-sky-500 disabled:bg-[#232933] disabled:text-slate-500 disabled:cursor-not-allowed text-white transition-colors cursor-pointer"
            >
              <Box className="w-3.5 h-3.5" />
              <span>Add to Project & Mount 3D</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
