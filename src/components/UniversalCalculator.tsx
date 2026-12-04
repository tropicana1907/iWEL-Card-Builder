'use client'

import { useState, useEffect, useRef } from 'react'
import type { CalcVariant, CalcResult, ApartmentType, ProjectPreset, CalcMode } from '@/types'
import { parseArea, fmt, calcForward, calcReverse, suggestDownPayment, PRESET_PRICES } from '@/lib/calculator'
import { APARTMENT_TYPES } from '@/config/constants'
import { saveCalcVariants, loadCalcVariants } from '@/lib/storage'
import { useSharedConditions } from '@/lib/useSharedConditions'

const C = {
  navy: '#1B2D4F',
  bronze: '#B5924C',
  ivory: '#FAF8F3',
  beige: '#F0EBE3',
  greige: '#E5DDD4',
  green: '#22863a',
}

const PRICING_HINT: Record<string, string> = {
  imperial: 'Стандарт до 70 м²: рассрочка 110 · 100% 90 тыс ₽/м²\nСтандарт от 70 м²: рассрочка 105 · 100% 90 тыс ₽/м²\nСВО до 70 м²: рассрочка 105 · 100% 85 тыс ₽/м²\nСВО от 70 м²: рассрочка 95 · 100% 85 тыс ₽/м²\nТерраса: +5 000 ₽/м² к цене',
  towers: 'Блок 1–3 (до 16 эт), 44 м²: рассрочка 115 · 100% 110 тыс · 12 мес\nБлок 1–3 (до 16 эт), от 60 м²: рассрочка 115 · 100% 110 тыс · 24 мес\n16 этаж, 44 м²: рассрочка 110 · 100% 95 тыс · 12 мес\n16 этаж, 70 м²: рассрочка 110 · 100% 95 тыс · 24 мес\nБлок 5, от 86 м²: рассрочка 105 · 100% 95 тыс · 36 мес',
  'azur-prime': 'Рассрочка 180 тыс ₽/м² · 100% оплата 150 тыс ₽/м²\nПервый взнос 30% · Срок 24 мес\nСВО: рассрочка 175 · 100% 145 тыс ₽/м²',
  'azur-residence': 'Рассрочка 180 тыс ₽/м² · 100% оплата 150 тыс ₽/м²\nПервый взнос 30% · Срок 24 мес\nСВО: рассрочка 175 · 100% 145 тыс ₽/м²',
}

function makeVariant(id: string): CalcVariant {
  return {
    id,
    type: '2-комнатная',
    area: '',
    pricePerSqm: '',
    downPayment: '',
    months: '36',
    mode: 'forward',
    desiredMonthly: '',
    preset: 'none',
    hasTerrace: false,
    customMonthly: '',
    customMonths: '18',
    prepayAtMonth: '',
    prepayExtra: '',
  }
}

// Individual schedule: down payment, then `months` equal payments, then the rest at month months+1
function calcCustom(total: number, downPayment: number, monthly: number, months: number) {
  const remaining = Math.max(total - downPayment, 0)
  const paidMonthly = Math.min(monthly * months, remaining)
  const finalPayment = Math.max(remaining - monthly * months, 0)
  // If the monthly payments alone cover the debt, it closes before month N
  const closesAt = monthly > 0 && monthly * months >= remaining ? Math.ceil(remaining / monthly) : months + 1
  return { remaining, paidMonthly, finalPayment, closesAt }
}

const digits = (s: string) => s.replace(/\D/g, '')
const fmtDigits = (s: string) => (digits(s) ? Number(digits(s)).toLocaleString('ru-RU') : '')


function applyPreset(v: CalcVariant, preset: ProjectPreset, shared = false): CalcVariant {
  const p = PRESET_PRICES[preset]
  const area = parseArea(v.area)
  const suggestedDp = area > 0 ? suggestDownPayment(area) : 1_000_000
  return {
    ...v,
    preset,
    pricePerSqm: preset === 'none' || shared ? '' : String(p.pricePerSqm),
    months: String(p.maxMonths),
    downPayment: preset !== 'none' ? String(suggestedDp) : v.downPayment,
  }
}

