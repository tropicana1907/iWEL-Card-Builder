'use client'

import { useEffect, useMemo, useState } from 'react'
import data from '@/data/availability.json'
import { floorPlanFor, floorPlansFor, planPosition, aptView } from '@/config/floorPlans'
import { findAptPlan } from '@/lib/aptPlan'

// Availability snapshot built from the Bitrix chessboards (scripts/availability).
// Only apartment number, block, floor, area and status — no buyer data.

export type AptStatus = 'free' | 'reserved' | 'sold' | 'not_for_sale'
export interface AvailabilityApt {
  block: string
  floor: number
  apt: string
  area: number
  status: AptStatus
  // Position №1–7 on floors with their own plans (matches the floorplan template «№N»)
  pos?: number
  ord?: number // column (riser) on the floor, when the chessboard numbering doesn't give it
  hide?: boolean // closed floor / riser without a number — grey cell, no number or area
  seaOverride?: boolean // Explicit editor correction; missing means use the project plan
}
export type AvailabilityProject = 'imperial' | 'towers' | 'azur-prime' | 'azur-residence'

interface Snapshot {
  updatedAt: string
  projects: Record<string, { source: string; skipped: string[]; apartments: AvailabilityApt[] }>
}
const ORIGINAL_SNAPSHOT = data as Snapshot

const PROJECTS: { key: AvailabilityProject; label: string; blockWord: string; single?: boolean }[] = [
  { key: 'imperial', label: 'Империал', blockWord: 'Блок' },
  { key: 'towers', label: 'Towers', blockWord: 'Корпус' },
  { key: 'azur-prime', label: 'AZUR Prime', blockWord: 'Корпус', single: true },
  { key: 'azur-residence', label: 'AZUR Residence', blockWord: 'Корпус', single: true },
]

const SIZE_FILTERS: { key: string; label: string; test: (a: number) => boolean }[] = [
  { key: 'all', label: 'Все', test: () => true },
  { key: 'studio', label: 'Студии', test: a => a < 30 },
  { key: 's50', label: '30–50 м²', test: a => a >= 30 && a < 50 },
  { key: 's70', label: '50–70 м²', test: a => a >= 50 && a < 70 },
  { key: 's90', label: '70–90 м²', test: a => a >= 70 && a < 90 },
  { key: 'big', label: 'от 90 м²', test: a => a >= 90 },
]

const STATUS_STYLE: Record<AptStatus, string> = {
  free: 'bg-white border-imperial-bronze text-imperial-navy hover:bg-imperial-bronze hover:text-white cursor-pointer',
  reserved: 'bg-amber-50 border-amber-300 text-amber-800 cursor-pointer',
  sold: 'bg-gray-100 border-gray-300 text-gray-500',
  not_for_sale: 'bg-gray-200 border-gray-200 text-gray-400',
}

// On the floor plan the apartments on sale wear the iWEL brand blue (iwel.ru: #5287E4)
const PLAN_STATUS_STYLE: Record<AptStatus, string> = {
  ...STATUS_STYLE,
  free: 'bg-[#5287E4] border-[#5287E4] text-white hover:bg-[#3f72cc] hover:border-[#3f72cc] cursor-pointer',
}

const VIEW_KEY = 'iwel_availability_view'
function loadView(): { project: AvailabilityProject; block: string | null; size: string; seaOnly: boolean; floor: number | null } {
  const fallback = { project: 'imperial' as AvailabilityProject, block: null, size: 'all', seaOnly: false, floor: null }
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null')
    if (!v || !PROJECTS.some(p => p.key === v.project)) return fallback
    return {
      project: v.project,
      block: typeof v.block === 'string' ? v.block : null,
      size: SIZE_FILTERS.some(f => f.key === v.size) ? v.size : 'all',
      seaOnly: v.seaOnly === true,
      floor: typeof v.floor === 'number' ? v.floor : null,
    }
  } catch {
    return fallback
  }
}

const fmtArea = (a: number) => a.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
const fmtDate = (iso: string) => iso.split('-').reverse().join('.')
const aptNum = (s: string) => parseFloat(s.replace('/', '.')) || 0

