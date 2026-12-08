import { useTranslation } from 'react-i18next'
import type { ContentSourceId } from '@fledge/shared'
import {
  asCatalogProvider,
  isBackendProvider,
  type ContentBackendProviderId,
} from './contentCatalogProviders'
import { ContentProviderMark } from './ContentProviderIcons'

const PROVIDER_TINT: Record<
  ContentBackendProviderId,
  { text: string; chip: string; watermark: string }
> = {
  modrinth: {
    text: 'text-[#2A9E66]',
    chip: 'bg-[color-mix(in_srgb,#30B474_22%,transparent)] text-[#2A9E66]',
    watermark: 'text-[#30B474]',
  },
  curseforge: {
    text: 'text-[#F16436]',
    chip: 'bg-[color-mix(in_srgb,#F16436_22%,transparent)] text-[#F16436]',
    watermark: 'text-[#F16436]',
  },
  folne: {
    text: 'text-[#1a6a86]',
    chip: 'bg-[color-mix(in_srgb,#6EC8E8_32%,transparent)] text-[#1a6a86]',
    watermark: 'text-[#6EC8E8]',
  },
}

const LOCAL_TINT = {
  text: 'text-[var(--color-text-muted)]',
  chip: 'bg-[color-mix(in_srgb,var(--color-text-muted)_16%,transparent)] text-[var(--color-text-muted)]',
  watermark: 'text-[var(--color-text-muted)]',
}

/**
 * 配布元ラベル。ローダーの丸ピルと差別化するため、
 * 角ばったアイコンチップ＋テキスト（塗りつぶしピルなし）。
 */
export function ContentProviderLabel({
  provider,
  className = '',
}: {
  provider: ContentSourceId | string | null | undefined
  className?: string
}) {
  const { t } = useTranslation()
  if (!provider) return null

  if (provider === 'local') {
    return (
      <span
        className={[
          'inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold leading-none',
          LOCAL_TINT.text,
          className,
        ].join(' ')}
      >
        <span
          className={[
            'inline-flex size-[1.125rem] shrink-0 items-center justify-center rounded-[var(--radius-sm)]',
            LOCAL_TINT.chip,
          ].join(' ')}
        >
          <ContentProviderMark provider="local" size={13} />
        </span>
        {t('content.provider.local')}
      </span>
    )
  }

  if (!isBackendProvider(provider)) return null
  const tint = PROVIDER_TINT[provider]
  return (
    <span
      className={[
        'inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold leading-none',
        tint.text,
        className,
      ].join(' ')}
    >
      <span
        className={[
          'inline-flex size-[1.125rem] shrink-0 items-center justify-center rounded-[var(--radius-sm)]',
          tint.chip,
        ].join(' ')}
      >
        <ContentProviderMark provider={provider} size={13} variant="glyph" />
      </span>
      {t(`content.provider.${provider}`)}
    </span>
  )
}

/**
 * 右下に大きく・薄く載せる配布元アイコン透かし（少しはみ出す）。
 * 親は relative + overflow-hidden であること。
 */
export function ContentProviderWatermark({
  provider,
  className = '',
  size = 96,
}: {
  provider: ContentSourceId | string | null | undefined
  className?: string
  size?: number
}) {
  if (!provider) return null

  const resolved: ContentBackendProviderId | 'local' =
    provider === 'local' ? 'local' : asCatalogProvider(provider)
  const tint = resolved === 'local' ? LOCAL_TINT : PROVIDER_TINT[resolved]

  return (
    <span
      aria-hidden
      className={[
        'pointer-events-none absolute -bottom-3 -right-3 z-0 opacity-[0.07]',
        tint.watermark,
        className,
      ].join(' ')}
    >
      <ContentProviderMark provider={resolved} size={size} />
    </span>
  )
}
