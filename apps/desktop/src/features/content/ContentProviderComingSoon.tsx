import { useTranslation } from 'react-i18next'
import type { ContentCatalogProviderId } from '@fledge/shared'

type Props = {
  provider: ContentCatalogProviderId
  /** i18n key for the body（未指定時は comingSoonBody） */
  reasonKey?: string | null
}

/** 未公開・キー未設定などの配布カタログ用プレースホルダ */
export function ContentProviderComingSoon({ provider, reasonKey }: Props) {
  const { t } = useTranslation()
  const bodyKey = reasonKey && reasonKey !== 'null' ? reasonKey : 'content.provider.comingSoonBody'

  return (
    <div className="flex min-h-[12rem] flex-1 flex-col items-center justify-center gap-2 rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] bg-[var(--color-bg)]/40 px-4 py-10 text-center">
      <p className="text-base font-medium text-[var(--color-text)]">
        {t('content.provider.comingSoon')}
      </p>
      <p className="max-w-md text-sm text-[var(--color-text-muted)]">
        {t(bodyKey, {
          name: t(`content.provider.${provider}`),
          defaultValue: t('content.provider.comingSoonBody', {
            name: t(`content.provider.${provider}`),
          }),
        })}
      </p>
    </div>
  )
}
