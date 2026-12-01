'use client'

import { useRef, useState, useEffect } from 'react'
import type { AppState, ProjectPreset, CompassOrientation } from '@/types'
import { fmt, parseArea, calcForward, suggestDownPayment } from '@/lib/calculator'
import { useEmbedded } from '@/lib/embedded'
import { useSharedConditions } from '@/lib/useSharedConditions'
import { APARTMENT_TYPES } from '@/config/constants'
import { imperialTemplate } from '@/projectTemplates/imperial'
import { towersTemplate } from '@/projectTemplates/towers'
import { azurPrimeTemplate } from '@/projectTemplates/azurPrime'
import { azurResidenceTemplate } from '@/projectTemplates/azurResidence'
import { saveApartment, loadApartments, loadApartmentWithPlan, loadProjectSitePlan, NO_VIEW_POINT } from '@/lib/storage'
import { SITEPLAN_TEMPLATES, FLOORPLAN_TEMPLATES, FLOORPLAN_TABS, templatesForProject, templateBlocks, blockLabel } from '@/config/templateAssets'
import type { ApartmentEntry } from '@/types'

const fmtNum = (n: number) =>
  n > 0 ? n.toLocaleString('ru-RU').replace(/ /g, ' ') : ''

interface Props {
  state: AppState
  onChange: (updates: Partial<AppState>) => void
  onOpenSitePlanEditor: () => void
  onBack: () => void
  onMsg?: (msg: string) => void
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-xs font-semibold text-imperial-navy uppercase tracking-widest mb-1.5">
      {children}
    </div>
  )
}

function Divider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 my-4">
      <div className="flex-1 h-px bg-imperial-greige" />
      <span className="text-xs text-imperial-bronze font-semibold uppercase tracking-widest whitespace-nowrap">
        {label}
      </span>
      <div className="flex-1 h-px bg-imperial-greige" />
    </div>
  )
}

const COMPASS_PRESETS: Record<string, CompassOrientation & { label: string }> = {
  imperial: { label: 'Империал (З=верх)', northAngle: 0, eastAngle: 90, southAngle: 180, westAngle: 270 },
  standard: { label: 'Стандарт (С=верх)', northAngle: 270, eastAngle: 0, southAngle: 90, westAngle: 180 },
}

