import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { IconDeviceDesktop, IconServer } from '@tabler/icons-react'
import { modrinthCategoryLabel } from '@fledge/i18n'
import { useModrinthLoaderIcons } from './useModrinthLoaderIcons'

const LOADER_LABEL: Record<string, string> = {
  fabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  quilt: 'Quilt',
  bukkit: 'Bukkit',
  paper: 'Paper',
  purpur: 'Purpur',
  spigot: 'Spigot',
  folia: 'Folia',
  sponge: 'Sponge',
  bungeecord: 'BungeeCord',
  velocity: 'Velocity',
  waterfall: 'Waterfall',
}

export const LOADER_IDS = new Set(Object.keys(LOADER_LABEL))

const LOADER_COLOR_CLASS: Record<string, string> = {
  fabric: 'text-[var(--color-loader-fabric)]',
  forge: 'text-[var(--color-loader-forge)]',
  neoforge: 'text-[var(--color-loader-neoforge)]',
  quilt: 'text-[var(--color-loader-quilt)]',
  vanilla: 'text-[var(--color-text-muted)]',
  paper: 'text-[#4a8fd6]',
  purpur: 'text-[#9b6bdb]',
  spigot: 'text-[#d97706]',
  bukkit: 'text-[#c45c3a]',
  folia: 'text-[#3d9a6a]',
  sponge: 'text-[#c9a227]',
  bungeecord: 'text-[#5b7fd6]',
  velocity: 'text-[#1d9a9a]',
  waterfall: 'text-[#3d8fa6]',
}

const LOADER_BADGE_BG_CLASS: Record<string, string> = {
  fabric: 'bg-[color-mix(in_srgb,var(--color-loader-fabric)_18%,transparent)]',
  forge: 'bg-[color-mix(in_srgb,var(--color-loader-forge)_18%,transparent)]',
  neoforge: 'bg-[color-mix(in_srgb,var(--color-loader-neoforge)_18%,transparent)]',
  quilt: 'bg-[color-mix(in_srgb,var(--color-loader-quilt)_18%,transparent)]',
  vanilla: 'bg-[color-mix(in_srgb,var(--color-text-muted)_14%,transparent)]',
  paper: 'bg-[color-mix(in_srgb,#4a8fd6_18%,transparent)]',
  purpur: 'bg-[color-mix(in_srgb,#9b6bdb_18%,transparent)]',
  spigot: 'bg-[color-mix(in_srgb,#d97706_18%,transparent)]',
  bukkit: 'bg-[color-mix(in_srgb,#c45c3a_18%,transparent)]',
  folia: 'bg-[color-mix(in_srgb,#3d9a6a_18%,transparent)]',
  sponge: 'bg-[color-mix(in_srgb,#c9a227_18%,transparent)]',
  bungeecord: 'bg-[color-mix(in_srgb,#5b7fd6_18%,transparent)]',
  velocity: 'bg-[color-mix(in_srgb,#1d9a9a_18%,transparent)]',
  waterfall: 'bg-[color-mix(in_srgb,#3d8fa6_18%,transparent)]',
}

export function loaderLabel(loader: string): string {
  return LOADER_LABEL[loader.toLowerCase()] ?? loader
}

export function loaderColorClass(loader: string): string {
  return LOADER_COLOR_CLASS[loader.toLowerCase()] ?? 'text-[var(--color-text-muted)]'
}

export function loaderBadgeBgClass(loader: string): string {
  return (
    LOADER_BADGE_BG_CLASS[loader.toLowerCase()] ??
    'bg-[color-mix(in_srgb,var(--color-text-muted)_14%,transparent)]'
  )
}

export function LoaderIcon({ icon, className = '' }: { icon?: string; className?: string }) {
  if (!icon?.trim()) return null
  return (
    <span
      className={[
        'inline-flex shrink-0 items-center justify-center [&_svg]:size-[1em]',
        className,
      ].join(' ')}
      aria-hidden
      dangerouslySetInnerHTML={{ __html: icon }}
    />
  )
}

