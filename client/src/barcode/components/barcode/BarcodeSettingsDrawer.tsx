import React, { useState, useEffect } from 'react'
import { X, Plus, Info, Check, Trash2, Settings2, Tag, FileText } from 'lucide-react'
import {
  type BarcodeSettings,
  type LabelSizeConfig,
  DEFAULT_LABEL_SIZES,
  DEFAULT_BARCODE_SETTINGS,
  getStoredCustomSizes,
  deleteStoredCustomSize,
  saveStoredBarcodeSettings,
} from '../../lib/barcode'
import { CreateCustomSizeModal } from './CreateCustomSizeModal'
import { BRAND_EN } from '../../lib/brand'
import { ModalPortal } from '../ModalPortal'

interface BarcodeSettingsDrawerProps {
  isOpen: boolean
  onClose: () => void
  settings: BarcodeSettings
  onUpdateSettings: (newSettings: BarcodeSettings) => void
}

export const BarcodeSettingsDrawer: React.FC<BarcodeSettingsDrawerProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
}) => {
  const [customSizes, setCustomSizes] = useState<LabelSizeConfig[]>(getStoredCustomSizes())
  const [showCustomModal, setShowCustomModal] = useState(false)

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  // Prevent background scrolling when open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => {
      document.body.style.overflow = ''
    }
  }, [isOpen])

  if (!isOpen) return null

  const handlePrinterChange = (type: 'label' | 'regular') => {
    const updated: BarcodeSettings = { ...settings, printerType: type }
    saveStoredBarcodeSettings(updated)
    onUpdateSettings(updated)
  }

  const handleSizeChange = (sizeId: string) => {
    const updated: BarcodeSettings = { ...settings, selectedSizeId: sizeId }
    saveStoredBarcodeSettings(updated)
    onUpdateSettings(updated)
  }

  const handleDeleteCustomSize = (sizeId: string) => {
    const updatedCustom = deleteStoredCustomSize(sizeId)
    setCustomSizes(updatedCustom)
    if (settings.selectedSizeId === sizeId) {
      handleSizeChange(DEFAULT_LABEL_SIZES[0].id)
    }
  }

  const handleFieldToggle = (
    field: 'showSalePrice' | 'showCompanyName' | 'showItemName' | 'showDiscount'
  ) => {
    const updated: BarcodeSettings = { ...settings, [field]: !settings[field] }
    saveStoredBarcodeSettings(updated)
    onUpdateSettings(updated)
  }

  const allSizes = [...DEFAULT_LABEL_SIZES, ...customSizes]

  const sectionTitle = (n: string, title: string, hint?: string) => (
    <div className="mb-2.5 flex items-center justify-between">
      <span className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.14em] text-[#1c284f]">
        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#c9897a]/15 text-[9px] text-[#8f5a4a]">{n}</span>
        {title}
      </span>
      {hint && <span className="text-[9px] font-bold uppercase tracking-wider text-[#1c284f]/35">{hint}</span>}
    </div>
  )

  const toggles: { key: 'showSalePrice' | 'showCompanyName' | 'showItemName' | 'showDiscount'; label: string; sub: string }[] = [
    { key: 'showCompanyName', label: 'Company Name', sub: BRAND_EN },
    { key: 'showItemName', label: 'Item Name', sub: 'Product title under the code' },
    { key: 'showSalePrice', label: 'Sale Price', sub: 'Price / Line 3 in $' },
    { key: 'showDiscount', label: 'Discount / MRP', sub: 'Show discount instead of price' },
  ]

  return (
    <>
      <ModalPortal>
        <div className="fixed inset-0 z-[9999] flex justify-end bg-black/40 backdrop-blur-xs animate-in fade-in duration-150 overflow-hidden">
          <div className="absolute inset-0" onClick={onClose} />
          <div className="relative z-10 w-full max-w-sm bg-white h-[100dvh] max-h-[100dvh] shadow-2xl flex flex-col border-l border-[#c9897a]/30 animate-in slide-in-from-right duration-200">
            {/* Header */}
            <div className="relative flex items-center justify-between overflow-hidden px-5 py-4 border-b border-[#c9897a]/30 bg-gradient-to-br from-[#f8ece8] via-white to-[#ead7d0] shrink-0">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#c9897a] via-[#a65f4e] to-[#1c284f] text-white shadow-md shadow-[#c9897a]/20">
                  <Settings2 size={18} />
                </span>
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.3em] text-[#a65f4e]">Label Studio</p>
                  <h3 className="text-lg font-black leading-tight tracking-tight text-[#1c284f]">Barcode Settings</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-9 h-9 rounded-xl border border-black/10 bg-white flex items-center justify-center text-[#1c284f] hover:bg-[#1c284f] hover:text-white transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-6 bg-[#FCFBF7]">
              {/* Printer */}
              <div>
                {sectionTitle('1', 'Printer', 'Pick one')}
                <div className="grid grid-cols-2 gap-2.5">
                  {([
                    ['label', 'Label Printer', 'Thermal roll', Tag],
                    ['regular', 'Regular Printer', 'A4 sheet', FileText],
                  ] as const).map(([key, label, sub, Icon]) => {
                    const on = settings.printerType === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handlePrinterChange(key)}
                        className={`relative flex flex-col items-start gap-2 rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                          on ? 'border-[#c9897a] bg-[#f8ece8] shadow-sm ring-2 ring-[#c9897a]/25' : 'border-black/10 bg-white hover:border-[#c9897a]/60'
                        }`}
                      >
                        <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${on ? 'bg-[#a65f4e] text-white' : 'bg-black/5 text-[#1c284f]/60'}`}>
                          <Icon size={15} />
                        </span>
                        <span>
                          <span className="block text-[11px] font-black text-[#1c284f]">{label}</span>
                          <span className="block text-[10px] font-semibold text-[#1c284f]/45">{sub}</span>
                        </span>
                        {on && (
                          <span className="absolute right-2.5 top-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#a65f4e] text-white">
                            <Check size={10} strokeWidth={3} />
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Size */}
              <div>
                {sectionTitle('2', 'Label Size', `${allSizes.length} sizes`)}
                <div className="space-y-1.5">
                  {allSizes.map((size) => {
                    const on = settings.selectedSizeId === size.id
                    return (
                      <div
                        key={size.id}
                        onClick={() => handleSizeChange(size.id)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-all cursor-pointer ${
                          on ? 'border-[#c9897a] bg-[#f8ece8] shadow-sm' : 'border-black/10 bg-white hover:border-[#c9897a]/60'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-[#a65f4e]' : 'border-black/20'}`}>
                            {on && <span className="h-2 w-2 rounded-full bg-[#a65f4e]" />}
                          </span>
                          <span className={`truncate text-[11px] ${on ? 'font-black text-[#1c284f]' : 'font-semibold text-[#1c284f]/75'}`}>{size.name}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className="rounded-md bg-black/5 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#1c284f]/55">
                            {size.widthMm}×{size.heightMm}
                          </span>
                          {size.isCustom && (
                            <>
                              <span className="rounded-md bg-[#c9897a]/20 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider text-[#8f5a4a]">
                                Custom
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleDeleteCustomSize(size.id)
                                }}
                                className="p-1 rounded-md text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
                                title={`Delete ${size.name}`}
                              >
                                <Trash2 size={12} />
                              </button>
                            </>
                          )}
                        </span>
                      </div>
                    )
                  })}
                  <button
                    type="button"
                    onClick={() => setShowCustomModal(true)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#c9897a]/70 bg-white py-2.5 text-[10px] font-black uppercase tracking-wider text-[#8f5a4a] hover:bg-[#f8ece8] transition-colors cursor-pointer"
                  >
                    <Plus size={13} /> Create Custom Size <Info size={12} className="text-[#a65f4e]/70" />
                  </button>
                </div>
              </div>

              {/* Turn */}
              {settings.printerType === 'label' && (
                <div>
                  {sectionTitle('2b', 'Turn Label', 'If it prints sideways')}
                  <div className="grid grid-cols-3 gap-2">
                    {([[0, 'As shown'], [90, 'Turn right'], [270, 'Turn left']] as const).map(([deg, text]) => {
                      const on = (settings.labelRotation || 0) === deg
                      return (
                        <button
                          key={deg}
                          type="button"
                          onClick={() => {
                            const updated: BarcodeSettings = { ...settings, labelRotation: deg }
                            saveStoredBarcodeSettings(updated)
                            onUpdateSettings(updated)
                          }}
                          className={`rounded-xl border py-2.5 text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors ${on ? 'border-[#a65f4e] bg-[#f8ece8] text-[#8f5a4a]' : 'border-black/10 bg-white text-[#1c284f]/60'}`}
                        >
                          {text}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Fine tune */}
              {settings.printerType === 'label' && (
                <div>
                  {sectionTitle('2c', 'Fine Tune', 'Adjust, then print one')}
                  <div className="divide-y divide-black/5 overflow-hidden rounded-2xl border border-black/10 bg-white">
                    {([
                      ['offsetXmm', 'Move right', 'mm', 0.5, -10, 10, 0],
                      ['offsetYmm', 'Move down', 'mm', 0.5, -10, 10, 0],
                      ['paddingMm', 'Side space', 'mm', 0.5, 0, 8, 2],
                      ['labelGapMm', 'Gap between labels', 'mm', 0.5, 0, 10, 3],
                      ['barcodeHeightPct', 'Barcode height', '%', 5, 40, 150, 85],
                      ['barcodeWidthPct', 'Barcode width', '%', 5, 40, 150, 100],
                    ] as const).map(([key, label, unit, step, min, max, dflt]) => {
                      const value = typeof settings[key] === 'number' ? (settings[key] as number) : dflt
                      const set = (n: number) => {
                        const next = Math.min(max, Math.max(min, Math.round(n * 100) / 100))
                        const updated: BarcodeSettings = { ...settings, [key]: next }
                        saveStoredBarcodeSettings(updated)
                        onUpdateSettings(updated)
                      }
                      return (
                        <div key={key} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                          <span className="text-[11px] font-black text-[#1c284f]">{label}</span>
                          <span className="flex items-center gap-2">
                            <button type="button" onClick={() => set(value - step)} className="h-7 w-7 rounded-lg border border-black/10 text-sm font-black cursor-pointer" aria-label={`${label} less`}>−</button>
                            <span className="w-14 text-center text-[11px] font-black tabular-nums">{value}{unit}</span>
                            <button type="button" onClick={() => set(value + step)} className="h-7 w-7 rounded-lg border border-black/10 text-sm font-black cursor-pointer" aria-label={`${label} more`}>+</button>
                          </span>
                        </div>
                      )
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        const d = DEFAULT_BARCODE_SETTINGS
                        const updated: BarcodeSettings = { ...settings, offsetXmm: d.offsetXmm, offsetYmm: d.offsetYmm, paddingMm: d.paddingMm, barcodeHeightPct: d.barcodeHeightPct, barcodeWidthPct: d.barcodeWidthPct, labelGapMm: d.labelGapMm }
                        saveStoredBarcodeSettings(updated)
                        onUpdateSettings(updated)
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[10px] font-black uppercase tracking-wider text-[#8f5a4a] hover:bg-[#FCFBF7] cursor-pointer"
                    >
                      Reset fine tune
                    </button>
                  </div>
                </div>
              )}

              {/* Fields */}
              <div>
                {sectionTitle('3', 'Print On Label')}
                <div className="divide-y divide-black/5 overflow-hidden rounded-2xl border border-black/10 bg-white">
                  {toggles.map((t) => {
                    const on = settings[t.key]
                    return (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => handleFieldToggle(t.key)}
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left hover:bg-[#FCFBF7] transition-colors cursor-pointer"
                      >
                        <span className="min-w-0">
                          <span className="block text-[11px] font-black text-[#1c284f]">{t.label}</span>
                          <span className="block truncate text-[10px] font-semibold text-[#1c284f]/45">{t.sub}</span>
                        </span>
                        <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-[#a65f4e]' : 'bg-black/15'}`}>
                          <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Drawer Footer */}
            <div className="p-3 sm:p-4 border-t border-black/10 bg-white shrink-0 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-xl bg-[#1c284f] text-white font-black text-[11px] uppercase tracking-wider hover:brightness-110 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-[#c9897a]/30"
              >
                <Check size={14} /> Done
              </button>
            </div>
          </div>
        </div>
      </ModalPortal>

      {showCustomModal && (
        <CreateCustomSizeModal
          isOpen={showCustomModal}
          onClose={() => setShowCustomModal(false)}
          onCreated={(newSize) => {
            setCustomSizes(getStoredCustomSizes())
            handleSizeChange(newSize.id)
          }}
        />
      )}
    </>
  )
}
