import React, { useEffect, useMemo, useState } from 'react'
import { X, Search, Tags, Minus, Plus } from 'lucide-react'
import type { BarcodeItem } from '../../services/barcodeService'
import { ModalPortal } from '../ModalPortal'

/** How many labels each picked item gets: a fixed number, or one per unit in stock. */
export type ReprintCount = { mode: 'fixed'; n: number } | { mode: 'stock' }

interface Props {
  isOpen: boolean
  items: BarcodeItem[]
  onClose: () => void
  onAdd: (picked: BarcodeItem[], count: ReprintCount) => void
}

/** Lists every size that already has a barcode so its labels can be printed again, one product or many at once. */
export const ReprintLabelsPicker: React.FC<Props> = ({ isOpen, items, onClose, onAdd }) => {
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [mode, setMode] = useState<'fixed' | 'stock'>('fixed')
  const [n, setN] = useState(1)

  useEffect(() => { if (isOpen) { setQ(''); setPicked(new Set()) } }, [isOpen])
  useEffect(() => {
    if (!isOpen) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [isOpen, onClose])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    const list = s ? items.filter((i) => [i.name, i.variantName, i.barcode, i.sku, i.category].some((x) => x && x.toLowerCase().includes(s))) : items
    return [...list].sort((a, b) => a.name.localeCompare(b.name) || a.variantName.localeCompare(b.variantName))
  }, [items, q])

  if (!isOpen) return null
  const allShown = shown.length > 0 && shown.every((i) => picked.has(i.variantId))
  const toggle = (id: number) => setPicked((p) => { const s = new Set(p); s.has(id) ? s.delete(id) : s.add(id); return s })
  const toggleAll = () => setPicked((p) => { const s = new Set(p); shown.forEach((i) => (allShown ? s.delete(i.variantId) : s.add(i.variantId))); return s })
  const chosen = items.filter((i) => picked.has(i.variantId))
  const labels = chosen.reduce((t, i) => t + (mode === 'stock' ? Math.max(1, i.stock) : n), 0)
  const products = new Set(chosen.map((i) => i.productId)).size

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4 overflow-hidden animate-in fade-in duration-150">
        <div className="absolute inset-0" onClick={onClose} />
        <div className="relative z-10 bg-white w-full max-w-2xl h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[88dvh] rounded-none sm:rounded-2xl border-0 sm:border border-black/10 shadow-2xl overflow-hidden flex flex-col">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6 border-b border-black/10 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#c9897a] via-[#a65f4e] to-[#1c284f] text-white shadow-md"><Tags size={18} /></span>
              <div className="min-w-0">
                <h3 className="text-lg font-black tracking-tight text-[#1c284f] leading-tight">Labels for Generated Barcodes</h3>
                <p className="text-[10px] font-semibold text-[#1c284f]/45 truncate">Pick items that already have a barcode to print their labels again</p>
              </div>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-xl border border-black/10 bg-white hover:bg-[#1c284f] hover:text-white flex items-center justify-center text-[#1c284f] transition-colors cursor-pointer"><X size={16} /></button>
          </div>

          <div className="px-4 py-3 sm:px-6 border-b border-black/10 bg-[#fcf6f4] shrink-0 space-y-2.5">
            <div className="flex h-10 items-center gap-2 rounded-xl border border-black/10 bg-white px-3 focus-within:border-[#c9897a] focus-within:ring-2 focus-within:ring-[#c9897a]/20">
              <Search size={14} className="text-[#a65f4e] shrink-0" />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product, size, barcode or SKU" className="w-full bg-transparent text-xs font-semibold text-[#1c284f] outline-none placeholder:font-medium placeholder:text-gray-400" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-[#1c284f] cursor-pointer">
                <input type="checkbox" checked={allShown} onChange={toggleAll} disabled={!shown.length} className="accent-[#a65f4e] w-4 h-4 cursor-pointer" />
                Select all{q.trim() ? ' shown' : ''} ({shown.length})
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-[9px] font-black uppercase tracking-wider text-[#8f5a4a]">Labels each</span>
                <div className="flex rounded-lg border border-[#c9897a]/50 bg-white p-0.5">
                  {(['fixed', 'stock'] as const).map((m) => (
                    <button key={m} type="button" onClick={() => setMode(m)} className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors ${mode === m ? 'bg-[#1c284f] text-white' : 'text-[#8f5a4a] hover:bg-[#f8ece8]'}`}>
                      {m === 'fixed' ? 'Number' : 'Same as stock'}
                    </button>
                  ))}
                </div>
                {mode === 'fixed' && (
                  <div className="flex h-8 items-center rounded-lg border border-black/10 bg-white">
                    <button type="button" aria-label="Fewer labels" onClick={() => setN((v) => Math.max(1, v - 1))} className="flex h-full w-7 items-center justify-center text-[#a65f4e] cursor-pointer"><Minus size={12} /></button>
                    <input aria-label="Labels per item" inputMode="numeric" value={n} onChange={(e) => setN(Math.max(1, Math.min(999, parseInt(e.target.value.replace(/\D/g, ''), 10) || 1)))} className="w-9 bg-transparent text-center text-xs font-black text-[#1c284f] outline-none" />
                    <button type="button" aria-label="More labels" onClick={() => setN((v) => Math.min(999, v + 1))} className="flex h-full w-7 items-center justify-center text-[#a65f4e] cursor-pointer"><Plus size={12} /></button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-black/5 min-h-[200px]">
            {items.length === 0 ? (
              <p className="p-8 text-center text-xs font-semibold text-[#1c284f]/50">No item has a barcode yet. Generate barcodes first, then print their labels here.</p>
            ) : shown.length === 0 ? (
              <p className="p-8 text-center text-xs font-semibold text-[#1c284f]/50">Nothing matches “{q}”.</p>
            ) : shown.map((i) => {
              const on = picked.has(i.variantId)
              return (
                <label key={i.variantId} className={`flex items-center gap-3 px-4 py-2.5 sm:px-6 cursor-pointer transition-colors ${on ? 'bg-[#f8ece8]' : 'hover:bg-[#fcf6f4]'}`}>
                  <input type="checkbox" checked={on} onChange={() => toggle(i.variantId)} className="accent-[#a65f4e] w-4 h-4 shrink-0 cursor-pointer" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-black text-[#1c284f]">{i.name}{i.variantName && i.variantName !== 'Default' ? <span className="font-semibold text-[#8f5a4a]"> · {i.variantName}</span> : null}</p>
                    <p className="truncate font-mono text-[10px] text-[#1c284f]/70">{i.barcode}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-xs font-black text-[#1c284f]">${(i.price / 100).toFixed(i.price % 100 ? 2 : 0)}</span>
                    <span className="block text-[10px] font-semibold text-[#1c284f]/50">Stock: {i.stock}</span>
                  </div>
                </label>
              )
            })}
          </div>

          <div className="flex items-center justify-between gap-2 px-4 py-3 sm:px-6 border-t border-black/10 bg-white shrink-0 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
            <span className="text-[11px] font-semibold text-[#1c284f]/60 truncate">
              {chosen.length ? `${chosen.length} item${chosen.length > 1 ? 's' : ''} from ${products} product${products > 1 ? 's' : ''} · ${labels} labels` : 'Nothing picked yet'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-black/10 text-[11px] font-black uppercase tracking-wider text-[#1c284f] hover:bg-black/5 cursor-pointer">Cancel</button>
              <button type="button" disabled={!chosen.length} onClick={() => onAdd(chosen, mode === 'stock' ? { mode } : { mode, n })} className="px-4 sm:px-5 py-2.5 rounded-xl bg-[#1c284f] text-white text-[11px] font-black uppercase tracking-wider hover:brightness-110 disabled:opacity-50 cursor-pointer flex items-center gap-1.5">
                <Plus size={13} /> Add to Queue
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  )
}