export function LoaderText({
  loader,
  className = '',
  variant = 'text',
  icon,
}: {
  loader: string
  className?: string
  /** text=文字色のみ / badge=色付きピル */
  variant?: 'text' | 'badge'
  /** Modrinth ローダー SVG（任意） */
  icon?: string
}) {
  if (variant === 'badge') {
    return (
      <span
        className={[
          'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none',
          loaderColorClass(loader),
          loaderBadgeBgClass(loader),
          className,
        ].join(' ')}
      >
        <LoaderIcon icon={icon} className="[&_svg]:size-3" />
        {loaderLabel(loader)}
      </span>
    )
  }
  return (
    <span
      className={[
        'inline-flex items-center gap-1',
        loaderColorClass(loader),
        'font-medium',
        className,
      ].join(' ')}
    >
      <LoaderIcon icon={icon} className="[&_svg]:size-[1.05em]" />
      {loaderLabel(loader)}
    </span>
  )
}

export function LoaderInlineList({
  loaders,
  className = '',
  variant = 'badge',
  icons,
}: {
  loaders: string[]
  className?: string
  variant?: 'text' | 'badge'
  icons?: ReadonlyMap<string, string>
}) {
  if (!loaders.length) return null
  if (variant === 'badge') {
    return (
      <span
        className={['inline-flex max-w-full flex-wrap items-center gap-1', className].join(' ')}
      >
        {loaders.map((loader, index) => (
          <LoaderText
            key={`${loader}-${index}`}
            loader={loader}
            variant="badge"
            icon={icons?.get(loader.toLowerCase())}
          />
        ))}
      </span>
    )
  }
  return (
    <span className={['inline', className].join(' ')}>
      {loaders.map((loader, index) => (
        <Fragment key={`${loader}-${index}`}>
          {index > 0 ? <span className="text-[var(--color-text-muted)]"> · </span> : null}
          <LoaderText loader={loader} variant="text" icon={icons?.get(loader.toLowerCase())} />
        </Fragment>
      ))}
    </span>
  )
}

export const MOD_TAG_IDS = [
  'adventure',
  'cursed',
  'decoration',
  'economy',
  'equipment',
  'food',
  'game-mechanics',
  'library',
  'magic',
  'management',
  'minigame',
  'mobs',
  'optimization',
  'social',
  'storage',
  'technology',
  'transportation',
  'utility',
  'worldgen',
] as const

export const RESOURCEPACK_TAG_IDS = [
  '16x',
  '32x',
  '64x',
  '128x',
  '256x',
  '512x+',
  '8x-',
  '48x',
  'audio',
  'blocks',
  'combat',
  'core-shaders',
  'cursed',
  'decoration',
  'entities',
  'environment',
  'equipment',
  'fonts',
  'gui',
  'items',
  'locale',
  'modded',
  'models',
  'realistic',
  'simplistic',
  'themed',
  'tweaks',
  'utility',
  'vanilla-like',
] as const

export const SHADER_TAG_IDS = [
  'atmosphere',
  'bloom',
  'cartoon',
  'colored-lighting',
  'cursed',
  'fantasy',
  'foliage',
  'high',
  'low',
  'medium',
  'path-tracing',
  'pbr',
  'potato',
  'realistic',
  'reflections',
  'screenshot',
  'semi-realistic',
  'shadows',
  'vanilla-like',
] as const

export function filterTagsForCategory(category: string): readonly string[] {
  if (category === 'resourcepack') return RESOURCEPACK_TAG_IDS
  if (category === 'shader') return SHADER_TAG_IDS
  return MOD_TAG_IDS
}

type Side = 'required' | 'optional' | 'unsupported' | undefined

/** Modrinth Crowdin のカテゴリ名。未対応言語は en-US、それも無ければ ID を読みやすくした文字列。 */
export function tagLabel(tag: string, locale: string): string {
  return modrinthCategoryLabel(locale, tag) ?? tag.replace(/-/g, ' ')
}

