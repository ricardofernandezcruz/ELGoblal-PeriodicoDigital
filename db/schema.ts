/* Modelo de contenido de El Global (guía §11). */
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'
import { user } from './auth-schema'

export * from './auth-schema'

const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updated = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

/* ---------- Secciones y autores ---------- */

export const sections = pgTable('sections', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  position: integer('position').notNull().default(0),
  inMenu: boolean('in_menu').notNull().default(true),
  createdAt: created(),
})

/** Firma pública: puede ser una persona del equipo o una firma colectiva ("Redacción Global"). */
export const authors = pgTable('authors', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  bio: text('bio'),
  avatarId: uuid('avatar_id').references((): AnyPgColumn => media.id, { onDelete: 'set null' }),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: created(),
})

/* ---------- Multimedia ---------- */

export const media = pgTable('media', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Clave en el almacenamiento (R2) o nombre de ilustración incorporada. */
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  alt: text('alt').notNull().default(''),
  width: integer('width'),
  height: integer('height'),
  mime: text('mime'),
  bytes: integer('bytes'),
  /** Autor o fuente de la imagen ("Foto: …"). Obligatorio al importarla desde un enlace. */
  credit: text('credit').notNull().default(''),
  /** En la papelera desde esta fecha; el cron la borra del almacenamiento a los 30 días. */
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: created(),
})

/* ---------- Notas ---------- */

export const articleStatus = pgEnum('article_status', ['draft', 'review', 'scheduled', 'published'])

/** Bloques del editor, guardados en orden dentro de la nota. */
export type ArticleBlock =
  /** h: el texto lleva formato (HTML limpio, ver lib/rich-text). Sin h, texto plano. */
  | { id: string; t: 'p'; v: string; h?: boolean }
  | { id: string; t: 'sub'; v: string }
  | { id: string; t: 'img'; mediaId: string | null; src: string; alt: string; cap?: string }
  | { id: string; t: 'quote'; v: string; who?: string }
  | { id: string; t: 'video'; u: string; vert: boolean; cap?: string }
  | { id: string; t: 'data'; n: string; l: string }
  | { id: string; t: 'sum'; v: string }
  | { id: string; t: 'poll'; q: string; opts: string[] }

/** Ficha de una reseña (sección Reseñas). kind: por ahora solo «libro»; luego cine, series, música… */
export type ReviewData = {
  kind: 'libro'
  /** Título de la obra reseñada. */
  work: string
  author: string
  publisher: string
  year: number | null
  pages: number | null
  isbn: string
  coverId: string | null
  /** URL de la portada (se resuelve desde la biblioteca al guardar). */
  cover: string
  /** De 0,5 a 5, de medio en medio. */
  rating: number
  /** La reseña en una frase. */
  verdict: string
  /** Una cita del libro (aparece al «abrir» la portada). */
  quote: string
  buyUrl: string
}

export const articles = pgTable(
  'articles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull(),
    title: text('title').notNull().default(''),
    lead: text('lead').notNull().default(''),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'restrict' }),
    authorId: uuid('author_id').references(() => authors.id, { onDelete: 'set null' }),
    heroId: uuid('hero_id').references(() => media.id, { onDelete: 'set null' }),
    blocks: jsonb('blocks').$type<ArticleBlock[]>().notNull().default([]),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    seoDescription: text('seo_description').notNull().default(''),
    status: articleStatus('status').notNull().default('draft'),
    /** Hora de salida de una nota programada. */
    publishAt: timestamp('publish_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    allowComments: boolean('allow_comments').notNull().default(true),
    inNewsletter: boolean('in_newsletter').notNull().default(false),
    breaking: boolean('breaking').notNull().default(false),
    /** Cobertura en vivo: la nota muestra actualizaciones que aparecen solas. */
    live: boolean('live').notNull().default(false),
    /** Ficha de la obra si la nota es una reseña. */
    review: jsonb('review').$type<ReviewData>(),
    reads: integer('reads').notNull().default(0),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex('articles_section_slug_idx').on(t.sectionId, t.slug),
    index('articles_status_published_idx').on(t.status, t.publishedAt),
    index('articles_publish_at_idx').on(t.publishAt).where(sql`${t.status} = 'scheduled'`),
    check('articles_scheduled_has_date', sql`${t.status} <> 'scheduled' OR ${t.publishAt} IS NOT NULL`),
  ],
)