export default function OfferBuilderPanel({ state, onChange, onOpenSitePlanEditor, onBack, onMsg }: Props) {
  const planFileRef = useRef<HTMLInputElement>(null)
  const embedded = useEmbedded()
  const area = parseArea(state.area)
  const locked = state.productionLock

  // Live calculation — fully standalone, no dependency on offerCalcResult from quick calculator
  const pricePerSqm = state.offerPricePerSqm || 0
  const months = state.offerMonths || 36
  const dp = state.downPayment
  const sharedConditions = useSharedConditions(state.projectTemplate, state.offerPaymentMode)
  const lastConditionsRevision = useRef<number | null>(null)
  useEffect(() => {
    const revision = sharedConditions.revision
    if (revision === null) return
    if (lastConditionsRevision.current !== null && lastConditionsRevision.current !== revision) {
      onChange({ offerPricePerSqm: 0, offerCalcResult: null })
      onMsg?.('Условия изменились. Выберите актуальную цену ещё раз.')
    }
    lastConditionsRevision.current = revision
  }, [sharedConditions.revision, onChange, onMsg])
  // Imperial terrace surcharge: +5 000 ₽/m² when hasTerrace is set
  const terraceSurcharge = state.projectTemplate === 'imperial' && state.hasTerrace ? 5_000 : 0
  const effectivePpm = pricePerSqm + terraceSurcharge
  const liveCalc = area > 0 && pricePerSqm > 0 ? calcForward(area, effectivePpm, dp, months) : null

  // Local state for formatted DP input
  const [dpInputStr, setDpInputStr] = useState(() => fmtNum(state.downPayment))
  useEffect(() => {
    setDpInputStr(state.downPayment > 0 ? fmtNum(state.downPayment) : '')
  }, [state.downPayment])

  // Apartment library picker
  const [showAptPicker, setShowAptPicker] = useState(false)
  const [savedApts, setSavedApts] = useState<ApartmentEntry[]>([])

  // Bundled template pickers
  const [showPlanTemplates, setShowPlanTemplates] = useState(false)
  const [showSitePlanTemplates, setShowSitePlanTemplates] = useState(false)
  // Floorplan picker tab — defaults to the card's current project
  const [planTab, setPlanTab] = useState<string>('imperial')
  // Block filter inside the project tab — defaults to the card's block
  const [planBlock, setPlanBlock] = useState<number | null>(null)
  const tabTemplates = FLOORPLAN_TEMPLATES.filter(t => t.project === planTab)
  // One chip per distinct block set: Imperial «Блок 2», Towers «Блок 1–3»
  const blockGroups = Array.from(
    new Map(tabTemplates.map(templateBlocks).filter(b => b.length > 0).map(b => [b.join(','), b])).values()
  ).sort((a, b) => Math.min(...a) - Math.min(...b))
  const activeGroup = (planBlock !== null ? blockGroups.find(g => g.includes(planBlock)) : undefined) ?? blockGroups[0] ?? null
  const visiblePlanTemplates = activeGroup === null
    ? tabTemplates
    : tabTemplates.filter(t => t.block === undefined || templateBlocks(t).join(',') === activeGroup.join(','))

  const handleOpenAptPicker = () => {
    const all = loadApartments()
    const forProject = state.projectTemplate !== 'none' ? all.filter(a => a.projectId === state.projectTemplate) : all
    setSavedApts(forProject.length > 0 ? forProject : all)
    setShowAptPicker(true)
  }

  const handleSelectApartment = (apt: ApartmentEntry) => {
    const full = loadApartmentWithPlan(apt)
    onChange({
      block: full.block,
      apartment: full.apartment,
      area: String(full.area),
      type: full.type,
      floors: full.floors,
      ceilingHeight: full.ceilingHeight,
      planImage: full.planImage,
      anchorX: full.anchorX,
      anchorY: full.anchorY,
      viewWest: full.viewWest,
      viewNorth: full.viewNorth,
      viewEast: full.viewEast,
      viewSouth: full.viewSouth,
      ...(sharedConditions.configured ? { offerPricePerSqm: 0, offerCalcResult: null } : {}),
    })
    setShowAptPicker(false)
    onMsg?.('Квартира загружена ✓')
  }

  const handleSaveApartment = () => {
    if (!area || !state.apartment) {
      onMsg?.('Укажите номер квартиры и площадь')
      return
    }
    const ok = saveApartment({
      id: `${state.projectTemplate}-b${state.block}-${state.apartment}`,
      projectId: state.projectTemplate,
      block: state.block,
      apartment: state.apartment,
      area,
      type: state.type,
      floors: state.floors,
      ceilingHeight: state.ceilingHeight,
      planImage: state.planImage,
      anchorX: state.anchorX,
      anchorY: state.anchorY,
      viewWest: state.viewWest,
      viewNorth: state.viewNorth,
      viewEast: state.viewEast,
      viewSouth: state.viewSouth,
      lastPricePerM2: state.offerPricePerSqm || undefined,
      savedAt: Date.now(),
    })
    onMsg?.(ok ? 'Квартира сохранена в библиотеку ✓' : 'Ошибка: хранилище браузера переполнено')
  }

  const handlePlanUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => {
      onChange({ planImage: ev.target?.result as string, planLocked: false })
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  const syncCalc = (a: number, p: number, d: number, m: number) => {
    if (a <= 0 || p <= 0) return null
    return calcForward(a, p, d, m)
  }

  const handleDpChange = (rawValue: string) => {
    // Spaces between thousands while typing — «3 000 000», not «3000000»
    const d = rawValue.replace(/\D/g, '')
    setDpInputStr(d ? fmtNum(Number(d)) : '')
    const newDP = parseFloat(rawValue.replace(/[\s ]/g, '')) || 0
    if (newDP < 0 || isNaN(newDP)) return
    const calc = syncCalc(area, effectivePpm, newDP, months)
    onChange({ downPayment: newDP, offerCalcResult: calc })
  }

  const handlePriceChange = (rawValue: string) => {
    const p = parseFloat(rawValue.replace(/[\s ]/g, '')) || 0
    const terrace = state.projectTemplate === 'imperial' && state.hasTerrace ? 5_000 : 0
    const calc = syncCalc(area, p + terrace, dp, months)
    onChange({ offerPricePerSqm: p, offerCalcResult: calc })
  }

  // Months typed as a string so the field can be cleared and retyped
  // (v1 snapped an empty field straight back to 36)
  const [monthsStr, setMonthsStr] = useState(() => String(months))
  useEffect(() => {
    setMonthsStr(prev => (parseInt(prev, 10) === months ? prev : String(months)))
  }, [months])

  const handleMonthsChange = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 3)
    setMonthsStr(digits)
    const m = parseInt(digits, 10)
    if (!m) return
    const calc = syncCalc(area, effectivePpm, dp, m)
    onChange({ offerMonths: m, offerCalcResult: calc })
  }

  return (
    <aside className="w-full lg:w-[380px] lg:h-full bg-white border-r border-imperial-greige flex flex-col overflow-hidden shadow-lg flex-shrink-0">
      {/* Header */}
      {/* Embedded on a phone the same header sits above the tabs (see TabBar) */}
      <div className={`bg-imperial-navy px-5 py-4 flex-shrink-0 border-b-2 border-imperial-bronze ${embedded ? 'hidden lg:block' : ''}`}>
        <div className="text-white font-display text-xl tracking-[0.25em]">iWEL</div>
        <div className="text-imperial-bronze text-xs tracking-[0.3em] mt-1 uppercase">Конструктор коммерческого предложения · 2.0</div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">

        {/* ── ПРОЕКТ ── */}
        <Divider label="Проект" />

        <div className="mb-3">
          <Label>Шаблон проекта</Label>
          <div className="flex gap-1.5">
            {([
              { v: 'imperial' as ProjectPreset, l: 'Империал' },
              { v: 'towers' as ProjectPreset, l: 'Towers' },
              { v: 'azur-prime' as ProjectPreset, l: 'AZUR Prime' },
              { v: 'azur-residence' as ProjectPreset, l: 'AZUR Residence' },
            ]).map(({ v, l }) => (
              <button
                key={v}
                disabled={locked}
                onClick={() => {
                  if (locked) return
                  const tplMap: Record<string, typeof imperialTemplate | null> = {
                    imperial: imperialTemplate,
                    towers: towersTemplate,
                    'azur-prime': azurPrimeTemplate,
                    'azur-residence': azurResidenceTemplate,
                  }
                  const tpl = tplMap[v] ?? null
                  const savedSitePlan = loadProjectSitePlan(v)
                  onChange({
                    projectTemplate: v,
                    ...(sharedConditions.configured && state.projectTemplate !== v ? { offerPricePerSqm: 0, offerCalcResult: null } : {}),
                    address: tpl?.address ?? state.address,
                    compassOrientation: tpl?.compassOrientation ?? state.compassOrientation,
                    ceilingHeight: tpl?.defaultCeilingHeight ?? state.ceilingHeight,
                    ...(savedSitePlan !== null ? { customSitePlan: savedSitePlan } : {}),
                    ...NO_VIEW_POINT,
                  })
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded border transition-colors disabled:opacity-40 disabled:cursor-not-allowed
                  ${state.projectTemplate === v
                    ? 'bg-imperial-bronze text-white border-imperial-bronze'
                    : 'border-imperial-greige text-imperial-navy hover:border-imperial-bronze'
                  }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {/* Payment mode toggle — here so it's visible without scrolling */}
        <div className="mb-4">
          <Label>Тип оплаты</Label>
          <div className="flex rounded overflow-hidden border-2 border-imperial-navy">
            {([
              { v: 'installment' as const, l: 'Рассрочка' },
              { v: 'full' as const, l: '100% Оплата' },
            ]).map(({ v, l }) => (
              <button
                key={v}
                onClick={() => onChange({ offerPaymentMode: v, ...(sharedConditions.configured && state.offerPaymentMode !== v ? { offerPricePerSqm: 0, offerCalcResult: null } : {}) })}
                className={`flex-1 py-2 text-xs font-bold transition-colors tracking-wide uppercase
                  ${state.offerPaymentMode === v
                    ? 'bg-imperial-navy text-white'
                    : 'bg-transparent text-imperial-navy hover:bg-imperial-ivory'
                  }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3">
          <Label>Адрес проекта</Label>
          <input
            type="text"
            value={state.address}
            onChange={e => onChange({ address: e.target.value })}
            disabled={locked}
            placeholder="Каспийск, Каспийское шоссе, 1А"
            className="w-full border border-imperial-greige rounded px-3 py-2 text-sm text-imperial-navy focus:outline-none focus:border-imperial-bronze disabled:opacity-50 disabled:bg-imperial-ivory"
          />
        </div>

        <div className="mb-3">
          <Label>Комментарий менеджера</Label>
          <textarea
            value={state.managerComment}
            onChange={e => onChange({ managerComment: e.target.value })}
            placeholder="Современный дом для больших планов..."
            rows={2}
            className="w-full border border-imperial-greige rounded px-3 py-2 text-sm text-imperial-navy focus:outline-none focus:border-imperial-bronze resize-none"
          />
        </div>

        {/* ── КВАРТИРА ── */}
        <Divider label="Квартира" />

        <div className="mb-3">
          <button
            onClick={handleOpenAptPicker}
            className="w-full py-2.5 border border-imperial-bronze rounded text-xs text-imperial-bronze hover:bg-imperial-beige transition-colors font-semibold tracking-wide"
          >
            📂 ВЫБРАТЬ СОХРАНЁННУЮ КВАРТИРУ
          </button>
        </div>

        {showAptPicker && (
          <div className="mb-3 border border-imperial-greige rounded overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2 bg-imperial-ivory border-b border-imperial-greige">
              <span className="text-xs font-semibold text-imperial-navy uppercase tracking-wide">Сохранённые квартиры</span>
              <button onClick={() => setShowAptPicker(false)} className="text-gray-400 hover:text-imperial-navy text-base leading-none">×</button>
            </div>
            {savedApts.length === 0 ? (
              <div className="py-4 text-xs text-gray-400 text-center">Нет сохранённых квартир</div>
            ) : (
              <div className="max-h-48 overflow-y-auto">
                {savedApts.map(apt => (
                  <button
                    key={apt.id}
                    onClick={() => handleSelectApartment(apt)}
                    className="w-full text-left px-3 py-2.5 border-b border-imperial-greige last:border-0 hover:bg-imperial-ivory transition-colors"
                  >
                    <div className="text-xs font-semibold text-imperial-navy">
                      Блок {apt.block} · кв. {apt.apartment} · {apt.area} м²
                    </div>
                    <div className="text-xs text-gray-400 mt-0.5">
                      {apt.type} · {apt.ceilingHeight} м
                      {apt.lastPricePerM2 ? ` · ${apt.lastPricePerM2.toLocaleString('ru-RU')} ₽/м²` : ''}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <Label>Блок</Label>
            <div className="grid grid-cols-5 gap-1">
              {[1, 2, 3, 4, 5].map(n => (
                <button
                  key={n}
                  onClick={() => onChange({ block: n, ...(sharedConditions.configured && state.block !== n ? { offerPricePerSqm: 0, offerCalcResult: null } : {}) })}
                  className={`w-full h-9 rounded text-sm font-bold border transition-colors
                    ${state.block === n
                      ? 'bg-imperial-navy text-white border-imperial-navy'
                      : 'bg-transparent text-imperial-navy border-imperial-greige hover:border-imperial-navy'
                    }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div>
            <Label>Номер квартиры</Label>
            <input
              type="text"
              value={state.apartment}
              onChange={e => onChange({ apartment: e.target.value })}
              placeholder="142"
              className="w-full border border-imperial-greige rounded px-3 py-2 text-sm text-imperial-navy focus:outline-none focus:border-imperial-bronze"
            />
          </div>
        </div>

        <div className="mb-3">
          <Label>Тип квартиры</Label>
          <div className="grid grid-cols-3 gap-1.5">
            {APARTMENT_TYPES.map(t => (
              <button
                key={t}
                onClick={() => onChange({ type: t, ...(sharedConditions.configured && state.type !== t ? { offerPricePerSqm: 0, offerCalcResult: null } : {}) })}
                className={`py-1.5 px-2 rounded text-xs font-semibold border transition-colors
                  ${state.type === t
                    ? 'bg-imperial-navy text-white border-imperial-navy'
                    : 'bg-transparent text-imperial-navy border-imperial-greige hover:border-imperial-navy'
                  }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Terrace surcharge — Imperial only */}
        {state.projectTemplate === 'imperial' && (
          <div className="mb-3">
            <button
              onClick={() => {
                const newHasTerrace = !state.hasTerrace
                const newSurcharge = state.projectTemplate === 'imperial' && newHasTerrace ? 5_000 : 0
                const newEffPpm = pricePerSqm + newSurcharge
                const newCalc = area > 0 && pricePerSqm > 0 ? calcForward(area, newEffPpm, dp, months) : null
                onChange({ hasTerrace: newHasTerrace, offerCalcResult: newCalc })
              }}
              className={`flex items-center gap-2 w-full py-2 px-3 rounded border text-xs font-semibold transition-colors
                ${state.hasTerrace
                  ? 'bg-imperial-bronze text-white border-imperial-bronze'
                  : 'bg-transparent text-imperial-navy border-imperial-greige hover:border-imperial-bronze'
                }`}
            >
              <span className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 ${state.hasTerrace ? 'bg-white border-white' : 'border-imperial-greige'}`}>
                {state.hasTerrace && <span className="text-imperial-bronze text-xs font-bold">✓</span>}
              </span>
              Терраса (+5 000 ₽/м²)
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <Label>Площадь, м²</Label>
            <input
              type="text"
              inputMode="decimal"
              value={state.area}
              onChange={e => {
                const newArea = parseArea(e.target.value)
                const isDpDefault = dp === 0 || dp === 1_000_000 || dp === 2_500_000
                const newDp = isDpDefault ? suggestDownPayment(newArea) : dp
                const calc = newArea > 0 && pricePerSqm > 0 ? calcForward(newArea, effectivePpm, newDp, months) : null
                onChange({ area: e.target.value, downPayment: newDp, offerCalcResult: sharedConditions.configured ? null : calc, ...(sharedConditions.configured ? { offerPricePerSqm: 0 } : {}) })
              }}
              placeholder="82.88"
              className="w-full border border-imperial-greige rounded px-3 py-2 text-sm text-imperial-navy focus:outline-none focus:border-imperial-bronze"
            />
            {area > 0 && (
              <div className="text-xs text-imperial-bronze mt-1">{area.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} м²</div>
            )}
          </div>
          <div>
            <Label>Высота потолков, м</Label>
            <input
              type="number"
              step="0.01"
              value={state.ceilingHeight}
              onChange={e => onChange({ ceilingHeight: parseFloat(e.target.value) || 3.10 })}
              className="w-full border border-imperial-greige rounded px-3 py-2 text-sm text-imperial-navy focus:outline-none focus:border-imperial-bronze"
            />
          </div>
        </div>

        <div className="mb-3">
          <Label>Этажи (через запятую)</Label>
          <input
            type="text"
            value={state.floors}
            onChange={e => onChange({ floors: e.target.value, ...(sharedConditions.configured ? { offerPricePerSqm: 0, offerCalcResult: null } : {}) })}
            placeholder="7, 11, 12"
            className="w-full border border-imperial-greige rounded px-3 py-2 text-sm text-imperial-navy focus:outline-none focus:border-imperial-bronze"
          />
        </div>

        {/* ── РАСЧЁТ ── */}
        <Divider label="Расчёт" />

        {sharedConditions.configured && <div className="mb-3">
          <Label>Условие продаж</Label>
          {sharedConditions.loading && <p>Загружаем условия…</p>}
          {sharedConditions.error && <p role="alert">Не удалось загрузить актуальные условия. Проверьте цену перед расчётом.</p>}
          {!sharedConditions.loading && !sharedConditions.error && <select
            aria-label="Выберите условие продаж"
            value=""
            onChange={event => {
              const rate = sharedConditions.rates[Number(event.target.value)]
              if (!rate) return
              const newMonths = state.offerPaymentMode === 'installment' && rate.months ? rate.months : months
              const newPpm = rate.price + terraceSurcharge
              onChange({ offerPricePerSqm: rate.price, offerMonths: newMonths,
                offerCalcResult: area > 0 ? calcForward(area, newPpm, dp, newMonths) : null })
            }}
            className="w-full border border-imperial-greige rounded px-3 py-2 text-sm text-imperial-navy"
          >
            <option value="" disabled>Выберите условие для квартиры</option>
            {sharedConditions.rates.map((rate, index) => <option key={index} value={index}>{rate.label}</option>)}
          </select>}
          <p className="text-xs text-gray-500 mt-1">Выберите условие с учётом блока, площади и категории покупателя.</p>
        </div>}

        {/* Price per m² — always the primary input */}
        <div className="mb-3">
          <Label>Цена за м²</Label>
          <div className="relative">
            <input
              type="text"
              inputMode="numeric"
              value={pricePerSqm > 0 ? fmtNum(pricePerSqm) : ''}
              onChange={e => handlePriceChange(e.target.value)}
              placeholder="115 000"
              className="w-full border border-imperial-greige rounded px-3 py-2 text-sm text-imperial-navy focus:outline-none focus:border-imperial-bronze pr-12"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">₽/м²</span>
          </div>
        </div>

        {/* Live results block */}
        {liveCalc && (
          <div className="bg-imperial-ivory rounded-md p-3 border border-imperial-greige mb-3 space-y-2">
            {/* Terrace surcharge note */}
            {terraceSurcharge > 0 && (
              <div className="text-xs text-imperial-bronze font-semibold bg-amber-50 border border-amber-200 rounded px-2 py-1">
                +{terraceSurcharge.toLocaleString('ru-RU')} ₽/м² (терраса) → итого {effectivePpm.toLocaleString('ru-RU')} ₽/м²
              </div>
            )}
            {/* Total price */}
            <div className="flex justify-between items-baseline">
              <span className="text-xs text-gray-500">Полная стоимость</span>
              <span className="text-sm font-bold text-imperial-navy">{fmt(liveCalc.totalPrice)}</span>
            </div>

            {/* Recommended 30% DP — shown for installment + non-studio */}
            {state.offerPaymentMode === 'installment' && state.type !== 'Студия' && (
              <div className="flex justify-between items-baseline">
                <span className="text-xs font-semibold text-imperial-bronze">Рекомендуемый ПВ (30%)</span>
                <span className="text-sm font-bold text-imperial-bronze">{fmt(Math.round(liveCalc.totalPrice * 0.3))}</span>
              </div>
            )}

            {state.offerPaymentMode === 'installment' && state.type !== 'Студия' && (
              <>
                {/* DP input */}
                <div>
                  <div className="text-xs text-gray-500 mb-1">Первоначальный взнос</div>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={dpInputStr}
                    onChange={e => handleDpChange(e.target.value)}
                    onBlur={() => setDpInputStr(state.downPayment > 0 ? fmtNum(state.downPayment) : '')}
                    placeholder="1 000 000"
                    className="w-full border border-imperial-greige rounded px-2 py-1.5 text-sm text-imperial-navy focus:outline-none focus:border-imperial-bronze"
                  />
                  {area >= 85 && state.downPayment > 0 && state.downPayment < 2_500_000 && (
                    <div className="text-xs text-imperial-bronze mt-0.5">Мин. взнос 2 500 000 ₽</div>
                  )}
                  {state.downPayment > 0 && liveCalc.totalPrice > 0 && state.downPayment >= liveCalc.totalPrice && (
                    <div className="text-xs text-red-500 mt-0.5">Взнос не может превышать стоимость</div>
                  )}
                </div>

                {/* Remaining */}
                <div className="flex justify-between items-baseline">
                  <span className="text-xs text-gray-500">Остаток</span>
                  <span className="text-sm text-imperial-navy">{fmt(liveCalc.remainingBalance)}</span>
                </div>

                {/* Monthly */}
                <div className="flex justify-between items-baseline border-t border-imperial-greige pt-1.5">
                  <span className="text-xs text-gray-500">Платёж/мес × {months} мес</span>
                  <span className="text-base font-bold text-imperial-bronze">{fmt(liveCalc.monthlyPayment)}</span>
                </div>
              </>
            )}
          </div>
        )}

        {/* Months — only for installment mode */}
        {liveCalc && state.offerPaymentMode === 'installment' && state.type !== 'Студия' && (
          <div className="mb-3">
            <Label>Срок рассрочки, мес</Label>
            <input
              type="text"
              inputMode="numeric"
              value={monthsStr}
              placeholder="36"
              onChange={e => handleMonthsChange(e.target.value)}
              onBlur={() => { if (!parseInt(monthsStr, 10)) setMonthsStr(String(months)) }}
              className="w-full border border-imperial-greige rounded px-3 py-2 text-sm text-imperial-navy focus:outline-none focus:border-imperial-bronze"
            />
          </div>
        )}

        {/* ── ПЛАНИРОВКА ── */}
        <Divider label="Планировка" />

        <input
          ref={planFileRef}
          type="file"
          accept="image/*,.webp,.svg"
          style={{ display: 'none' }}
          onChange={handlePlanUpload}
        />

        {/* Bundled floorplan templates */}
        <button
          onClick={() => {
            setShowPlanTemplates(v => !v)
            // open on the tab of the card's current project
            if (state.projectTemplate === 'imperial' || state.projectTemplate === 'towers') {
              setPlanTab(state.projectTemplate)
            }
            setPlanBlock(state.block)
          }}
          className="w-full py-2.5 border border-imperial-bronze rounded text-xs text-imperial-bronze hover:bg-imperial-beige transition-colors font-semibold tracking-wide mb-3"
        >
          🖼 ШАБЛОННЫЕ ПЛАНИРОВКИ
        </button>

        {showPlanTemplates && (
          <div className="mb-3 border border-imperial-greige rounded overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2 bg-imperial-ivory border-b border-imperial-greige">
              <span className="text-xs font-semibold text-imperial-navy uppercase tracking-wide">Планировки проектов</span>
              <button onClick={() => setShowPlanTemplates(false)} className="text-gray-400 hover:text-imperial-navy text-base leading-none">×</button>
            </div>
            {/* Project tabs */}
            <div className="flex border-b border-imperial-greige">
              {FLOORPLAN_TABS.map(tab => (
                <button
                  key={tab.key}
                  onClick={() => setPlanTab(tab.key)}
                  className={`flex-1 py-2 text-xs font-semibold tracking-wide transition-colors
                    ${planTab === tab.key
                      ? 'bg-imperial-navy text-white'
                      : 'bg-white text-imperial-navy hover:bg-imperial-ivory'
                    }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {/* Block filter */}
            {blockGroups.length > 0 && (
              <div className="flex flex-wrap gap-1.5 px-2 pt-2">
                {blockGroups.map(g => (
                  <button
                    key={g.join(',')}
                    onClick={() => setPlanBlock(g[0])}
                    className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors
                      ${activeGroup === g
                        ? 'bg-imperial-bronze border-imperial-bronze text-white'
                        : 'bg-white border-imperial-greige text-imperial-navy hover:border-imperial-bronze'
                      }`}
                  >
                    {blockLabel(g)}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 p-2 max-h-[65vh] lg:max-h-80 overflow-y-auto">
              {visiblePlanTemplates.map(t => (
                <button
                  key={t.id}
                  onClick={() => {
                    onChange({ planImage: t.src, planLocked: false })
                    setShowPlanTemplates(false)
                    onMsg?.(`Планировка «${t.label}${t.block !== undefined ? ` · ${blockLabel(templateBlocks(t)).toLowerCase()}` : ''}» выбрана ✓`)
                  }}
                  className="border border-imperial-greige rounded overflow-hidden hover:border-imperial-bronze transition-colors bg-imperial-ivory"
                >
                  <div className="h-24 flex items-center justify-center p-1 bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={t.src} alt={t.label} className="max-w-full max-h-full object-contain" loading="lazy" />
                  </div>
                  <div className="text-[11px] text-imperial-navy px-1.5 py-1 text-left leading-tight">
                    {t.label.replace(/^[^·]+· /, '')}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {state.planImage ? (
          <div className="mb-3">
            <div className="relative border border-imperial-greige rounded overflow-hidden bg-imperial-ivory h-40 flex items-center justify-center mb-2">
              <img
                src={state.planImage}
                alt="Планировка"
                className="max-w-full max-h-full object-contain"
              />
              {state.planLocked && (
                <div className="absolute top-1 right-1 bg-imperial-bronze text-white text-xs px-1.5 py-0.5 rounded">
                  🔒
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => !state.productionLock && planFileRef.current?.click()}
                disabled={state.productionLock}
                className="flex-1 py-2 text-xs border border-imperial-greige rounded text-imperial-navy hover:border-imperial-bronze transition-colors disabled:opacity-40"
              >
                Заменить
              </button>
              <button
                onClick={() => !state.productionLock && onChange({ planLocked: !state.planLocked })}
                disabled={state.productionLock}
                className={`flex-1 py-2 text-xs rounded font-semibold transition-colors disabled:opacity-40
                  ${state.planLocked
                    ? 'bg-imperial-bronze text-white'
                    : 'border border-imperial-bronze text-imperial-bronze'
                  }`}
              >
                {state.planLocked ? '🔒 Разблокировать' : '🔒 Заблокировать'}
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => planFileRef.current?.click()}
            className="w-full py-4 border-2 border-dashed border-imperial-greige rounded text-imperial-bronze text-sm hover:border-imperial-bronze transition-colors mb-3 flex flex-col items-center gap-1"
          >
            <span className="text-2xl">+</span>
            <span className="text-xs font-semibold tracking-wider uppercase">Загрузить планировку</span>
            <span className="text-xs text-gray-400">PNG, JPG, WEBP, SVG — pixel perfect</span>
          </button>
        )}

        {/* ── ГЕНПЛАН И ВИДЫ ── */}
        <Divider label="Расположение и вид" />

        {state.customSitePlan && (
          <div className="mb-3 border border-imperial-greige rounded overflow-hidden bg-imperial-ivory h-28 flex items-center justify-center relative">
            <img src={state.customSitePlan} alt="Генплан" className="max-w-full max-h-full object-contain" />
            <div className="absolute bottom-1 right-1 text-xs text-gray-400 bg-white bg-opacity-80 px-1.5 py-0.5 rounded">
              {state.projectTemplate !== 'none' ? state.projectTemplate.toUpperCase() : 'генплан'}
            </div>
          </div>
        )}

        {/* Bundled site plan templates */}
        <button
          onClick={() => setShowSitePlanTemplates(v => !v)}
          className="w-full py-2.5 border border-imperial-bronze rounded text-xs text-imperial-bronze hover:bg-imperial-beige transition-colors font-semibold tracking-wide mb-2"
        >
          🗺 ГЕНПЛАНЫ ПРОЕКТОВ
        </button>

        {showSitePlanTemplates && (
          <div className="mb-3 border border-imperial-greige rounded overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2 bg-imperial-ivory border-b border-imperial-greige">
              <span className="text-xs font-semibold text-imperial-navy uppercase tracking-wide">Генпланы проектов</span>
              <button onClick={() => setShowSitePlanTemplates(false)} className="text-gray-400 hover:text-imperial-navy text-base leading-none">×</button>
            </div>
            <div className="flex flex-col gap-2 p-2">
              {templatesForProject(SITEPLAN_TEMPLATES, state.projectTemplate).map(t => (
                <button
                  key={t.id}
                  onClick={() => {
                    onChange({ customSitePlan: t.src, ...NO_VIEW_POINT })
                    setShowSitePlanTemplates(false)
                    onMsg?.(`Генплан «${t.label}» выбран ✓`)
                  }}
                  className="border border-imperial-greige rounded overflow-hidden hover:border-imperial-bronze transition-colors bg-imperial-ivory text-left"
                >
                  <div className="h-24 flex items-center justify-center bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={t.src} alt={t.label} className="max-w-full max-h-full object-contain" loading="lazy" />
                  </div>
                  <div className="text-xs text-imperial-navy px-2 py-1.5">{t.label}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          onClick={onOpenSitePlanEditor}
          className="w-full py-3 bg-imperial-ivory border border-imperial-bronze rounded text-imperial-bronze text-sm font-semibold hover:bg-imperial-beige transition-colors mb-2 tracking-wide"
        >
          🎯 Указать квартиру на генплане
        </button>

        {state.anchorX !== null && (
          <div className="text-xs text-center text-green-600 mb-3">
            ✓ Точка задана: {state.anchorX.toFixed(1)}% / {state.anchorY?.toFixed(1)}%
          </div>
        )}

        <div className="mb-3">
          <Label>Вид из окон</Label>
          <div className="grid grid-cols-2 gap-2">
            {([
              { key: 'viewWest', label: 'Запад' },
              { key: 'viewNorth', label: 'Север' },
              { key: 'viewEast', label: 'Восток' },
              { key: 'viewSouth', label: 'Юг' },
            ] as const).map(({ key, label }) => (
              <button
                key={key}
                onClick={() => onChange({ [key]: !state[key] })}
                className={`py-2 px-3 text-xs font-semibold rounded border transition-colors text-left
                  ${state[key]
                    ? 'bg-imperial-navy text-white border-imperial-navy'
                    : 'bg-transparent text-imperial-navy border-imperial-greige hover:border-imperial-navy'
                  }`}
              >
                {state[key] ? '✓ ' : ''}{label}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3">
          <Label>Ширина лучей</Label>
          <div className="flex gap-2">
            {(['NARROW', 'MEDIUM', 'WIDE'] as const).map(w => (
              <button
                key={w}
                onClick={() => onChange({ rayWidth: w })}
                className={`flex-1 py-1.5 text-xs font-semibold rounded border transition-colors
                  ${state.rayWidth === w
                    ? 'bg-imperial-navy text-white border-imperial-navy'
                    : 'border-imperial-greige text-imperial-navy hover:border-imperial-navy'
                  }`}
              >
                {w === 'NARROW' ? 'Узкий' : w === 'MEDIUM' ? 'Средний' : 'Широкий'}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3">
          <Label>Прозрачность лучей: {state.rayOpacity}%</Label>
          <input
            type="range"
            min="5"
            max="80"
            value={state.rayOpacity}
            onChange={e => onChange({ rayOpacity: Number(e.target.value) })}
            className="w-full cursor-pointer"
          />
        </div>

        <div className="mb-3">
          <Label>Ориентация компаса</Label>
          <div className="flex gap-2">
            {Object.entries(COMPASS_PRESETS).map(([key, preset]) => {
              const isActive = state.compassOrientation?.northAngle === preset.northAngle
              return (
                <button
                  key={key}
                  disabled={locked}
                  onClick={() => !locked && onChange({ compassOrientation: preset })}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded border transition-colors disabled:opacity-40 disabled:cursor-not-allowed
                    ${isActive
                      ? 'bg-imperial-navy text-white border-imperial-navy'
                      : 'border-imperial-greige text-imperial-navy hover:border-imperial-navy'
                    }`}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* ── СОХРАНЕНИЕ ── */}
        <Divider label="Сохранение" />

        <button
          onClick={handleSaveApartment}
          className="w-full py-2.5 border border-imperial-greige rounded text-xs text-imperial-navy hover:border-imperial-bronze transition-colors mb-3 font-semibold"
        >
          💾 Сохранить квартиру в библиотеку
        </button>

        {/* ── РЕЖИМ ── */}
        <button
          onClick={() => onChange({ productionLock: !state.productionLock })}
          className={`w-full py-2.5 rounded text-sm font-semibold border transition-colors mb-4
            ${state.productionLock
              ? 'bg-imperial-navy text-white border-imperial-navy'
              : 'border-imperial-greige text-imperial-navy hover:border-imperial-navy'
            }`}
        >
          {state.productionLock ? '🔒 РЕЖИМ МЕНЕДЖЕРА — Снять' : '🔓 Включить режим менеджера'}
        </button>
      </div>
    </aside>
  )
}