function VariantCard({
  variant,
  index,
  canRemove,
  onChange,
  onRemove,
  onCreateOffer,
}: {
  variant: CalcVariant
  index: number
  canRemove: boolean
  onChange: (v: CalcVariant) => void
  onRemove: () => void
  onCreateOffer: (v: CalcVariant, r: CalcResult) => void
}) {
  const installmentConditions = useSharedConditions(variant.preset, 'installment')
  const lastConditionsRevision = useRef<number | null>(null)
  useEffect(() => {
    const revision = installmentConditions.revision
    if (revision === null) return
    if (lastConditionsRevision.current !== null && lastConditionsRevision.current !== revision) onChange({ ...variant, pricePerSqm: '' })
    lastConditionsRevision.current = revision
  }, [installmentConditions.revision, onChange, variant])
  const area = parseArea(variant.area)
  const pricePerSqm = parseFloat(variant.pricePerSqm) || 0
  const downPayment = parseFloat(variant.downPayment) || 0
  const months = parseInt(variant.months, 10) || 36
  const desiredMonthly = parseFloat(variant.desiredMonthly) || 0
  const isStudio = variant.type === 'Студия'
  // Imperial terrace surcharge: +5 000 ₽/m²
  const terraceSurcharge = variant.preset === 'imperial' && variant.hasTerrace ? 5_000 : 0
  const effectivePpm = pricePerSqm + terraceSurcharge

  const isCustom = variant.mode === 'custom'
  const isPrepay = variant.mode === 'prepay'
  const result = area > 0 && pricePerSqm > 0
    ? variant.mode === 'reverse'
      ? calcReverse(area, effectivePpm, desiredMonthly, months)
      : calcForward(area, effectivePpm, downPayment, months)
    : null

  const customMonthly = parseFloat(digits(variant.customMonthly)) || 0
  const customMonths = parseInt(variant.customMonths, 10) || 0
  const custom = isCustom && result && customMonthly > 0 && customMonths > 0
    ? calcCustom(result.totalPrice, downPayment, customMonthly, customMonths)
    : null

  // Prepay mode: recalculate monthly after mid-term lump sum
  const prepayAtMonth = parseInt(variant.prepayAtMonth, 10) || 0
  const prepayExtra = parseFloat(digits(variant.prepayExtra)) || 0
  const prepayCalc = (() => {
    if (!isPrepay || !result || prepayAtMonth <= 0 || prepayAtMonth >= months || prepayExtra <= 0) return null
    const remaining = result.remainingBalance // totalPrice - downPayment
    const monthlyOrig = remaining / months
    const balanceAtN = remaining - prepayAtMonth * monthlyOrig
    if (prepayExtra >= balanceAtN) return { fullyPaid: true, change: 0, newMonthly: 0, saving: 0, monthlyOrig, balanceAtN }
    const balanceAfterExtra = balanceAtN - prepayExtra
    const remainingMonths = months - prepayAtMonth
    const newMonthly = balanceAfterExtra / remainingMonths
    const saving = monthlyOrig - newMonthly
    return { fullyPaid: false, newMonthly, saving, monthlyOrig, balanceAtN, balanceAfterExtra, remainingMonths }
  })()
  const [copied, setCopied] = useState(false)

  const copySummary = async () => {
    if (!result || !custom) return
    const r = (n: number) => fmt(Math.round(n))
    const pct = (n: number) => `${((n / result.totalPrice) * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`
    const proj = variant.preset !== 'none' ? PRESET_PRICES[variant.preset].label : ''
    const lines = [
      `Индивидуальный график рассрочки${proj ? ` — ${proj}` : ''}`,
      `${variant.type}, ${area.toLocaleString('ru-RU')} м² × ${effectivePpm.toLocaleString('ru-RU')} ₽/м² = ${r(result.totalPrice)}`,
      '',
      `• Взнос при сделке: ${r(downPayment)} (${pct(downPayment)})`,
      custom.finalPayment > 0
        ? `• Месяцы 1–${customMonths}: по ${r(customMonthly)} — всего ${r(custom.paidMonthly)}`
        : `• Месяцы 1–${custom.closesAt}: по ${r(customMonthly)} — квартира закрывается без итогового платежа`,
      ...(custom.finalPayment > 0 ? [`• Месяц ${customMonths + 1}: итоговый платёж ${r(custom.finalPayment)} (${pct(custom.finalPayment)})`] : []),
      '',
      `Полная оплата: на ${custom.closesAt}-м месяце`,
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {}
  }

  const set = (fields: Partial<CalcVariant>) => onChange({ ...variant, ...fields })

  const inputStyle: React.CSSProperties = {
    width: '100%',
    border: `1.5px solid ${C.greige}`,
    borderRadius: '6px',
    padding: '8px 10px',
    fontSize: '14px',
    color: C.navy,
    outline: 'none',
    backgroundColor: 'white',
    boxSizing: 'border-box',
  }

  const labelStyle: React.CSSProperties = {
    fontSize: '11px',
    fontWeight: '700',
    color: C.navy,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    marginBottom: '4px',
    display: 'block',
  }

  return (
    <div style={{
      backgroundColor: 'white',
      borderRadius: '12px',
      border: `1.5px solid ${C.greige}`,
      padding: '20px',
      width: 'min(340px, calc(100vw - 28px))',
      boxSizing: 'border-box',
      flexShrink: 0,
      boxShadow: '0 2px 12px rgba(27,45,79,0.07)',
      display: 'flex',
      flexDirection: 'column',
      gap: '14px',
    }}>
      {/* Card header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ fontSize: '13px', fontWeight: '700', color: C.navy, letterSpacing: '0.06em' }}>
          ВАРИАНТ {index + 1}
        </div>
        {canRemove && (
          <button onClick={onRemove} style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'rgba(27,45,79,0.35)', fontSize: '18px', lineHeight: 1, padding: '0 4px',
          }}>×</button>
        )}
      </div>

      {/* Preset selector */}
      <div>
        <span style={labelStyle}>Проект</span>
        <div style={{ display: 'flex', gap: '6px' }}>
          {(['imperial', 'towers', 'azur-prime', 'azur-residence'] as ProjectPreset[]).map(p => (
            <button
              key={p}
              onClick={() => onChange(applyPreset(variant, p, installmentConditions.configured))}
              style={{
                flex: 1, padding: '7px 4px', borderRadius: '6px',
                border: `1.5px solid ${variant.preset === p ? C.bronze : C.greige}`,
                backgroundColor: variant.preset === p ? C.bronze : 'transparent',
                color: variant.preset === p ? 'white' : C.navy,
                fontSize: '11px', fontWeight: '600', cursor: 'pointer', letterSpacing: '0.03em',
              }}
            >
              {PRESET_PRICES[p].label}
            </button>
          ))}
        </div>
        {/* Inline pricing hint for selected project */}
        {variant.preset !== 'none' && !installmentConditions.configured && PRICING_HINT[variant.preset] && (
          <div style={{
            marginTop: '7px',
            padding: '7px 10px',
            background: '#F0EBE3',
            borderRadius: '6px',
            fontSize: '11px',
            color: '#6B7A91',
            lineHeight: '1.55',
            letterSpacing: '0.01em',
            whiteSpace: 'pre-line',
          }}>
            {PRICING_HINT[variant.preset]}
          </div>
        )}

        {variant.preset !== 'none' && installmentConditions.configured && <div style={{ marginTop: 8 }}>
          {installmentConditions.loading && <p>Загружаем условия…</p>}
          {installmentConditions.error && <p role="alert">Не удалось загрузить актуальные условия. Проверьте цену перед расчётом.</p>}
          {!installmentConditions.loading && !installmentConditions.error && <select aria-label="Условие продаж" value="" onChange={event => {
            const rate = installmentConditions.rates[Number(event.target.value)]
            if (rate) onChange({ ...variant, pricePerSqm: String(rate.price), months: rate.months ? String(rate.months) : variant.months })
          }} style={{ maxWidth: '100%', padding: 8 }}>
            <option value="" disabled>Выберите условие для квартиры</option>
            {installmentConditions.rates.map((rate, index) => <option key={index} value={index}>{rate.label}</option>)}
          </select>}
          <p>Выберите условие с учётом блока, площади и категории покупателя.</p>
        </div>}

        {/* Terrace toggle — Imperial only */}
        {variant.preset === 'imperial' && (
          <button
            onClick={() => set({ hasTerrace: !variant.hasTerrace })}
            style={{
              marginTop: '7px',
              width: '100%',
              padding: '7px 10px',
              borderRadius: '6px',
              border: `1.5px solid ${variant.hasTerrace ? C.bronze : C.greige}`,
              backgroundColor: variant.hasTerrace ? C.bronze : 'transparent',
              color: variant.hasTerrace ? 'white' : C.navy,
              fontSize: '11px',
              fontWeight: '600',
              cursor: 'pointer',
              textAlign: 'left',
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
            }}
          >
            <span style={{
              width: '14px', height: '14px', borderRadius: '3px', flexShrink: 0,
              border: `2px solid ${variant.hasTerrace ? 'rgba(255,255,255,0.8)' : C.greige}`,
              backgroundColor: variant.hasTerrace ? 'white' : 'transparent',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {variant.hasTerrace && <span style={{ color: C.bronze, fontSize: '10px', fontWeight: '900', lineHeight: 1 }}>✓</span>}
            </span>
            Терраса (+5 000 ₽/м²)
          </button>
        )}
      </div>

      {/* Тип квартиры */}
      <div>
        <span style={labelStyle}>Тип квартиры</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
          {APARTMENT_TYPES.map(t => (
            <button
              key={t}
              onClick={() => set({ type: t as ApartmentType, ...(installmentConditions.configured && variant.type !== t ? { pricePerSqm: '' } : {}) })}
              style={{
                padding: '5px 8px', borderRadius: '5px',
                border: `1.5px solid ${variant.type === t ? C.navy : C.greige}`,
                backgroundColor: variant.type === t ? C.navy : 'transparent',
                color: variant.type === t ? 'white' : C.navy,
                fontSize: '11px', fontWeight: '600', cursor: 'pointer',
              }}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Area + Price/m² */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <div>
          <span style={labelStyle}>Площадь, м²</span>
          <input
            style={inputStyle}
            type="text"
            value={variant.area}
            onChange={e => {
              const newArea = parseArea(e.target.value)
              const newDp = suggestDownPayment(newArea)
              set({
                area: e.target.value,
                ...(installmentConditions.configured ? { pricePerSqm: '' } : {}),
                downPayment: variant.downPayment || String(newDp),
              })
            }}
            placeholder="82.88"
          />
        </div>
        <div>
          <span style={labelStyle}>Цена ₽/м²</span>
          <input
            style={inputStyle}
            type="text"
            inputMode="numeric"
            value={fmtDigits(variant.pricePerSqm)}
            onChange={e => set({ pricePerSqm: digits(e.target.value) })}
            placeholder="115 000"
          />
        </div>
      </div>

      {/* Mode toggle */}
      {!isStudio && (
        <div>
          <span style={labelStyle}>Режим расчёта</span>
          <div style={{ display: 'flex', gap: '0', borderRadius: '6px', overflow: 'hidden', border: `1.5px solid ${C.greige}` }}>
            {([
              { value: 'forward', label: '→ Платёж/мес' },
              { value: 'reverse', label: '← Нужный взнос' },
              { value: 'custom', label: '◆ Индивид.' },
              { value: 'prepay', label: '↺ Пересчёт' },
            ] as { value: CalcMode; label: string }[]).map(({ value, label }) => (
              <button
                key={value}
                onClick={() => set({ mode: value })}
                style={{
                  flex: 1, padding: '8px 4px',
                  backgroundColor: variant.mode === value ? C.navy : 'transparent',
                  color: variant.mode === value ? 'white' : C.navy,
                  border: 'none', fontSize: '11px', fontWeight: '600', cursor: 'pointer',
                  letterSpacing: '0.02em',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* DP + Months (forward mode) or Desired monthly (reverse mode) */}
      {!isStudio && isCustom && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div style={{ gridColumn: '1 / -1' }}>
            <span style={labelStyle}>Взнос, ₽</span>
            <input
              style={inputStyle}
              type="text"
              inputMode="numeric"
              value={fmtDigits(variant.downPayment)}
              onChange={e => set({ downPayment: digits(e.target.value) })}
              placeholder="1 500 000"
            />
          </div>
          <div>
            <span style={labelStyle}>Платёж/мес, ₽</span>
            <input
              style={inputStyle}
              type="text"
              inputMode="numeric"
              value={fmtDigits(variant.customMonthly)}
              onChange={e => set({ customMonthly: digits(e.target.value) })}
              placeholder="60 000"
            />
          </div>
          <div>
            <span style={labelStyle}>Сколько месяцев</span>
            <input
              style={inputStyle}
              type="text"
              inputMode="numeric"
              value={variant.customMonths}
              onChange={e => set({ customMonths: digits(e.target.value).slice(0, 3) })}
              placeholder="18"
            />
          </div>
        </div>
      )}

      {/* Prepay mode inputs */}
      {!isStudio && isPrepay && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div>
            <span style={labelStyle}>Взнос, ₽</span>
            <input
              style={inputStyle}
              type="text"
              inputMode="numeric"
              value={fmtDigits(variant.downPayment)}
              onChange={e => set({ downPayment: digits(e.target.value) })}
              placeholder="1 500 000"
            />
          </div>
          <div>
            <span style={labelStyle}>Срок, мес</span>
            <input
              style={inputStyle}
              type="number"
              value={variant.months}
              min="1" max="240"
              onChange={e => set({ months: e.target.value })}
              placeholder="24"
            />
          </div>
          <div>
            <span style={labelStyle}>Через сколько мес.</span>
            <input
              style={inputStyle}
              type="number"
              value={variant.prepayAtMonth}
              min="1"
              onChange={e => set({ prepayAtMonth: e.target.value })}
              placeholder="6"
            />
          </div>
          <div>
            <span style={labelStyle}>Доп. платёж, ₽</span>
            <input
              style={inputStyle}
              type="text"
              inputMode="numeric"
              value={fmtDigits(variant.prepayExtra)}
              onChange={e => set({ prepayExtra: digits(e.target.value) })}
              placeholder="500 000"
            />
          </div>
        </div>
      )}

      {!isStudio && !isCustom && !isPrepay && (
        variant.mode === 'forward' ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <span style={labelStyle}>Взнос, ₽</span>
              <input
                style={inputStyle}
                type="text"
                inputMode="numeric"
                value={fmtDigits(variant.downPayment)}
                onChange={e => set({ downPayment: digits(e.target.value) })}
                placeholder="1 000 000"
              />
            </div>
            <div>
              <span style={labelStyle}>Срок, мес</span>
              <input
                style={inputStyle}
                type="number"
                value={variant.months}
                min="1"
                max="240"
                onChange={e => set({ months: e.target.value })}
                placeholder="36"
              />
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <span style={labelStyle}>Платёж/мес, ₽</span>
              <input
                style={inputStyle}
                type="text"
                inputMode="numeric"
                value={fmtDigits(variant.desiredMonthly)}
                onChange={e => set({ desiredMonthly: digits(e.target.value) })}
                placeholder="150 000"
              />
            </div>
            <div>
              <span style={labelStyle}>Срок, мес</span>
              <input
                style={inputStyle}
                type="number"
                value={variant.months}
                min="1"
                max="240"
                onChange={e => set({ months: e.target.value })}
                placeholder="36"
              />
            </div>
          </div>
        )
      )}

      {/* Results */}
      {result && (
        <div style={{
          backgroundColor: '#F4F1EB',
          borderRadius: '8px',
          padding: '14px',
          border: `1px solid ${C.greige}`,
        }}>
          <div style={{ fontSize: '11px', fontWeight: '700', color: C.navy, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '10px' }}>
            Результат
          </div>
          {terraceSurcharge > 0 && (
            <div style={{ fontSize: '11px', color: C.bronze, fontWeight: '600', marginBottom: '8px', padding: '5px 8px', background: '#FDF6EC', borderRadius: '5px', border: `1px solid ${C.bronze}40` }}>
              {pricePerSqm.toLocaleString('ru-RU')} + {terraceSurcharge.toLocaleString('ru-RU')} (терраса) = {effectivePpm.toLocaleString('ru-RU')} ₽/м²
            </div>
          )}
          <ResultRow label="Полная стоимость" value={fmt(result.totalPrice)} bold />
          {!isStudio && !isPrepay && (
            <ResultRow label="Рекомендованный ПВ (30%)" value={fmt(Math.round(result.totalPrice * 0.3))} highlight />
          )}
          {!isStudio && isCustom && !custom && (
            <div style={{ fontSize: '12px', color: 'rgba(27,45,79,0.6)', marginTop: '4px' }}>
              Укажите платёж в месяц и сколько месяцев — появится график
            </div>
          )}
          {!isStudio && isCustom && custom && (
            <>
              <ResultRow label={`Взнос (${Math.round((downPayment / result.totalPrice) * 100)}%)`} value={fmt(downPayment)} />
              <div style={{ margin: '10px 0 8px', borderTop: `1px solid ${C.greige}` }} />
              <div style={{ fontSize: '11px', fontWeight: '700', color: C.navy, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '8px' }}>
                График
              </div>
              <ScheduleRow label="При сделке" value={fmt(downPayment)} total={fmt(downPayment)} />
              {custom.finalPayment > 0 ? (
                <>
                  <ScheduleRow label={`Мес. 1–${customMonths} × ${fmt(customMonthly)}`} value={fmt(custom.paidMonthly)} total={fmt(downPayment + custom.paidMonthly)} />
                  <ScheduleRow label={`Мес. ${customMonths + 1} — итоговый`} value={fmt(custom.finalPayment)} total={fmt(result.totalPrice)} accent />
                </>
              ) : (
                <ScheduleRow label={`Мес. 1–${custom.closesAt} × ${fmt(customMonthly)}`} value={fmt(custom.remaining)} total={fmt(result.totalPrice)} accent />
              )}
              <div style={{ margin: '10px 0 8px', borderTop: `1px solid ${C.greige}` }} />
              <ResultRow label="Полная оплата" value={`на ${custom.closesAt}-м мес.`} highlight />
              <button
                onClick={copySummary}
                style={{
                  width: '100%', marginTop: '8px', padding: '9px',
                  backgroundColor: copied ? '#22863a' : 'white', color: copied ? 'white' : C.navy,
                  border: `1.5px solid ${copied ? '#22863a' : C.navy}`, borderRadius: '8px',
                  fontSize: '11px', fontWeight: '700', cursor: 'pointer', letterSpacing: '0.06em', textTransform: 'uppercase',
                }}
              >
                {copied ? 'Скопировано ✓' : 'Скопировать для согласования'}
              </button>
            </>
          )}
          {!isStudio && isPrepay && (
            <>
              <ResultRow label="Исходный платёж/мес" value={prepayCalc ? fmt(Math.round(prepayCalc.monthlyOrig)) : '—'} />
              {!prepayCalc && (
                <div style={{ fontSize: '12px', color: 'rgba(27,45,79,0.5)', marginTop: '4px' }}>
                  Укажите взнос, срок, через сколько месяцев и сумму доп. платежа
                </div>
              )}
              {prepayCalc && prepayCalc.fullyPaid && (
                <div style={{ fontSize: '13px', fontWeight: '700', color: '#2E7D32', marginTop: '6px' }}>
                  Рассрочка полностью закрыта ✓
                </div>
              )}
              {prepayCalc && !prepayCalc.fullyPaid && (
                <>
                  <div style={{ margin: '8px 0', borderTop: `1px solid ${C.greige}` }} />
                  <ResultRow label={`Остаток на ${prepayAtMonth}-й мес.`} value={fmt(Math.round(prepayCalc.balanceAtN))} />
                  <ResultRow label="После доп. платежа" value={fmt(Math.round(prepayCalc.balanceAfterExtra!))} />
                  <ResultRow label="Осталось месяцев" value={`${prepayCalc.remainingMonths}`} />
                  <div style={{ margin: '8px 0', borderTop: `1px solid ${C.greige}` }} />
                  <ResultRow label="Новый платёж/мес" value={fmt(Math.round(prepayCalc.newMonthly))} highlight />
                  {prepayCalc.saving > 0 && (
                    <ResultRow label="Снижение платежа" value={`−${fmt(Math.round(prepayCalc.saving))}/мес`} />
                  )}
                </>
              )}
            </>
          )}
          {!isStudio && !isCustom && !isPrepay && (
            <>
              {variant.mode === 'forward' ? (
                <>
                  <ResultRow label="Остаток" value={fmt(result.remainingBalance)} />
                  <ResultRow label="Платёж/мес" value={fmt(result.monthlyPayment)} highlight />
                </>
              ) : (
                <>
                  <ResultRow label="Нужный взнос" value={fmt(result.requiredDownPayment)} highlight />
                  <ResultRow label="Остаток по рассрочке" value={fmt(result.remainingBalance)} />
                </>
              )}
            </>
          )}
        </div>
      )}

      {result && !isCustom && !isPrepay && (
        <button
          onClick={() => result && onCreateOffer(variant, result)}
          style={{
            width: '100%', padding: '12px',
            backgroundColor: C.bronze, color: 'white',
            border: 'none', borderRadius: '8px',
            fontSize: '12px', fontWeight: '700', cursor: 'pointer',
            letterSpacing: '0.08em', textTransform: 'uppercase',
          }}
        >
          Создать КП →
        </button>
      )}
    </div>
  )
}

function ScheduleRow({ label, value, total, accent }: { label: string; value: string; total: string; accent?: boolean }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '2px 8px', marginBottom: '7px' }}>
      <span style={{ fontSize: '12px', color: C.navy, fontWeight: accent ? 700 : 500 }}>{label}</span>
      <span style={{ fontSize: accent ? '15px' : '13px', fontWeight: 700, color: accent ? C.bronze : C.navy, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{value}</span>
      <span style={{ fontSize: '10px', color: 'rgba(27,45,79,0.45)', gridColumn: '1 / -1', textAlign: 'right' }}>оплачено всего: {total}</span>
    </div>
  )
}

function ResultRow({ label, value, bold, highlight }: { label: string; value: string; bold?: boolean; highlight?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
      <span style={{ fontSize: '12px', color: 'rgba(27,45,79,0.65)' }}>{label}</span>
      <span style={{
        fontSize: highlight ? '16px' : bold ? '14px' : '13px',
        fontWeight: highlight || bold ? '700' : '500',
        color: highlight ? C.bronze : C.navy,
        fontVariantNumeric: 'tabular-nums',
      }}>{value}</span>
    </div>
  )
}

interface Props {
  onCreateOffer: (variant: CalcVariant, result: CalcResult) => void
}

let nextId = 2

export default function UniversalCalculator({ onCreateOffer }: Props) {
  // Restore the previous calculation — the component unmounts on every tab switch
  const [variants, setVariants] = useState<CalcVariant[]>(() => {
    const saved = typeof window !== 'undefined' ? loadCalcVariants() : null
    if (!saved) return [makeVariant('1')]
    nextId = Math.max(nextId, ...saved.map(v => Number(v.id) + 1).filter(n => Number.isFinite(n)))
    return saved.map(v => {
      const x = { ...makeVariant(v.id), ...v }
      const sharedPricingEnabled = Boolean(process.env.NEXT_PUBLIC_IWEL_DATA_URL && process.env.NEXT_PUBLIC_IWEL_PUBLIC_KEY)
      return { ...x, pricePerSqm: sharedPricingEnabled ? '' : digits(x.pricePerSqm), downPayment: digits(x.downPayment), desiredMonthly: digits(x.desiredMonthly) }
    })
  })

  useEffect(() => {
    saveCalcVariants(variants)
  }, [variants])

  const addVariant = () => {
    setVariants(prev => [...prev, makeVariant(String(nextId++))])
  }

  const updateVariant = (id: string, v: CalcVariant) => {
    setVariants(prev => prev.map(x => x.id === id ? v : x))
  }

  const removeVariant = (id: string) => {
    setVariants(prev => prev.filter(x => x.id !== id))
  }

  return (
    <div style={{
      minHeight: '100%',
      backgroundColor: '#F0EBE3',
      display: 'flex',
      flexDirection: 'column',
    }}>
      {/* Variants area — scrolls on mobile, horizontal on desktop */}
      <div style={{
        flex: 1,
        overflowX: 'auto',
        padding: 'clamp(14px, 4vw, 32px)',
        paddingBottom: 'max(clamp(14px, 4vw, 32px), env(safe-area-inset-bottom, 14px))',
        display: 'flex',
        gap: '20px',
        alignItems: 'flex-start',
      }}>
        {variants.map((v, i) => (
          <VariantCard
            key={v.id}
            variant={v}
            index={i}
            canRemove={variants.length > 1}
            onChange={updated => updateVariant(v.id, updated)}
            onRemove={() => removeVariant(v.id)}
            onCreateOffer={onCreateOffer}
          />
        ))}

        {/* Add variant button */}
        <button
          onClick={addVariant}
          style={{
            width: '100px',
            minHeight: '200px',
            flexShrink: 0,
            border: `2px dashed ${C.greige}`,
            borderRadius: '12px',
            backgroundColor: 'transparent',
            color: C.bronze,
            fontSize: '28px',
            cursor: 'pointer',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            alignSelf: 'stretch',
          }}
        >
          <span style={{ fontSize: '32px', lineHeight: 1 }}>+</span>
          <span style={{ fontSize: '10px', fontWeight: '700', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
            Вариант
          </span>
        </button>
      </div>
    </div>
  )
}