export function TagIcon({ icon, className = '' }: { icon?: string; className?: string }) {
  if (!icon?.trim()) return null
  return (
    <span
      className={[
        'inline-flex shrink-0 items-center justify-center text-[var(--color-text-muted)]',
        '[&_svg]:size-3.5',
        className,
      ].join(' ')}
      aria-hidden
      dangerouslySetInnerHTML={{ __html: icon }}
    />
  )
}

function normalizeSide(side?: string | null): Side {
  if (!side) return undefined
  const s = side.trim().toLowerCase()
  if (s === 'required' || s === 'optional' || s === 'unsupported') return s
  return undefined
}

export function sideSupported(side?: Side | string | null): boolean {
  const n = normalizeSide(typeof side === 'string' ? side : side)
  return n === 'required' || n === 'optional'
}

export type EnvKind = 'client' | 'server' | 'both'

/** Modrinth の side から Fledge の環境種別へ */
export function envKindFromSides(
  client?: Side | string | null,
  server?: Side | string | null,
): EnvKind | null {
  const showClient = sideSupported(client)
  const showServer = sideSupported(server)
  if (showClient && showServer) return 'both'
  if (showClient) return 'client'
  if (showServer) return 'server'
  return null
}

const ENV_MARK_TONE: Record<
  Exclude<EnvKind, 'both'>,
  { fill: string; labelKey: string; shortKey: string }
> = {
  client: {
    fill: 'bg-[#3b82f6]',
    labelKey: 'content.env.client',
    shortKey: 'content.env.clientShort',
  },
  server: {
    fill: 'bg-[#64748b]',
    labelKey: 'content.env.server',
    shortKey: 'content.env.serverShort',
  },
}

/**
 * X の認証マーク風：塗りつぶし円＋白いアイコン1つ。
 * 「両方」はクライアント＋サーバーの2マークを並べる（潰れない）。
 */
export function EnvironmentMark({
  kind,
  size = 'sm',
  className = '',
}: {
  kind: Exclude<EnvKind, 'both'>
  size?: 'xs' | 'sm' | 'md'
  className?: string
}) {
  const { t } = useTranslation()
  const tone = ENV_MARK_TONE[kind]
  const box = size === 'xs' ? 'size-4' : size === 'md' ? 'size-5' : 'size-[1.125rem]'
  const iconSize = size === 'xs' ? 10 : size === 'md' ? 14 : 12
  const Icon = kind === 'client' ? IconDeviceDesktop : IconServer
  return (
    <span
      title={t(tone.labelKey)}
      aria-label={t(tone.labelKey)}
      className={[
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full text-white shadow-sm',
        tone.fill,
        box,
        className,
      ].join(' ')}
    >
      <Icon size={iconSize} stroke={2.4} aria-hidden className="shrink-0" />
    </span>
  )
}

/** マーク＋名前（フィルタ／凡例用） */
export function EnvironmentNamedMark({
  kind,
  size = 'sm',
  className = '',
  short = false,
}: {
  kind: EnvKind
  size?: 'xs' | 'sm' | 'md'
  className?: string
  short?: boolean
}) {
  const { t } = useTranslation()
  if (kind === 'both') {
    return (
      <span className={['inline-flex min-w-0 items-center gap-1.5', className].join(' ')}>
        <span className="inline-flex items-center gap-0.5">
          <EnvironmentMark kind="client" size={size} />
          <EnvironmentMark kind="server" size={size} />
        </span>
        <span className="min-w-0 truncate leading-none">
          {t(short ? 'content.env.bothShort' : 'content.env.both')}
        </span>
      </span>
    )
  }
  const tone = ENV_MARK_TONE[kind]
  return (
    <span className={['inline-flex min-w-0 items-center gap-1.5', className].join(' ')}>
      <EnvironmentMark kind={kind} size={size} />
      <span className="min-w-0 truncate leading-none">
        {t(short ? tone.shortKey : tone.labelKey)}
      </span>
    </span>
  )
}

