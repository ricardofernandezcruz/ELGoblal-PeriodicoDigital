'use client'

import { useEffect, useMemo, useState } from 'react'
import { getAnalytics, type Analytics } from '@/app/redaccion/stats-actions'
import { LineChart } from '@/components/eg/line-chart'
import { cn } from '@/lib/utils'
import { num } from '../data'
import { useAdmin } from '../store'
import { B, Card, cp, Empty, h3, hint, I, inp, lab, pageTitle, QL, sub } from '../ui'
import { Kpi } from './dashboard'

/* Analítica por fechas y secciones (hora de Santo Domingo). */

const TZ = 'America/Santo_Domingo'
const DAY = 864e5
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date())
const shift = (iso: string, days: number) => new Date(+new Date(iso + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10)
const short = (iso: string) => {
  const [, m, d] = iso.split('-').map(Number)
  return `${d}/${m}`
}
const long = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('es-DO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

type Preset = 'today' | '7' | '30' | '90' | 'month' | 'year' | 'custom'
const PRESETS: [Preset, string][] = [
  ['today', 'Hoy'],
  ['7', '7 días'],
  ['30', '30 días'],
  ['90', '90 días'],
  ['month', 'Este mes'],
  ['year', 'Este año'],
  ['custom', 'Fechas…'],
]

function rangeOf(p: Preset): [string, string] {
  const t = today()
  if (p === 'today') return [t, t]
  if (p === 'month') return [t.slice(0, 8) + '01', t]
  if (p === 'year') return [t.slice(0, 5) + '01-01', t]
  return [shift(t, -(Number(p) - 1)), t]
}

function Delta({ now, before }: { now: number; before: number }) {
  if (!before) return null
  const pct = Math.round(((now - before) / before) * 100)
  return (
    <span className={cn('font-semibold', pct >= 0 ? 'text-eg-ok' : 'text-eg-accent')}>
      {pct >= 0 ? '+' : ''}
      {pct} % vs. periodo anterior
    </span>
  )
}

function Bars({ rows, total }: { rows: { name: string; reads: number; published: number }[]; total: number }) {
  return (
    <div className="mt-3 grid gap-3">
      {rows.map((r) => (
        <div key={r.name}>
          <div className="flex justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate">{r.name}</span>
            <span className="tabular-nums">
              <b>{num(r.reads)}</b> <span className="text-eg-muted">lect. · {r.published} {r.published === 1 ? 'nota' : 'notas'}</span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded bg-eg-soft">
            <i className="block h-full bg-eg-accent" style={{ width: (total ? (r.reads / total) * 100 : 0) + '%' }} />
          </div>
        </div>
      ))}
    </div>
  )
}

function csv(data: Analytics, label: string) {
  const q = (v: string | number | null) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const lines = [
    [`El Global · Analítica · ${label}`],
    [],
    ['Día', 'Lecturas', 'Notas publicadas'],
    ...data.days.map((d) => [d.day, d.reads, d.published]),
    [],
    ['Nota', 'Sección', 'Firma', 'Lecturas en el periodo'],
    ...data.top.map((t) => [t.title, t.sec, t.au, t.reads]),
  ]
  const blob = new Blob(['﻿' + lines.map((l) => l.map(q).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `analitica-elglobal-${label.replace(/[^\w-]+/g, '_')}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

export function Stats() {
  const { stats, sections } = useAdmin()
  const [preset, setPreset] = useState<Preset>('30')
  const [[from, to], setRange] = useState(() => rangeOf('30'))
  const [sectionId, setSectionId] = useState('')
  const [data, setData] = useState<Analytics | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [all, setAll] = useState(false)

  useEffect(() => {
    if (!from || !to || from > to) return
    let live = true
    setLoading(true)
    getAnalytics({ from, to, sectionId: sectionId || null }).then((r) => {
      if (!live) return
      setLoading(false)
      if (!r.ok) return setErr(r.error)
      setErr('')
      setData(r.data)
    })
    return () => {
      live = false
    }
  }, [from, to, sectionId])

  const pick = (p: Preset) => {
    setPreset(p)
    if (p !== 'custom') setRange(rangeOf(p))
  }
  const secName = sections.find((s) => s.id === sectionId)?.name
  const label = `${from === to ? long(from) : `${long(from)} – ${long(to)}`}${secName ? ' · ' + secName : ''}`
  const step = useMemo(() => Math.max(1, Math.ceil((data?.days.length ?? 1) / 8)), [data])
  const t = data?.totals

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <h2 className={pageTitle}>Analítica</h2>
          <div className="text-sm text-eg-muted">Lecturas, notas y participación por fechas y secciones. Dispositivos y procedencia de las visitas, en Vercel Analytics.</div>
        </div>
        <span className="flex-1" />
        <B v="out" sm disabled={!data} onClick={() => data && csv(data, label)}>
          <I n="download" />
          Descargar CSV
        </B>
      </div>

      <Card className={cn(cp, 'mb-4 grid gap-3')}>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Periodo">
          {PRESETS.map(([p, l]) => (
            <B key={p} v={preset === p ? 'ink' : 'out'} sm aria-pressed={preset === p} onClick={() => pick(p)}>
              {l}
            </B>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {preset === 'custom' && (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="an-from" className={lab}>
                  Desde
                </label>
                <input id="an-from" type="date" className={cn(inp, 'w-auto')} value={from} max={to} onChange={(e) => e.target.value && setRange([e.target.value, to])} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="an-to" className={lab}>
                  Hasta
                </label>
                <input id="an-to" type="date" className={cn(inp, 'w-auto')} value={to} min={from} max={today()} onChange={(e) => e.target.value && setRange([from, e.target.value])} />
              </div>
            </>
          )}
          <div className="flex min-w-[200px] flex-col gap-1.5">
            <label htmlFor="an-sec" className={lab}>
              Sección
            </label>
            <select id="an-sec" className={inp} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              <option value="">Todas las secciones</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <span className={cn(sub, 'pb-2.5')} aria-live="polite">
            {loading ? 'Cargando…' : label}
          </span>
        </div>
        {err && (
          <div role="alert" className="text-[13px] text-eg-accent">
            {err}
          </div>
        )}
      </Card>

      {data && t && (
        <div className={cn('transition-opacity', loading && 'opacity-60')}>
          {data.trackingSince && from < data.trackingSince && (
            <p className="mt-0 mb-4 rounded-lg bg-eg-info/12 px-3 py-2 text-[13px]">
              Las lecturas por día se registran desde el {long(data.trackingSince)}. Antes de esa fecha solo hay el total acumulado de cada nota ({num(stats.reads)} lecturas en total).
            </p>
          )}
          {!data.trackingSince && (
            <p className="mt-0 mb-4 rounded-lg bg-eg-info/12 px-3 py-2 text-[13px]">
              Las lecturas por día empiezan a contarse a partir de ahora. Hasta hoy hay {num(stats.reads)} lecturas acumuladas, sin fecha.
            </p>
          )}

          <div className="grid grid-cols-4 gap-4 max-[900px]:grid-cols-2 max-[420px]:grid-cols-1">
            <Kpi label="Lecturas" value={num(t.reads)} note={undefined} />
            <Kpi label="Notas publicadas" value={num(t.published)} note={t.published ? `${num(Math.round(t.reads / Math.max(t.published, 1)))} lecturas por nota` : undefined} />
            <Kpi label="Comentarios recibidos" value={num(t.comments)} />
            <Kpi label="Nuevos suscriptores" value={num(t.subscribers)} note={sectionId ? 'De todo el periódico' : undefined} />
          </div>
          {t.prevReads > 0 && (
            <div className={cn(sub, 'mt-2')}>
              Lecturas: <Delta now={t.reads} before={t.prevReads} /> ({num(t.prevReads)})
            </div>
          )}

          <Card className={`${cp} mt-4`}>
            <h3 className={h3}>Lecturas por día</h3>
            <div className="mt-2">
              {data.days.length < 2 ? (
                <p className={hint}>Elige un periodo de al menos dos días para ver la evolución.</p>
              ) : data.days.some((d) => d.reads) ? (
                <LineChart
                  data={data.days.map((d) => d.reads)}
                  domain={(v) => [0, Math.max(...v, 1) * 1.15]}
                  xLabel={(i) => short(data.days[i].day)}
                  showX={(i) => i % step === 0}
                  yLabel={(v) => num(Math.round(v))}
                  tip={(i) => `${short(data.days[i].day)}: ${num(data.days[i].reads)} lecturas · ${data.days[i].published} publicadas`}
                  ariaLabel={`Lecturas por día, ${label}`}
                />
              ) : (
                <Empty title="Sin lecturas registradas en este periodo" />
              )}
            </div>
          </Card>

          <div className="mt-4 grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">
            <Card className={cp}>
              <h3 className={h3}>{sectionId ? 'Por sección principal' : 'Por sección'}</h3>
              <div className={sub}>Cada nota cuenta en su sección principal.</div>
              {data.bySection.length ? <Bars rows={data.bySection} total={t.reads} /> : <Empty title="Sin datos en este periodo" />}
            </Card>
            <Card className={cp}>
              <h3 className={h3}>Por firma</h3>
              <div className={sub}>Lecturas en el periodo y notas publicadas en él.</div>
              {data.byAuthor.length ? <Bars rows={data.byAuthor} total={t.reads} /> : <Empty title="Sin datos en este periodo" />}
            </Card>
          </div>

          <Card className={`${cp} mt-4`}>
            <h3 className={h3}>Notas más leídas del periodo</h3>
            {data.top.length ? (
              <>
                <QL className="mt-2">
                  {(all ? data.top : data.top.slice(0, 10)).map((n, i) => (
                    <li key={n.id}>
                      <i className="min-w-6 font-serif text-lg text-eg-accent not-italic">{i + 1}</i>
                      <span className="min-w-0 flex-1">
                        <a href={n.href} target="_blank" rel="noopener" className="font-semibold hover:underline">
                          {n.title}
                        </a>
                        <span className={cn(sub, 'block')}>
                          {n.sec}
                          {n.au && ` · ${n.au}`}
                        </span>
                      </span>
                      <b className="tabular-nums">{num(n.reads)}</b>
                    </li>
                  ))}
                </QL>
                {data.top.length > 10 && (
                  <B v="ghost" sm className="mt-2" onClick={() => setAll(!all)}>
                    {all ? 'Ver menos' : `Ver las ${data.top.length}`}
                  </B>
                )}
              </>
            ) : (
              <Empty title="Sin lecturas en este periodo" />
            )}
          </Card>
        </div>
      )}
    </>
  )
}
