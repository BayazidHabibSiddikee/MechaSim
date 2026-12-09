import React, { useMemo, useState } from 'react';
import { Box, Check, ChevronDown, ChevronRight, Cpu, Layers, Search, X } from 'lucide-react';
import { CircuitComponent } from '../../types/circuit';

export type AssetCategory = 'Timers' | 'Logic ICs' | 'Microcontrollers' | 'Passive Components' | 'Transistors & Regulators';

export interface AssetPackageModel {
  id: string;
  name: string;
  category: AssetCategory;
  pins: number;
  spec: string;
  dimensions: string;
  description: string;
}

const SMD_PACKAGE_ASSETS: AssetPackageModel[] = [
  {
    id: 'ne555_timer_smd',
    name: 'NE555 Precision Timer SOIC-8',
    category: 'Timers',
    pins: 8,
    spec: 'SOIC-8 Precision Timing Circuit',
    dimensions: '4.9 x 3.9 x 1.75 mm',
    description: 'Industry-standard precision timer for astable and monostable pulse generation in surface-mount package.',
  },
  {
    id: 'cmos_timer_7555',
    name: 'TLC7555 Low-Power CMOS Timer',
    category: 'Timers',
    pins: 8,
    spec: 'SOIC-8 Low-Power CMOS Timer',
    dimensions: '4.9 x 3.9 x 1.75 mm',
    description: 'High-speed low-power CMOS timer with microamp standby current and Schmitt trigger inputs.',
  },
  {
    id: 'soic_8_standard',
    name: 'SOIC-8 Standard Logic Gate IC',
    category: 'Logic ICs',
    pins: 8,
    spec: 'Surface Mount SOIC-8 (1.27mm pitch)',
    dimensions: '4.9 x 3.9 x 1.75 mm',
    description: 'Matte black epoxy body, pin 1 orientation dot, and silver gull-wing leads for dual logic gates and buffers.',
  },
  {
    id: 'sop_14_package',
    name: 'SOP-14 Quad Logic / Multiplexer',
    category: 'Logic ICs',
    pins: 14,
    spec: 'Small Outline Package 14-Pin',
    dimensions: '8.65 x 3.9 x 1.75 mm',
    description: 'Standard 14-pin surface mount package ideal for quad AND/OR gates, multiplexers, and shift registers.',
  },
  {
    id: 'sh_reg_74hc595',
    name: '74HC595 8-Bit Shift Register',
    category: 'Logic ICs',
    pins: 16,
    spec: 'SOIC-16 8-Bit Shift Register with Output Latches',
    dimensions: '9.9 x 3.9 x 1.75 mm',
    description: 'High-speed CMOS 8-bit serial-in, parallel-out shift register with storage registers and 3-state outputs.',
  },
  {
    id: 'qfn_32_mcu',
    name: 'QFN-32 Microcontroller Package',
    category: 'Microcontrollers',
    pins: 32,
    spec: 'Quad Flat No-Lead (QFN-32)',
    dimensions: '5.0 x 5.0 x 0.85 mm',
    description: 'Low-profile quad flat no-lead SMD microcontroller package with exposed thermal pad for 32-bit MCUs.',
  },
  {
    id: 'tqfp_48_mcu',
    name: 'TQFP-48 ARM Cortex MCU',
    category: 'Microcontrollers',
    pins: 48,
    spec: 'Thin Quad Flat Package (TQFP-48)',
    dimensions: '7.0 x 7.0 x 1.0 mm',
    description: 'High-density 48-pin microcontroller package with peripheral gull-wing leads for advanced automation.',
  },
  {
    id: 'bga_64_chip',
    name: 'BGA-64 High-Speed SoC',
    category: 'Microcontrollers',
    pins: 64,
    spec: 'Fine-Pitch Ball Grid Array (FBGA-64)',
    dimensions: '6.0 x 6.0 x 1.2 mm',
    description: 'Advanced high-density grid array package for high-speed microprocessors and programmable logic.',
  },
  {
    id: 'esp32_devkit_smd',
    name: 'ESP32 Wi-Fi + BLE Module',
    category: 'Microcontrollers',
    pins: 30,
    spec: 'Dual-Core Wi-Fi / Bluetooth Module',
    dimensions: '25.4 x 18.0 x 3.2 mm',
    description: 'Compact surface-mount ESP32 development module with integrated ceramic antenna and RF shield.',
  },
  {
    id: 'smd_passive_0805',
    name: '0805 SMD Resistor / Capacitor',
    category: 'Passive Components',
    pins: 2,
    spec: 'Surface Mount Chip Passive (0805 Imperial)',
    dimensions: '2.0 x 1.25 x 0.55 mm',
    description: 'Miniature rectangular ceramic passive component package for signal decoupling, filtering, and biasing.',
  },
  {
    id: 'smd_passive_1206',
    name: '1206 High-Power Passive Chip',
    category: 'Passive Components',
    pins: 2,
    spec: 'Surface Mount Power Passive (1206 Imperial)',
    dimensions: '3.2 x 1.6 x 0.6 mm',
    description: 'Larger form factor surface-mount resistor and capacitor for higher voltage and power dissipation.',
  },
  {
    id: 'sot_23_transistor',
    name: 'SOT-23 MOSFET / BJT Transistor',
    category: 'Transistors & Regulators',
    pins: 3,
    spec: 'Small Outline Transistor SOT-23',
    dimensions: '2.9 x 1.3 x 1.0 mm',
    description: 'Miniature 3-terminal surface mount package for discrete switching transistors and logic translators.',
  },
  {
    id: 'to_220_regulator',
    name: 'TO-220 LDO Voltage Regulator',
    category: 'Transistors & Regulators',
    pins: 3,
    spec: 'TO-220 Power Package with Heatsink Tab',
    dimensions: '10.0 x 4.5 x 15.2 mm',
    description: 'High-power voltage regulator package (such as LM7805 / AMS1117) with metal heatsink mounting tab.',
  },
];