/** 対応する側ごとに認証マークを並べる（クライアント／サーバー／両方） */
export function EnvironmentBadges({
  client,
  server,
  className = '',
  size = 'sm',
  named = false,
}: {
  client?: Side | string | null
  server?: Side | string | null
  className?: string
  size?: 'xs' | 'sm' | 'md'
  /** true ならマーク列の横に種別名も出す */
  named?: boolean
}) {
  const showClient = sideSupported(client)
  const showServer = sideSupported(server)
  if (!showClient && !showServer) return null
  const kind = envKindFromSides(client, server)
  if (named && kind) {
    return (
      <EnvironmentNamedMark kind={kind} size={size} className={className} short={size === 'xs'} />
    )
  }
  return (
    <span className={['inline-flex shrink-0 items-center gap-0.5', className].join(' ')}>
      {showClient ? <EnvironmentMark kind="client" size={size} /> : null}
      {showServer ? <EnvironmentMark kind="server" size={size} /> : null}
    </span>
  )
}

export function EnvironmentLabel({
  env,
  className = '',
}: {
  env: 'client' | 'server' | 'both' | 'all'
  className?: string
}) {
  const { t } = useTranslation()
  if (env === 'all') {
    return <span className={className}>{t('content.filter.anyEnvironment')}</span>
  }
  return <EnvironmentNamedMark kind={env} size="sm" className={className} />
}

export function EnvironmentPanel({ client, server }: { client?: Side; server?: Side }) {
  const { t } = useTranslation()
  const rows: Array<{ key: EnvKind; side: Side }> = [
    { key: 'client', side: client },
    { key: 'server', side: server },
  ]
  return (
    <ul className="space-y-1.5 text-xs">
      {rows.map((row) => {
        if (!row.side || row.side === 'unsupported') return null
        return (
          <li key={row.key} className="flex items-center justify-between gap-2">
            <EnvironmentNamedMark kind={row.key} size="sm" />
            <span className="text-[var(--color-text-muted)]">
              {row.side === 'required' ? t('content.env.required') : t('content.env.optional')}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function ProjectTagRow({
  categories,
  loaders,
  maxCategories = 3,
  tagIcons,
  clientSide,
  serverSide,
  showEnvironment = false,
}: {
  clientSide?: Side
  serverSide?: Side
  categories: string[]
  loaders: string[]
  maxCategories?: number
  tagIcons?: Map<string, string>
  showEnvironment?: boolean
}) {
  const { i18n } = useTranslation()
  const loaderIcons = useModrinthLoaderIcons()
  const tags = categories.filter((tag) => !LOADER_IDS.has(tag)).slice(0, maxCategories)
  const shownLoaders = (
    loaders.length ? loaders : categories.filter((tag) => LOADER_IDS.has(tag))
  ).slice(0, 3)
  const env = showEnvironment ? (
    <EnvironmentBadges client={clientSide} server={serverSide} size="xs" />
  ) : null
  if (!shownLoaders.length && !tags.length && !env) return null
  return (
    // truncate の overflow:hidden だと Forge の g など descender が切れるため、横方向のみ clip
    <div className="flex min-w-0 items-center gap-1.5 overflow-x-clip text-sm leading-5">
      {env}
      <LoaderInlineList
        loaders={shownLoaders}
        variant="badge"
        className="shrink-0"
        icons={loaderIcons}
      />
      {tags.length ? (
        <p className="min-w-0 flex-1 overflow-x-clip text-ellipsis whitespace-nowrap text-[var(--color-text-muted)]">
          {tags.map((tag, index) => (
            <Fragment key={tag}>
              {index > 0 ? <span className="text-[var(--color-text-muted)]"> · </span> : null}
              <span className="inline-flex items-center gap-0.5 align-middle">
                <TagIcon icon={tagIcons?.get(tag)} className="[&_svg]:size-3.5" />
                {tagLabel(tag, i18n.language)}
              </span>
            </Fragment>
          ))}
        </p>
      ) : null}
    </div>
  )
}
