import type { ContentCatalogProviderId, ContentCategory, ContentSourceId } from '@fledge/shared'

/** 検索画面で選べる配布元（All → Modrinth → CurseForge → folne） */
export const CONTENT_CATALOG_PROVIDERS: ContentCatalogProviderId[] = [
  'all',
  'modrinth',
  'curseforge',
  'folne',
]

/** 実体のあるカタログ配布元（All 以外） */
export type ContentBackendProviderId = Exclude<ContentCatalogProviderId, 'all'>

export const CONTENT_SEARCH_BACKEND_PROVIDERS = [
  'modrinth',
  'curseforge',
  'folne',
] as const satisfies readonly ContentBackendProviderId[]

export type ContentProviderPillStyle = {
  activePillClassName: string
  activeTextClassName: string
  inactiveClassName: string
}

/** 配布元タブのピル見た目 */
export const CONTENT_PROVIDER_PILL_STYLE: Record<
  ContentCatalogProviderId,
  ContentProviderPillStyle
> = {
  all: {
    activePillClassName: 'bg-[var(--color-bg)] shadow-[inset_0_0_0_2px_var(--color-accent)]',
    activeTextClassName: 'text-[var(--color-accent)]',
    inactiveClassName: 'hover:text-[var(--color-accent)]',
  },
  modrinth: {
    activePillClassName: 'bg-[#30B474]',
    activeTextClassName: 'text-white',
    inactiveClassName: 'hover:text-[#2A9E66]',
  },
  curseforge: {
    activePillClassName: 'bg-[#F16436]',
    activeTextClassName: 'text-white',
    inactiveClassName: 'hover:text-[#D4552C]',
  },
  folne: {
    activePillClassName: 'bg-[#6EC8E8]',
    activeTextClassName: 'text-[#0a2a38]',
    inactiveClassName: 'hover:text-[#5BB8DA]',
  },
}

const MODRINTH_PROJECT_PATH: Record<ContentCategory, string> = {
  mod: 'mod',
  modpack: 'modpack',
  resourcepack: 'resourcepack',
  shader: 'shader',
  datapack: 'datapack',
  plugin: 'plugin',
}

const CURSEFORGE_PROJECT_PATH: Record<ContentCategory, string> = {
  mod: 'mc-mods',
  modpack: 'modpacks',
  resourcepack: 'texture-packs',
  shader: 'shaders',
  datapack: 'data-packs',
  plugin: 'bukkit-plugins',
}

export function isCatalogProvider(id: string): id is ContentCatalogProviderId {
  return id === 'all' || id === 'modrinth' || id === 'curseforge' || id === 'folne'
}

export function isAllCatalogProvider(id: ContentCatalogProviderId): boolean {
  return id === 'all'
}

export function isBackendProvider(id: string | null | undefined): id is ContentBackendProviderId {
  return id === 'modrinth' || id === 'curseforge' || id === 'folne'
}

/** インストール済み・お気に入りなどから実配布元へ正規化 */
export function asCatalogProvider(
  id: ContentSourceId | string | undefined | null,
): ContentBackendProviderId {
  if (isBackendProvider(id)) return id
  return 'modrinth'
}

/** All 選択時は hit 側の provider を優先して API 用に正規化 */
export function resolveBackendProvider(
  catalogProvider: ContentCatalogProviderId,
  hitProvider?: ContentSourceId | string | null,
): ContentBackendProviderId {
  if (catalogProvider === 'all') return asCatalogProvider(hitProvider)
  return asCatalogProvider(catalogProvider)
}

export function contentProviderSiteUrl(
  provider: ContentBackendProviderId,
  category: ContentCategory,
  slugOrId: string,
): string {
  switch (provider) {
    case 'curseforge':
      return `https://www.curseforge.com/minecraft/${CURSEFORGE_PROJECT_PATH[category]}/${slugOrId}`
    case 'folne':
      return `https://www.folne.net/content/${slugOrId}`
    default:
      return `https://modrinth.com/${MODRINTH_PROJECT_PATH[category]}/${slugOrId}`
  }
}

/** i18n key: content.openOnModrinth / CurseForge / Folne */
export function contentOpenOnI18nKey(provider: ContentBackendProviderId): string {
  switch (provider) {
    case 'curseforge':
      return 'content.openOnCurseForge'
    case 'folne':
      return 'content.openOnFolne'
    default:
      return 'content.openOnModrinth'
  }
}