/** Secciones adicionales de una nota: aparece también en ellas. La principal (articles.sectionId)
    decide su dirección y la etiqueta de las tarjetas. */
export const articleSections = pgTable(
  'article_sections',
  {
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id, { onDelete: 'cascade' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.articleId, t.sectionId] }), index('article_sections_section_idx').on(t.sectionId)],
)

/** Entradas de una cobertura en vivo (la más reciente arriba). */
export const liveUpdates = pgTable(
  'live_updates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    body: text('body').notNull(),
    /** Destacada: se resalta y sube a la cabecera de la cobertura. */
    important: boolean('important').notNull().default(false),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: created(),
  },
  (t) => [index('live_updates_article_idx').on(t.articleId, t.createdAt)],
)

/** Votos de las encuestas de las notas. voter = identificador anónimo del navegador. */
export const pollVotes = pgTable(
  'poll_votes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id, { onDelete: 'cascade' }),
    blockId: text('block_id').notNull(),
    option: integer('option').notNull(),
    voter: text('voter').notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex('poll_votes_once_idx').on(t.articleId, t.blockId, t.voter)],
)

/** Encuestas de la portada: una pregunta con 2 o 3 respuestas. Solo una está activa a la vez. */
export const frontPolls = pgTable(
  'front_polls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    question: text('question').notNull(),
    options: text('options').array().notNull(),
    active: boolean('active').notNull().default(true),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: created(),
  },
  (t) => [
    index('front_polls_active_idx').on(t.active, t.createdAt),
    check('front_polls_options', sql`array_length(${t.options}, 1) between 2 and 3`),
  ],
)

/** Votos de las encuestas de portada: uno por navegador (voter) y encuesta. */
export const frontPollVotes = pgTable(
  'front_poll_votes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pollId: uuid('poll_id')
      .notNull()
      .references(() => frontPolls.id, { onDelete: 'cascade' }),
    option: integer('option').notNull(),
    voter: text('voter').notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex('front_poll_votes_once_idx').on(t.pollId, t.voter)],
)

/** Lecturas de cada nota por día (hora de Santo Domingo), para la analítica por fechas.
    articles.reads sigue siendo el total acumulado, que incluye las lecturas anteriores a esta tabla. */
export const articleReadsDaily = pgTable(
  'article_reads_daily',
  {
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    reads: integer('reads').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.articleId, t.day] }), index('article_reads_daily_day_idx').on(t.day)],
)

/** Copias de una nota: se guardan solas al escribir y al publicar. */
export const articleVersions = pgTable(
  'article_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id, { onDelete: 'cascade' }),
    snapshot: jsonb('snapshot')
      .$type<{ title: string; lead: string; blocks: ArticleBlock[]; tags: string[] }>()
      .notNull(),
    manual: boolean('manual').notNull().default(false),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: created(),
  },
  (t) => [index('article_versions_article_idx').on(t.articleId, t.createdAt)],
)

/* ---------- Comentarios ---------- */

export const commentStatus = pgEnum('comment_status', ['pending', 'approved', 'rejected', 'spam'])

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => comments.id, { onDelete: 'cascade' }),
    authorName: text('author_name').notNull(),
    authorEmail: text('author_email'),
    body: text('body').notNull(),
    status: commentStatus('status').notNull().default('pending'),
    /** Marcado automático de posible spam, para ordenar la moderación. */
    flaggedSpam: boolean('flagged_spam').notNull().default(false),
    helpful: integer('helpful').notNull().default(0),
    moderatedBy: text('moderated_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: created(),
  },
  (t) => [index('comments_article_status_idx').on(t.articleId, t.status), index('comments_status_idx').on(t.status)],
)

/* ---------- Newsletter ---------- */

export const subscribers = pgTable('subscribers', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  topics: text('topics').array().notNull().default(sql`'{}'::text[]`),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  /** Último correo de confirmación enviado (como mucho uno por hora, para que nadie use el formulario para molestar a otro). */
  confirmSentAt: timestamp('confirm_sent_at', { withTimezone: true }),
  unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
  createdAt: created(),
})

/** Navegadores que aceptaron los avisos de última hora (Web Push). */
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: created(),
})

/* ---------- Publicidad ---------- */