const CATEGORY_ORDER: AssetCategory[] = [
  'Timers',
  'Logic ICs',
  'Microcontrollers',
  'Passive Components',
  'Transistors & Regulators',
];

interface AssetBrowserModalProps {
  isOpen: boolean;
  onClose: () => void;
  components: CircuitComponent[];
  onUpdateComponentProperties: (compId: string, patch: Record<string, any>) => void;
}

export const AssetBrowserModal: React.FC<AssetBrowserModalProps> = ({
  isOpen,
  onClose,
  components,
  onUpdateComponentProperties,
}) => {
  const [search, setSearch] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState<string>('ne555_timer_smd');
  const [selectedCompId, setSelectedCompId] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

  const smdEligibleComponents = useMemo(() => {
    return components.filter((c) => {
      const t = c.type.toLowerCase();
      return (
        t.startsWith('modern_smd_ic_') ||
        t.includes('timer') ||
        t.includes('opamp') ||
        t.includes('mcu') ||
        t.includes('reg_') ||
        t.includes('transistor') ||
        t.includes('gate') ||
        t.includes('flipflop') ||
        t.includes('mux') ||
        t.includes('counter') ||
        t.includes('resistor') ||
        t.includes('capacitor')
      );
    });
  }, [components]);

  const targetComponent = useMemo(() => {
    if (!selectedCompId) return smdEligibleComponents[0] || components[0] || null;
    return components.find((c) => c.id === selectedCompId) || null;
  }, [selectedCompId, smdEligibleComponents, components]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return SMD_PACKAGE_ASSETS;
    return SMD_PACKAGE_ASSETS.filter((asset) => {
      return (
        asset.name.toLowerCase().includes(q) ||
        asset.spec.toLowerCase().includes(q) ||
        asset.description.toLowerCase().includes(q) ||
        asset.category.toLowerCase().includes(q)
      );
    });
  }, [search]);

  const groupedAssets = useMemo(() => {
    const map = new Map<AssetCategory, AssetPackageModel[]>();
    for (const cat of CATEGORY_ORDER) {
      map.set(cat, []);
    }
    for (const asset of filteredAssets) {
      const list = map.get(asset.category) ?? [];
      list.push(asset);
      map.set(asset.category, list);
    }
    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      items: map.get(cat) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [filteredAssets]);

  const handleAssignAsset = () => {
    if (!targetComponent) return;
    const asset = SMD_PACKAGE_ASSETS.find((a) => a.id === selectedAssetId);
    if (!asset) return;

    onUpdateComponentProperties(targetComponent.id, {
      custom_3d_asset: asset.id,
      smd_package_model: asset.name,
      package_spec: asset.spec,
    });

    setSuccessMsg(`Assigned "${asset.name}" to ${targetComponent.name} (${targetComponent.id}) successfully!`);
    setTimeout(() => setSuccessMsg(null), 3500);
  };

  if (!isOpen) return null;

  const currentAsset = SMD_PACKAGE_ASSETS.find((a) => a.id === selectedAssetId) || SMD_PACKAGE_ASSETS[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-[#1B1F26] border border-[#313948] rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden text-slate-100">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2E3542] bg-[#14171D]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">
              <Box className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                3D Asset Browser — SMD Package Library
              </h2>
              <p className="text-xs text-slate-400">
                Browse categorized SMD models (Timers, Logic ICs, Microcontrollers, Passives) and assign them instantly.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#262D3A] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Success Alert Banner */}
        {successMsg && (
          <div className="mx-6 mt-4 p-3 rounded-lg bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 text-xs flex items-center gap-2 animate-in fade-in">
            <Check className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Modal Body: Two Columns */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 gap-5 p-6 overflow-y-auto">
          {/* Left Column: Categorized Asset Catalog & Search */}
          <div className="md:col-span-7 flex flex-col space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Timers, Logic ICs, Microcontrollers, Passives..."
                className="w-full bg-[#11151C] border border-[#2E3542] rounded-lg pl-9 pr-4 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex-1 min-h-[280px] max-h-[390px] overflow-y-auto space-y-3 pr-1">
              {groupedAssets.map(({ category, items }) => {
                const isCollapsed = Boolean(collapsedCategories[category]);
                return (
                  <div key={category} className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedCategories((prev) => ({
                          ...prev,
                          [category]: !isCollapsed,
                        }))
                      }
                      className="w-full flex items-center justify-between px-2 py-1.5 rounded bg-[#14171D] hover:bg-[#1E242E] text-xs font-semibold text-emerald-300 border border-[#2E3542] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        <span>{category}</span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 px-1.5 py-0.5 rounded bg-[#1B1F26]">
                        {items.length}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <div className="space-y-2 pl-1">
                        {items.map((asset) => {
                          const isSelected = selectedAssetId === asset.id;
                          return (
                            <button
                              key={asset.id}
                              type="button"
                              onClick={() => setSelectedAssetId(asset.id)}
                              className={`w-full text-left p-3 rounded-lg border transition-all cursor-pointer flex flex-col gap-1.5 ${
                                isSelected
                                  ? 'bg-emerald-600/20 border-emerald-500 shadow-lg shadow-emerald-950/40'
                                  : 'bg-[#14171D] border-[#2E3542] hover:bg-[#262D3A]'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-xs text-slate-100 flex items-center gap-1.5">
                                  <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                                  {asset.name}
                                </span>
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                                  {asset.pins} Pins
                                </span>
                              </div>
                              <div className="text-[11px] font-mono text-slate-400">{asset.spec}</div>
                              <div className="text-[11px] text-slate-300 line-clamp-1">{asset.description}</div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Asset Details & Assignment Target */}
          <div className="md:col-span-5 flex flex-col justify-between bg-[#14171D] border border-[#2E3542] rounded-xl p-5 space-y-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#2E3542]">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Selected 3D Asset
                </span>
                <span className="text-[10.5px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800/60">
                  {currentAsset.category}
                </span>
              </div>

              <div>
                <h3 className="text-sm font-bold text-white">{currentAsset.name}</h3>
                <p className="text-xs text-slate-400 mt-1">{currentAsset.description}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-2">
                <div className="bg-[#1B1F26] p-2 rounded border border-[#2E3542]">
                  <span className="text-slate-500 block text-[10px]">Package Pitch</span>
                  <span className="font-mono text-slate-200">{currentAsset.spec}</span>
                </div>
                <div className="bg-[#1B1F26] p-2 rounded border border-[#2E3542]">
                  <span className="text-slate-500 block text-[10px]">Physical Size</span>
                  <span className="font-mono text-slate-200">{currentAsset.dimensions}</span>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <label className="text-xs font-semibold text-slate-300 block">
                  Target Circuit Component ({smdEligibleComponents.length} SMD eligible)
                </label>
                <select
                  value={targetComponent?.id || ''}
                  onChange={(e) => setSelectedCompId(e.target.value)}
                  className="w-full bg-[#1B1F26] border border-[#2E3542] rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                >
                  {smdEligibleComponents.length === 0 ? (
                    <option value="">No SMD components placed in circuit</option>
                  ) : (
                    smdEligibleComponents.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.type}) — ID: {c.id}
                      </option>
                    ))
                  )}
                </select>
                {targetComponent?.properties?.custom_3d_asset && (
                  <div className="text-[10.5px] font-mono text-amber-400 mt-1">
                    Current Asset: {String(targetComponent.properties.custom_3d_asset)}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-[#2E3542]">
              <button
                type="button"
                disabled={!targetComponent}
                onClick={handleAssignAsset}
                className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-semibold transition-all ${
                  targetComponent
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shadow-lg shadow-emerald-950'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                }`}
              >
                <Layers className="w-4 h-4" />
                <span>Assign 3D Asset to Component</span>
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between px-6 py-3.5 border-t border-[#2E3542] bg-[#14171D] text-xs text-slate-400">
          <span>Instant 3D footprint sync active</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#262D3A] hover:bg-[#313948] text-slate-200 transition-colors cursor-pointer"
          >
            Close Browser
          </button>
        </div>
      </div>
    </div>
  );
};