export default function AvailabilityView({ onPick }: {
  onPick: (project: AvailabilityProject, apt: AvailabilityApt) => void
}) {
  // With a configured shared database, never silently show a stale snapshot
  // as current if the database cannot be reached.
  const [SNAPSHOT, setSnapshot] = useState<Snapshot>(ORIGINAL_SNAPSHOT)
  const [sharedState, setSharedState] = useState<'local' | 'loading' | 'ready' | 'error'>(
    process.env.NEXT_PUBLIC_IWEL_DATA_URL && process.env.NEXT_PUBLIC_IWEL_PUBLIC_KEY ? 'loading' : 'local',
  )
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_IWEL_DATA_URL
    const key = process.env.NEXT_PUBLIC_IWEL_PUBLIC_KEY
    if (!url || !key) return
    const controller = new AbortController()
    const endpoint = `${url.replace(/\/$/, '')}/rest/v1/iwel_live_feed?document_key=eq.availability&select=payload`
    let sequence = 0
    const refresh = () => {
      const current = ++sequence
      fetch(endpoint, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Shared availability unavailable')
        const rows = await response.json()
        const snapshot = rows?.[0]?.payload
        if (!snapshot || typeof snapshot.updatedAt !== 'string' || !snapshot.projects ||
          !PROJECTS.every(p => Array.isArray(snapshot.projects[p.key]?.apartments))) throw new Error('Invalid shared availability')
        if (current !== sequence) return
        setSnapshot(snapshot)
        setSharedState('ready')
      })
      .catch(error => { if (error.name !== 'AbortError' && current === sequence) setSharedState('error') })
    }
    const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(onVisible, 30_000)
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  // Remember the last view — the tab unmounts on every switch (owner: «вернулась — а там уже Империал»)
  const [saved] = useState(loadView)
  const [project, setProject] = useState<AvailabilityProject>(saved.project)
  const [block, setBlock] = useState<string | null>(saved.block)
  const [size, setSize] = useState(saved.size)
  const [seaOnly, setSeaOnly] = useState(saved.seaOnly)
  const [planFloor, setPlanFloor] = useState<number | null>(saved.floor)
  useEffect(() => {
    try { localStorage.setItem(VIEW_KEY, JSON.stringify({ project, block, size, seaOnly, floor: planFloor })) } catch {}
  }, [project, block, size, seaOnly, planFloor])

  // Small floorplan of an apartment on sale: pops up on hover (mouse), or as a card on the first tap (touch)
  const [preview, setPreview] = useState<{ a: AvailabilityApt; rect: DOMRect; touch: boolean } | null>(null)
  const [touch, setTouch] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(hover: none)')
    setTouch(mq.matches)
    const on = () => setTouch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  useEffect(() => setPreview(null), [project, block])
  const previewSrc = preview ? findAptPlan(project, preview.a)?.src : undefined
  const aptHandlers = (a: AvailabilityApt) => {
    const clickable = a.status === 'free' || a.status === 'reserved'
    if (!clickable) return {}
    return {
      onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
        if (!touch) setPreview({ a, rect: e.currentTarget.getBoundingClientRect(), touch: false })
      },
      onMouseLeave: () => { if (!touch) setPreview(null) },
      onClick: (e: React.MouseEvent<HTMLElement>) => {
        // On a phone the first tap shows the plan; «Сделать КП» on the card opens the offer
        if (touch && (findAptPlan(project, a) || a.status === 'reserved') && preview?.a !== a) {
          setPreview({ a, rect: e.currentTarget.getBoundingClientRect(), touch: true })
          return
        }
        onPick(project, a)
      },
    }
  }

  const proj = SNAPSHOT.projects[project]
  const meta = PROJECTS.find(p => p.key === project)!
  const blocks = useMemo(
    () => Array.from(new Set((proj?.apartments ?? []).map(a => a.block))).sort((a, b) => aptNum(a) - aptNum(b)),
    [proj],
  )
  const activeBlock = block !== null && blocks.includes(block) ? block : blocks[0]
  // A building may have several plans (AZUR Prime: 3rd floor with terraces, 4–7 typical) — picked by the shown floor
  const plans = activeBlock ? floorPlansFor(project, activeBlock) : []
  const isSea = (a: AvailabilityApt) => a.seaOverride ?? aptView(project, a.block, a.apt).some(v => v.sea)
  // The 🌊 mark is shown only on apartments still on sale — sold sea views would upset a client
  const showSea = (a: AvailabilityApt) => (a.status === 'free' || a.status === 'reserved') && isSea(a)
  const sizeOnly = SIZE_FILTERS.find(f => f.key === size)!.test
  const hasSea = (!!plans[0] && !!activeBlock && Object.values(plans[0].sides[activeBlock] ?? {}).some(sd => sd.sea)) ||
    (proj?.apartments ?? []).some(a => a.block === activeBlock && a.seaOverride === true)
  const sizeTest = (area: number, a?: AvailabilityApt) => sizeOnly(area) && (!hasSea || !seaOnly || !a || isSea(a))
  const viewText = (a: AvailabilityApt) => {
    const views = aptView(project, a.block, a.apt).filter(v => a.seaOverride !== false || !v.sea).map(v => v.label)
    if (a.seaOverride === true && !aptView(project, a.block, a.apt).some(v => v.sea)) views.unshift('Море')
    return views.join(' + ')
  }

  const inBlock = (proj?.apartments ?? []).filter(a => a.block === activeBlock)
  const floors = Array.from(new Set(inBlock.map(a => a.floor))).sort((a, b) => b - a)
  const perFloorMax = Math.max(0, ...floors.map(f => inBlock.filter(a => a.floor === f).length))
  const denseGrid = perFloorMax > 12
  const freeCount = (list: AvailabilityApt[]) => list.filter(a => a.status === 'free' && sizeTest(a.area, a)).length
  // Floor shown on the plan: the one picked, else the highest floor with a free apartment
  const planFloors = floors.filter(f => !!floorPlanFor(project, activeBlock!, f))
  const shownFloor = plans.length
    ? (planFloor !== null && planFloors.includes(planFloor) ? planFloor
      : planFloors.find(f => inBlock.some(a => a.floor === f && a.status === 'free')) ?? planFloors[0] ?? null)
    : null
  const plan = activeBlock && shownFloor !== null ? floorPlanFor(project, activeBlock, shownFloor) : null

  if (sharedState === 'loading' || sharedState === 'error') {
    return <div role="status" className="p-8 text-imperial-navy">{sharedState === 'loading'
      ? 'Загружаем наличие квартир…'
      : 'Не удалось загрузить актуальное наличие. Обратитесь к администратору и обновите страницу.'}</div>
  }

  return (
    <div className="min-h-full bg-imperial-beige px-4 py-5 lg:px-10 lg:py-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h1 className="font-display text-2xl text-imperial-navy tracking-wide">Наличие квартир</h1>
          <div className="text-xs text-gray-500">
            Данные на {fmtDate(SNAPSHOT.updatedAt)}{proj ? ` · ${proj.source}` : ''}
          </div>
        </div>

        {/* Project */}
        <div className="flex gap-2 mb-3">
          {PROJECTS.map(p => (
            <button
              key={p.key}
              onClick={() => { setProject(p.key); setBlock(null) }}
              className={`px-4 py-2 rounded text-sm font-semibold border transition-colors
                ${project === p.key ? 'bg-imperial-navy text-white border-imperial-navy' : 'bg-white text-imperial-navy border-imperial-greige hover:border-imperial-bronze'}`}
            >
              {p.label}
              <span className={`ml-2 text-xs ${project === p.key ? 'text-white/70' : 'text-imperial-bronze'}`}>
                {freeCount(SNAPSHOT.projects[p.key]?.apartments ?? [])}
              </span>
            </button>
          ))}
        </div>

        {/* Blocks */}
        <div className={`flex flex-wrap gap-1.5 mb-3 ${meta.single ? 'hidden' : ''}`}>
          {blocks.map(b => {
            const n = freeCount((proj?.apartments ?? []).filter(a => a.block === b))
            return (
              <button
                key={b}
                onClick={() => setBlock(b)}
                className={`px-3 py-1 rounded-full border text-xs font-semibold transition-colors
                  ${activeBlock === b ? 'bg-imperial-bronze border-imperial-bronze text-white' : 'bg-white border-imperial-greige text-imperial-navy hover:border-imperial-bronze'}`}
              >
                {meta.blockWord} {b} · {n}
              </button>
            )
          })}
        </div>

        {/* Size filter */}
        <div className="flex flex-wrap gap-1.5 mb-4">
          {SIZE_FILTERS.map(f => (
            <button
              key={f.key}
              onClick={() => setSize(f.key)}
              className={`px-2.5 py-1 rounded border text-xs transition-colors
                ${size === f.key ? 'bg-imperial-navy text-white border-imperial-navy' : 'bg-white text-imperial-navy border-imperial-greige hover:border-imperial-navy'}`}
            >
              {f.label}
            </button>
          ))}
          {hasSea && (
            <button
              onClick={() => setSeaOnly(v => !v)}
              className={`px-2.5 py-1 rounded border text-xs transition-colors
                ${seaOnly ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-sky-700 border-sky-300 hover:border-sky-600'}`}
            >
              🌊 Вид на море
            </button>
          )}
        </div>

        <div className="text-sm text-imperial-navy mb-3">
          Свободно{meta.single ? '' : ` в ${meta.blockWord.toLowerCase()}е ${activeBlock}`}: <b>{freeCount(inBlock)}</b>
          <span className="text-gray-500"> из {inBlock.length}</span>
          <span className="text-gray-500 hidden sm:inline"> · нажмите на свободную квартиру, чтобы сделать КП</span>
        </div>

        {/* Floor plan of the picked floor */}
        {plan && shownFloor !== null && (
          <div className="bg-white rounded-lg border border-imperial-greige p-2 sm:p-3 mb-3">
            <div className="flex items-baseline justify-between mb-2">
              <div className="text-sm font-semibold text-imperial-navy">План {shownFloor} этажа{meta.single ? '' : ` · ${meta.blockWord.toLowerCase()} ${activeBlock}`}</div>
              <div className="text-[11px] text-gray-500">нажмите на этаж в шахматке, чтобы сменить</div>
            </div>
            {plans.length > 1 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {plans.map(pl => {
                  const range = planFloors.filter(f => pl.floorList ? pl.floorList.includes(f) : pl.floors && f >= pl.floors[0] && f <= pl.floors[1])
                  const active = pl === plan
                  return (
                    <button
                      key={pl.image}
                      onClick={() => setPlanFloor(range.find(f => inBlock.some(a => a.floor === f && a.status === 'free')) ?? range[0] ?? null)}
                      className={`px-2.5 py-1 rounded-full border text-xs font-semibold transition-colors
                        ${active ? 'bg-imperial-navy border-imperial-navy text-white' : 'bg-white border-imperial-greige text-imperial-navy hover:border-imperial-bronze'}`}
                    >
                      {pl.floorLabel}
                    </button>
                  )
                })}
              </div>
            )}
            {(() => {
              const sides = plan.sides[activeBlock!]
              const sideCls = (s: { sea?: boolean }) => `text-[10px] sm:text-xs font-semibold tracking-wide ${s.sea ? 'text-sky-700' : 'text-gray-500'}`
              const onFloor = inBlock.filter(a => a.floor === shownFloor)
              // Dense plans (25 apartments a floor) get smaller badges so the drawing stays readable
              const compact = plan.perFloor > 10
              return (
                <div className={`grid grid-cols-[18px_1fr_18px] sm:grid-cols-[22px_1fr_22px] grid-rows-[auto_1fr_auto] gap-1 items-center w-full mx-auto sm:max-w-[860px]`}>
                  <div />
                  <div className={`text-center ${sideCls(sides.top)}`}>{sides.top.label && (sides.top.sea ? '🌊 ' : '↑ ')}{sides.top.label}</div>
                  <div />
                  <div className={`[writing-mode:vertical-rl] rotate-180 text-center ${sideCls(sides.left)}`}>{sides.left.sea ? '🌊 ' : ''}{sides.left.label}</div>
                  {/* One frame for every project's plan: same width, backing, padding and corners */}
                  <div className="w-full rounded-lg sm:rounded-xl bg-[#FAF8F6] border border-imperial-greige p-1.5 sm:p-3">
                  <div className="relative w-full" style={{ aspectRatio: String(plan.aspect) }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={plan.image} alt={`План этажа, ${meta.blockWord.toLowerCase()} ${activeBlock}`} className="absolute inset-0 w-full h-full object-contain rounded-md" />
                    {onFloor.map(a => {
                      const p = planPosition(plan, a.apt, a.pos)
                      if (!p) return null
                      const clickable = a.status === 'free' || a.status === 'reserved'
                      const onSale = clickable
                      const dim = a.status === 'free' && !sizeTest(a.area, a)
                      if (compact && !onSale && plan.soldOverlay === false) return null
                      if (compact && !onSale) {
                        // Dense plan: the drawing already carries the number and area — sold ones are just greyed out
                        return (
                          <div
                            key={a.apt}
                            title={`Кв. ${a.apt} · продана`}
                            style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w ?? plan.badge.w}%`, height: `${plan.badge.h}%` }}
                            className="absolute -translate-x-1/2 -translate-y-1/2 rounded bg-gray-500/45"
                          />
                        )
                      }
                      return (
                        <button
                          key={a.apt}
                          disabled={!clickable}
                          {...aptHandlers(a)}
                          title={touch || findAptPlan(project, a) ? undefined : `Кв. ${a.apt} · ${fmtArea(a.area)} м² · окна: ${viewText(a)}`}
                          style={compact
                            ? { left: `${onSale && p.cx !== undefined ? p.cx : p.x}%`, top: `${onSale && p.cy !== undefined ? p.cy : p.y}%` }
                            : { left: `${p.x}%`, top: `${p.y}%`, width: `${p.w ?? plan.badge.w}%`, height: `${plan.badge.h}%` }}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center rounded sm:rounded-md border sm:border-2 leading-tight text-center shadow-md px-0.5
                            ${compact ? 'px-1 py-0.5 sm:px-1.5 z-10' : 'min-w-[29px] min-h-[23px] sm:min-w-[44px] sm:min-h-[30px]'}
                            ${PLAN_STATUS_STYLE[a.status]} ${dim ? 'opacity-40' : ''}`}
                        >
                          <div className={`${compact ? 'text-[7px] sm:text-[9px]' : 'text-[9px] sm:text-[10px]'} font-bold whitespace-nowrap leading-none sm:leading-tight`}>
                            <span className="hidden sm:inline">{showSea(a) ? '🌊' : ''}№</span>{a.apt}
                          </div>
                          {(!compact || onSale) && (
                            <div className={`${compact ? 'text-[6px] sm:text-[7.5px]' : 'text-[7.5px] sm:text-[9px]'} leading-none sm:leading-tight whitespace-nowrap mt-px`}>
                              {fmtArea(a.area)}<span className="hidden sm:inline"> м²</span>
                            </div>
                          )}
                        </button>
                      )
                    })}
                  </div>
                  </div>
                  <div className={`[writing-mode:vertical-rl] text-center ${sideCls(sides.right)}`}>{sides.right.sea ? '🌊 ' : ''}{sides.right.label}</div>
                  <div />
                  <div className={`text-center ${sideCls(sides.bottom)}`}>{sides.bottom.label && '↓ '}{sides.bottom.label}</div>
                  <div />
                </div>
              )
            })()}
          </div>
        )}

        {/* Floors — 25 apartments a floor (AZUR Prime) get narrow cells so the whole floor fits without scrolling */}
        <div className="bg-white rounded-lg border border-imperial-greige p-2 sm:p-3 overflow-x-auto">
          <div className="min-w-max space-y-1">
            {floors.map(fl => {
              const apts = inBlock.filter(a => a.floor === fl)
                .sort((a, b) => (a.ord ?? aptNum(a.apt)) - (b.ord ?? aptNum(b.apt)))
              const cellW = !denseGrid ? 'w-[58px] sm:w-[68px] px-1' : perFloorMax > 16 ? 'w-[44px] sm:w-[34px] px-0.5' : 'w-[46px] sm:w-[54px] px-0.5'
              return (
                <div key={fl} className={`flex items-stretch ${denseGrid ? 'gap-0.5' : 'gap-1'}`}>
                  {plan ? (
                    <button
                      onClick={() => setPlanFloor(fl)}
                      title="Показать план этажа"
                      className={`w-10 shrink-0 text-[11px] flex items-center justify-end pr-1 rounded underline decoration-dotted
                        ${fl === shownFloor ? 'text-imperial-bronze font-bold' : 'text-gray-500 hover:text-imperial-navy'}`}
                    >
                      {fl} эт
                    </button>
                  ) : (
                    <div className="w-10 shrink-0 text-[11px] text-gray-500 flex items-center justify-end pr-1">{fl} эт</div>
                  )}
                  {apts.map((a, i) => {
                    if (a.hide) {
                      return <div key={`h-${fl}-${i}`} title="Не продаётся" className={`${cellW} shrink-0 rounded border border-gray-200 bg-gray-200`} />
                    }
                    const dim = a.status === 'free' && !sizeTest(a.area, a)
                    const clickable = a.status === 'free' || a.status === 'reserved'
                    const view = viewText(a)
                    return (
                      <button
                        key={a.apt + '-' + a.floor}
                        disabled={!clickable}
                        {...aptHandlers(a)}
                        title={clickable && findAptPlan(project, a) ? undefined : `Кв. ${a.apt} · ${fmtArea(a.area)} м² · ${fl} этаж${view ? ` · окна: ${view}` : ''}`}
                        className={`${cellW} shrink-0 rounded border py-1 text-left leading-tight transition-colors
                          ${STATUS_STYLE[a.status]} ${dim ? 'opacity-30' : ''}`}
                      >
                        {denseGrid ? (
                          <>
                            <div className={`${perFloorMax > 16 ? 'text-[9px]' : 'text-[10px]'} font-semibold text-center`}>{a.apt}</div>
                            <div className={`${perFloorMax > 16 ? 'text-[7.5px]' : 'text-[9px]'} text-center`}>{fmtArea(a.area)}</div>
                          </>
                        ) : (
                          <>
                            <div className="text-[11px] font-semibold">№{a.apt}{plan && showSea(a) ? ' 🌊' : ''}</div>
                            <div className="text-[10px]">{fmtArea(a.area)} м²</div>
                          </>
                        )}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-3 mt-3 text-xs text-gray-600">
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded border border-imperial-bronze bg-white" />Свободна</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded border border-amber-300 bg-amber-50" />Бронь</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-gray-100 border border-gray-200" />Продана</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-gray-200" />Не продаётся</span>
          {hasSea && <span className="flex items-center gap-1">🌊 Окна на море</span>}
        </div>
        {preview && (previewSrc || preview.a.status === 'reserved') && !preview.touch && (() => {
          // Hover card next to the cell: above it when there is room, else below
          const W = 300, H = 320, r = preview.rect
          const left = Math.min(Math.max(r.left + r.width / 2 - W / 2, 8), window.innerWidth - W - 8)
          const top = r.top - H - 8 > 8 ? r.top - H - 8 : Math.min(r.bottom + 8, window.innerHeight - H - 8)
          return (
            <div className="fixed z-50 pointer-events-none bg-white rounded-lg border border-imperial-greige shadow-xl p-2" style={{ left, top, width: W }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {previewSrc && <img src={previewSrc} alt={`Планировка кв. ${preview.a.apt}`} className="w-full h-[260px] object-contain" />}
              <div className="mt-1 text-xs text-imperial-navy font-semibold">Кв. {preview.a.apt} · {fmtArea(preview.a.area)} м² · {preview.a.floor} этаж</div>
              {preview.a.status === 'reserved' && <div className="mt-0.5 inline-block rounded bg-amber-100 text-amber-800 text-[11px] font-semibold px-1.5 py-0.5">Забронирована</div>}
              {viewText(preview.a) && <div className="text-[11px] text-gray-500">окна: {viewText(preview.a)}</div>}
            </div>
          )
        })()}
        {preview && (previewSrc || preview.a.status === 'reserved') && preview.touch && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30" onClick={() => setPreview(null)}>
            <div className="w-full max-w-sm m-3 bg-white rounded-xl shadow-2xl p-3" onClick={e => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm text-imperial-navy font-semibold">Кв. {preview.a.apt} · {fmtArea(preview.a.area)} м² · {preview.a.floor} этаж</div>
                  {preview.a.status === 'reserved' && <div className="mt-0.5 inline-block rounded bg-amber-100 text-amber-800 text-[11px] font-semibold px-1.5 py-0.5">Забронирована</div>}
                  {viewText(preview.a) && <div className="text-[11px] text-gray-500">окна: {viewText(preview.a)}</div>}
                </div>
                <button onClick={() => setPreview(null)} aria-label="Закрыть" className="text-gray-400 text-xl leading-none px-1">×</button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {previewSrc && <img src={previewSrc} alt={`Планировка кв. ${preview.a.apt}`} className="w-full h-[260px] object-contain my-2" />}
              <button
                onClick={() => { const a = preview.a; setPreview(null); onPick(project, a) }}
                className="w-full rounded-lg bg-imperial-navy text-white text-sm font-semibold py-2.5"
              >
                Сделать КП
              </button>
            </div>
          </div>
        )}

        <p className="text-[11px] text-gray-400 mt-2">
          Статус взят из шахматки в Битриксе на дату выше. Перед бронью уточните у отдела продаж.
        </p>
      </div>
    </div>
  )
}
