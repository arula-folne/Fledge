import { IconDownload, IconHistory, IconStar, IconStarFilled } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import type { ContentProject } from '@fledge/shared'
import { HoverTip } from '../../components/ui/HoverTip'
import { ContentFallbackIcon } from './contentCategoryIcons'
import { ContentProviderLabel, ContentProviderWatermark } from './ContentProviderBadge'
import { ContentInstallButton } from './ContentInstallButton'
import { EnvironmentBadges, ProjectTagRow } from './ContentTags'
import { formatJaCount } from '../../utils/formatJaCount'
import { formatRelativeTime } from '../../utils/formatRelativeTime'

type Props = {
  hit: ContentProject
  tagIcons: Map<string, string>
  onOpen: () => void
  onInstall: () => void
  installing?: boolean
  installed?: boolean
  /** install=既存へ導入 / create=新規インスタンス作成 */
  mode?: 'install' | 'create'
  /** 行の明暗交互用 */
  index?: number
  favorited?: boolean
  onToggleFavorite?: () => void
  /** 対象ゲームバージョンに非対応 */
  incompatible?: boolean
  /** 本体準備中などで導入不可 */
  installDisabled?: boolean
  /** 互換判定のデバッグ行（お気に入り確認用） */
  compatDebug?: string | null
  /** 互換用。常に配布元ラベルを出すので未使用 */
  showProvider?: boolean
}

/**
 * 検索ヒット行。
 * 上段: 名前＋環境マーク / 中段: 説明 / 下段: 配布元・ローダー・タグ（揃えたメタ行）
 */
export function ContentSearchHitRow({
  hit,
  tagIcons,
  onOpen,
  onInstall,
  installing = false,
  installed = false,
  mode = 'install',
  index = 0,
  favorited = false,
  onToggleFavorite,
  incompatible = false,
  installDisabled = false,
  compatDebug = null,
}: Props) {
  const { t } = useTranslation()
  const zebra = index % 2 === 1
  const installTip = installDisabled
    ? t('content.opsLockedPreparing')
    : mode === 'create'
      ? t('content.createInstance')
      : installed
        ? t('content.installed')
        : t('content.installHover')
  const favoriteTip = favorited ? t('content.favorite.removeHover') : t('content.favorite.addHover')
  const updatedLabel = formatRelativeTime(hit.dateModified, t)

  return (
    <li className="[content-visibility:auto] [contain-intrinsic-size:auto_5.75rem]">
      <div
        className={[
          'relative flex min-h-[5.75rem] items-center gap-4 overflow-hidden px-4 py-3',
          zebra ? 'bg-[var(--color-zebra)]' : 'bg-[var(--color-surface)]',
          incompatible ? 'opacity-55' : '',
        ].join(' ')}
      >
        <ContentProviderWatermark provider={hit.provider} size={108} />
        <HoverTip label={installTip} disabled={incompatible || installing}>
          <ContentInstallButton
            iconOnly
            mode={mode}
            installing={installing}
            installed={installed}
            disabled={incompatible || installDisabled}
            onInstall={onInstall}
          />
        </HoverTip>
        {onToggleFavorite ? (
          <HoverTip label={favoriteTip}>
            <button
              type="button"
              aria-label={favorited ? t('content.favorite.remove') : t('content.favorite.add')}
              className={[
                'inline-flex size-9 shrink-0 items-center justify-center rounded-full transition',
                favorited
                  ? 'text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]'
                  : 'text-[var(--color-text-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]',
              ].join(' ')}
              onClick={(e) => {
                e.stopPropagation()
                onToggleFavorite()
              }}
            >
              {favorited ? (
                <IconStarFilled size={20} stroke={1.5} aria-hidden />
              ) : (
                <IconStar size={20} stroke={1.75} aria-hidden />
              )}
            </button>
          </HoverTip>
        ) : null}
        <button
          type="button"
          className="relative z-[1] flex min-h-0 min-w-0 flex-1 items-center gap-3.5 text-left"
          onClick={onOpen}
        >
          {hit.iconUrl ? (
            <img
              src={hit.iconUrl}
              alt=""
              width={48}
              height={48}
              loading="lazy"
              decoding="async"
              className={[
                'size-12 shrink-0 rounded-[var(--radius-sm)] object-cover',
                incompatible ? 'grayscale' : '',
              ].join(' ')}
            />
          ) : (
            <ContentFallbackIcon size={24} boxClassName="size-12" />
          )}
          <div className="grid min-w-0 flex-1 grid-rows-[auto_1.25rem_minmax(1.5rem,auto)] gap-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 truncate text-base font-medium leading-snug">{hit.name}</span>
              <EnvironmentBadges
                client={hit.clientSide}
                server={hit.serverSide}
                size="sm"
                className="shrink-0"
              />
              {hit.author ? (
                <span className="min-w-0 truncate text-sm leading-snug text-[var(--color-text-muted)]">
                  {hit.author}
                </span>
              ) : null}
              {incompatible ? (
                <span className="shrink-0 rounded-full bg-[var(--color-text-muted)]/15 px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--color-text-muted)]">
                  {t('content.favorite.incompatible')}
                </span>
              ) : null}
              <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-sm tabular-nums leading-snug text-[var(--color-text-muted)]">
                <IconDownload size={15} stroke={1.75} className="shrink-0 opacity-80" aria-hidden />
                {formatJaCount(hit.downloads)}
              </span>
            </div>
            <p className="truncate text-sm leading-5 text-[var(--color-text-muted)]">
              {incompatible
                ? t('content.favorite.incompatible')
                : hit.description?.trim() || '\u00a0'}
            </p>
            <div className="flex min-h-[1.5rem] items-center gap-2 overflow-x-clip pb-px leading-5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5 overflow-x-clip">
                <ContentProviderLabel provider={hit.provider} className="shrink-0" />
                {compatDebug ? (
                  <p className="min-w-0 overflow-x-clip text-ellipsis whitespace-nowrap font-mono text-[11px] leading-5 text-[var(--color-text-muted)]">
                    {compatDebug}
                  </p>
                ) : (
                  <ProjectTagRow
                    categories={hit.displayCategories ?? []}
                    loaders={hit.loaders ?? []}
                    tagIcons={tagIcons}
                  />
                )}
              </div>
              {updatedLabel ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-sm tabular-nums text-[var(--color-text-muted)]">
                  <IconHistory
                    size={15}
                    stroke={1.75}
                    className="shrink-0 opacity-80"
                    aria-hidden
                  />
                  {updatedLabel}
                </span>
              ) : null}
            </div>
          </div>
        </button>
      </div>
    </li>
  )
}
