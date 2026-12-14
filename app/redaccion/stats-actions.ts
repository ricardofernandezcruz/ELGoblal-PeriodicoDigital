'use server'

/* Analítica del periódico por fechas y secciones. Las lecturas por día salen de article_reads_daily,
   que se llena desde que existe; antes solo se guardaba el total de cada nota (articles.reads). */
import { and, desc, eq, inArray, isNotNull, or, sql, type AnyColumn, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { articleReadsDaily, articles, articleSections, authors, comments, sections, subscribers } from '@/db/schema'
import type { ActionResult } from '@/lib/newsroom-types'
import { SITE_TZ } from '@/lib/site'
import { ForbiddenError, requirePermission } from '@/lib/session'

export type AnalyticsQuery = { from: string; to: string; sectionId: string | null }

export type Analytics = {
  /** Días del periodo, en orden, con lecturas y notas publicadas de cada uno. */
  days: { day: string; reads: number; published: number }[]
  totals: { reads: number; prevReads: number; published: number; comments: number; subscribers: number }
  bySection: { name: string; reads: number; published: number }[]
  byAuthor: { name: string; reads: number; published: number }[]
  top: { id: string; title: string; sec: string; au: string | null; href: string; reads: number; date: string | null }[]
  /** Primer día con lecturas diarias registradas (null si aún no hay ninguna). */
  trackingSince: string | null
}

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const input = z.object({ from: iso, to: iso, sectionId: z.uuid().nullable() })

const DAY = 864e5
const toDate = (s: string) => new Date(s + 'T00:00:00Z')
const fmt = (d: Date) => d.toISOString().slice(0, 10)

/** Fecha (AAAA-MM-DD, hora de Santo Domingo) de un timestamp. */
const localDay = (col: SQL | AnyColumn) => sql`(${col} at time zone ${SITE_TZ})::date`
const published = sql`coalesce(${articles.publishedAt}, ${articles.publishAt})`
const isLive = () => or(eq(articles.status, 'published'), and(eq(articles.status, 'scheduled'), sql`${articles.publishAt} <= now()`))!

export async function getAnalytics(q: AnalyticsQuery): Promise<ActionResult<Analytics>> {
  try {
    await requirePermission('article.create')
    const d = input.parse(q)
    const from = toDate(d.from)
    const to = toDate(d.to)
    const len = Math.round((+to - +from) / DAY) + 1
    if (len < 1 || len > 400) return { ok: false, error: 'Elige un periodo de entre 1 día y 13 meses.' }
    // Periodo anterior de la misma duración, para comparar.
    const prevFrom = fmt(new Date(+from - len * DAY))
    const prevTo = fmt(new Date(+from - DAY))

    // Una nota es de la sección si es la principal o una de sus secciones adicionales.
    const inSec = d.sectionId
      ? or(eq(articles.sectionId, d.sectionId), inArray(articles.id, db.select({ id: articleSections.articleId }).from(articleSections).where(eq(articleSections.sectionId, d.sectionId))))
      : undefined
    const readsIn = (a: string, b: string) => and(sql`${articleReadsDaily.day} between ${a}::date and ${b}::date`, inSec)
    const pubIn = and(isLive(), sql`${localDay(published)} between ${d.from}::date and ${d.to}::date`, inSec)
    const reads = sql<number>`coalesce(sum(${articleReadsDaily.reads}), 0)::int`

    const [readDays, pubDays, [prev], [com], [subs], secRows, secPub, auRows, auPub, top, [since]] = await Promise.all([
      db
        .select({ day: sql<string>`${articleReadsDaily.day}::text`, n: reads })
        .from(articleReadsDaily)
        .innerJoin(articles, eq(articleReadsDaily.articleId, articles.id))
        .where(readsIn(d.from, d.to))
        .groupBy(articleReadsDaily.day),
      db
        .select({ day: sql<string>`${localDay(published)}::text`, n: sql<number>`count(*)::int` })
        .from(articles)
        .where(pubIn)
        // Por posición: repetir la expresión la mandaría con otro parámetro y Postgres no la reconocería.
        .groupBy(sql`1`),
      db.select({ n: reads }).from(articleReadsDaily).innerJoin(articles, eq(articleReadsDaily.articleId, articles.id)).where(readsIn(prevFrom, prevTo)),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(comments)
        .innerJoin(articles, eq(comments.articleId, articles.id))
        .where(and(sql`${localDay(comments.createdAt)} between ${d.from}::date and ${d.to}::date`, inSec)),
      // Los suscriptores no son de una sección: se cuentan siempre los del periodo.
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(subscribers)
        .where(and(isNotNull(subscribers.confirmedAt), sql`${localDay(subscribers.confirmedAt)} between ${d.from}::date and ${d.to}::date`)),
      // Por sección y por firma se cuenta solo la sección principal, para no sumar dos veces la misma lectura.
      db
        .select({ name: sections.name, n: reads })
        .from(articleReadsDaily)
        .innerJoin(articles, eq(articleReadsDaily.articleId, articles.id))
        .innerJoin(sections, eq(articles.sectionId, sections.id))
        .where(readsIn(d.from, d.to))
        .groupBy(sections.name),
      db.select({ name: sections.name, n: sql<number>`count(*)::int` }).from(articles).innerJoin(sections, eq(articles.sectionId, sections.id)).where(pubIn).groupBy(sections.name),
      db
        .select({ name: sql<string>`coalesce(${authors.name}, 'Sin firma')`, n: reads })
        .from(articleReadsDaily)
        .innerJoin(articles, eq(articleReadsDaily.articleId, articles.id))
        .leftJoin(authors, eq(articles.authorId, authors.id))
        .where(readsIn(d.from, d.to))
        .groupBy(authors.name),
      db
        .select({ name: sql<string>`coalesce(${authors.name}, 'Sin firma')`, n: sql<number>`count(*)::int` })
        .from(articles)
        .leftJoin(authors, eq(articles.authorId, authors.id))
        .where(pubIn)
        .groupBy(authors.name),
      db
        .select({ id: articles.id, title: articles.title, slug: articles.slug, sec: sections.name, secSlug: sections.slug, au: authors.name, date: published, n: reads })
        .from(articleReadsDaily)
        .innerJoin(articles, eq(articleReadsDaily.articleId, articles.id))
        .innerJoin(sections, eq(articles.sectionId, sections.id))
        .leftJoin(authors, eq(articles.authorId, authors.id))
        .where(readsIn(d.from, d.to))
        .groupBy(articles.id, sections.name, sections.slug, authors.name)
        .orderBy(desc(reads))
        .limit(50),
      db.select({ day: sql<string | null>`min(${articleReadsDaily.day})::text` }).from(articleReadsDaily),
    ])

    const days = Array.from({ length: len }, (_, i) => {
      const day = fmt(new Date(+from + i * DAY))
      return { day, reads: readDays.find((r) => r.day === day)?.n ?? 0, published: pubDays.find((r) => r.day === day)?.n ?? 0 }
    })
    const merge = (r: { name: string; n: number }[], p: { name: string; n: number }[]) =>
      [...new Set([...r.map((x) => x.name), ...p.map((x) => x.name)])]
        .map((name) => ({ name, reads: r.find((x) => x.name === name)?.n ?? 0, published: p.find((x) => x.name === name)?.n ?? 0 }))
        .sort((a, b) => b.reads - a.reads || b.published - a.published)

    return {
      ok: true,
      data: {
        days,
        totals: {
          reads: days.reduce((a, x) => a + x.reads, 0),
          prevReads: prev?.n ?? 0,
          published: days.reduce((a, x) => a + x.published, 0),
          comments: com?.n ?? 0,
          subscribers: subs?.n ?? 0,
        },
        bySection: merge(secRows, secPub),
        byAuthor: merge(auRows, auPub).slice(0, 12),
        top: top.map((t) => ({
          id: t.id,
          title: t.title || 'Sin titular',
          sec: t.sec,
          au: t.au,
          href: `/${t.secSlug}/${t.slug}`,
          reads: t.n,
          date: t.date ? new Date(t.date as string).toISOString() : null,
        })),
        trackingSince: since?.day ?? null,
      },
    }
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, error: e.message }
    if (e instanceof z.ZodError) return { ok: false, error: 'Las fechas no tienen un formato válido.' }
    console.error('[analitica]', e)
    return { ok: false, error: 'No se pudo cargar la analítica. Inténtalo de nuevo en un momento.' }
  }
}
