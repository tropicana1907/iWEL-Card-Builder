'use client'
import { useEffect, useState } from 'react'

type Row = { divider?: string; label: string; sub?: string; isSvo?: boolean; installment: string; full: string; term: string }
type Section = { title: string; tag?: string; rows: Row[] }
type Project = { project: string; sections: Section[] }
export type Rate = { label: string; price: number; months: number | null }
const projectNames: Record<string, string> = { imperial: 'ИМПЕРИАЛ', towers: 'TOWERS', 'azur-prime': 'AZUR PRIME', 'azur-residence': 'AZUR RESIDENCE' }
export function useSharedConditions(project: string, mode: 'full' | 'installment') {
  const configured = Boolean(process.env.NEXT_PUBLIC_IWEL_DATA_URL && process.env.NEXT_PUBLIC_IWEL_PUBLIC_KEY)
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState<number | null>(null)
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_IWEL_DATA_URL, key = process.env.NEXT_PUBLIC_IWEL_PUBLIC_KEY
    if (!url || !key) return
    const controller = new AbortController()
    let sequence = 0
    const refresh = () => {
      const current = ++sequence
      fetch(`${url.replace(/\/$/, '')}/rest/v1/iwel_live_feed?document_key=eq.conditions&select=payload,revision`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: controller.signal })
        .then(async r => { if (!r.ok) throw Error('unavailable'); const data = await r.json(); const p = data?.[0]?.payload?.projects; if (!Array.isArray(p)) throw Error('invalid'); if (current !== sequence) return; setProjects(p); setRevision(data[0].revision); setError(false) })
        .catch(e => { if (e.name !== 'AbortError' && current === sequence) {setProjects(null); setError(true)} })
    }
    const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(onVisible, 30_000)
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  const match = projects?.find(p => p.project.toUpperCase() === projectNames[project])
  const rates: Rate[] = []
  for (const section of match?.sections || []) {
    let divider = ''
    for (const row of section.rows) {
      if (row.divider) { divider = row.divider; continue }
      const price = Number(String(row[mode]).replace(/[^\d]/g, ''))
      const months = Number.parseInt(row.term, 10)
      if (price > 0) rates.push({ label: [section.title, divider, row.label, row.sub, section.tag, mode === 'full' ? '100% оплата' : row.term, `${price.toLocaleString('ru-RU')} ₽/м²`].filter(Boolean).join(' · '), price, months: Number.isFinite(months) && months > 0 ? months : null })
    }
  }
  return { configured, loading: configured && !projects && !error, error, revision, rates, sections: match?.sections || [] }
}