/** Una pieza de una campaña: imagen (también GIF) o video, con su tamaño real para reservar el hueco. */
export type AdCreative = { type: 'image' | 'video'; url: string; w: number; h: number }

export const adCampaigns = pgTable('ad_campaigns', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  advertiser: text('advertiser').notNull().default(''),
  /** Destino del clic (https). */
  url: text('url').notNull(),
  /** Descripción del anuncio para quien no puede verlo. */
  alt: text('alt').notNull().default(''),
  paused: boolean('paused').notNull().default(false),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  /** Espacios donde sale (ver lib/ads-shared.ts). */
  placements: text('placements').array().notNull().default(sql`'{}'::text[]`),
  /** Secciones (slug) donde sale; vacío = en todas. */
  sections: text('sections').array().notNull().default(sql`'{}'::text[]`),
  /** Peso en la rotación cuando varias campañas comparten espacio (1 a 5). */
  weight: integer('weight').notNull().default(1),
  desktop: jsonb('desktop').$type<AdCreative>(),
  mobile: jsonb('mobile').$type<AdCreative>(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated(),
})

/** Vistas (anuncio visible al menos a medias durante 1 s) y clics por campaña, día y espacio. */
export const adStats = pgTable(
  'ad_stats',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => adCampaigns.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    placement: text('placement').notNull(),
    views: integer('views').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.day, t.placement] })],
)

/** Límites de uso de los formularios públicos (comentarios, votos, suscripción…), por IP cifrada. */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
})

/* ---------- Portada y ajustes del sitio ---------- */

export type HomeSettings = {
  /** Notas destacadas: id fijo o null para que el sistema elija la más reciente. */
  featured: (string | null)[]
  /** Banda de última hora. Se quita sola `hours` horas después de `at`. */
  breaking: { on: boolean; text: string; hours?: number; at?: string }
  /** Animación de regalo al entrar a la portada (temporada navideña). Fechas AAAA-MM-DD, hora de Santo Domingo. */
  gift?: { on: boolean; from: string; to: string }
}

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
  updatedAt: updated(),
})

/* ---------- Auditoría ---------- */

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    data: jsonb('data'),
    createdAt: created(),
  },
  (t) => [index('audit_log_entity_idx').on(t.entity, t.entityId), index('audit_log_created_idx').on(t.createdAt)],
)

/* ---------- Video ---------- */

export const videoStatus = pgEnum('video_status', ['draft', 'published'])

/** Videos de la redacción: un archivo propio (R2) o un video de YouTube. Separados de las notas. */
export const videos = pgTable(
  'videos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    /** Categoría del área de video (usa las secciones del periódico). */
    sectionId: uuid('section_id').references(() => sections.id, { onDelete: 'set null' }),
    authorId: uuid('author_id').references(() => authors.id, { onDelete: 'set null' }),
    /** URL del archivo subido (mp4/webm) o null si es de YouTube. */
    fileUrl: text('file_url'),
    youtubeId: text('youtube_id'),
    vertical: boolean('vertical').notNull().default(false),
    /** Imagen de portada; si es de YouTube y no hay, se usa la miniatura de YouTube. */
    posterId: uuid('poster_id').references(() => media.id, { onDelete: 'set null' }),
    durationSec: integer('duration_sec'),
    featured: boolean('featured').notNull().default(false),
    status: videoStatus('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    views: integer('views').notNull().default(0),
    /** En la papelera desde esta fecha (vuelve como borrador si se restaura). */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index('videos_status_published_idx').on(t.status, t.publishedAt),
    check('videos_has_source', sql`${t.fileUrl} IS NOT NULL OR ${t.youtubeId} IS NOT NULL`),
  ],
)

/** Canales de YouTube de redactores (p. ej. Deportes, Podcast) que se muestran en el área de video. */
export const videoChannels = pgTable('video_channels', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  /** Etiqueta corta que ve el lector: "Deportes", "Podcast"… */
  label: text('label').notNull(),
  /** Nombre del programa o canal. */
  name: text('name').notNull(),
  youtubeChannelId: text('youtube_channel_id').notNull(),
  url: text('url').notNull(),
  spotifyShowId: text('spotify_show_id'),
  /** Redactor responsable (su firma). */
  authorId: uuid('author_id').references(() => authors.id, { onDelete: 'set null' }),
  position: integer('position').notNull().default(0),
  active: boolean('active').notNull().default(true),
  createdAt: created(),
})
