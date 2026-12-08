import type { InstalledContent } from '@fledge/shared'
import {
  asCatalogProvider,
  contentProviderSiteUrl,
  isBackendProvider,
} from './contentCatalogProviders'

export type ContentShareFormat = 'names' | 'links' | 'fileNames'

/** プロジェクト名・リンク・ファイル名 */
export function buildContentShareText(
  items: InstalledContent[],
  format: ContentShareFormat,
): string {
  switch (format) {
    case 'names':
      return items.map((item) => item.name || item.fileName).join('\n')
    case 'fileNames':
      return items
        .map((item) => item.fileName)
        .filter(Boolean)
        .join('\n')
    case 'links':
      return items
        .filter((item) => isBackendProvider(item.provider) && Boolean(item.slug))
        .map((item) =>
          contentProviderSiteUrl(asCatalogProvider(item.provider), item.category, item.slug!),
        )
        .join('\n')
    default:
      return ''
  }
}
