import {
  memo,
  useCallback,
  useId,
  useRef,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { IconClock, IconCube, IconPuzzle } from '@tabler/icons-react'
import { DEFAULT_INSTANCE_ICON_PRESET, type InstanceProfile } from '@fledge/shared'
import { ART_TEXT_SOFT_CLASS, ART_TEXT_STRONG_CLASS, useArtVeil } from './artText'
import { CARD_ASPECT_CLASS, CARD_CONTENT_START } from './bannerStyles'
import { useBannerTint } from './bannerTint'
import { LoaderIcon, loaderColorClass } from '../content/ContentTags'
import { useModrinthLoaderIcons } from '../content/useModrinthLoaderIcons'
import { InstanceBanner, InstanceIcon } from './InstanceIcon'
import { InstanceLaunchButton } from './InstanceLaunchButton'
import { useInstanceIconSrc } from './useInstanceIconSrc'
import { formatLastPlayed, formatLoaderLabel } from './instanceMeta'
import { getLocalRect } from '../../components/layout/fledgeUiScaleRoot'
import { useInstanceCreateStore, useLaunchStore } from '../../stores/appStores'

/** コンテキストメニューを開く位置（マウス右クリック / キーボードのメニューキーどちらも同じ形） */
export type InstanceMenuPoint = { x: number; y: number }

type Props = {
  instance: InstanceProfile
  /** 大きいヒーローカード（ホーム用） */
  variant?: 'list' | 'hero'
  /** ホーム一覧など狭いグリッド向け */
  density?: 'default' | 'compact'
  className?: string
  onContextMenu?: (point: InstanceMenuPoint, instance: InstanceProfile) => void
}

/**
 * ローダーのアイコン（Modrinth のローダーアイコンを、ローダーの色で）。
 * アイコンを取得できない間・取得できないローダー（バニラなど）は代わりの形を出す。
 */
function CardLoaderIcon({
  loader,
  icons,
}: {
  loader: InstanceProfile['loader']
  icons: Map<string, string>
}) {
  const icon = icons.get(loader)
  return (
    <span
      aria-hidden
      className={['inline-flex shrink-0 items-center', loaderColorClass(loader)].join(' ')}
    >
      {icon ? (
        <LoaderIcon icon={icon} className="[&_svg]:size-4" />
      ) : loader === 'vanilla' ? (
        <IconCube size={16} stroke={1.75} />
      ) : (
        <IconPuzzle size={16} stroke={1.75} />
      )}
    </span>
  )
}

/**
 * 一覧カードの中身（文字・チップ・起動ボタン・余白）を設計した基準の幅。
 * 実際の幅との比を `zoom` に掛けるので、カードの大きさに関係なく全体が同じ比率で拡大・縮小する。
 */
const CARD_DESIGN_WIDTH = 360

/**
 * 一覧カードの起動ボタンは、カードの右端いっぱいを占める縦長の面（左の縁が斜め: ◢■）。
 * 普段は右へ隠し、カードにカーソルを合わせると右からスライドして出す。
 * キーボードでカード内に入ったとき（focus-within）も出す。マウスの無い環境（hover: none）では常に出す。
 * 「動きを減らす」設定では移動せずフェードだけ。group-hover / group-focus-within の方が詳細度が高いので、
 * 隠す指定より必ず優先される。
 */
const LAUNCH_REVEAL_CLASS = [
  'transition-[opacity,translate] duration-200 ease-out',
  '[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
  'motion-safe:[@media(hover:hover)]:translate-x-full',
  'group-hover:translate-x-0 group-focus-within:translate-x-0',
].join(' ')

type CardStatus = 'idle' | 'creating' | 'preparing' | 'running'

/**
 * 状態は「色 + 文言 + 形（点の動き）」で伝える。色だけに頼らない。
 * 動きは prefers-reduced-motion で止める。
 */
function useCardStatus(instanceId: string): CardStatus {
  const creating = useInstanceCreateStore((s) => Boolean(s.creatingIds[instanceId]))
  const state = useLaunchStore((s) => s.byProfileId[instanceId]?.state ?? 'idle')
  if (creating) return 'creating'
  if (state === 'preparing' || state === 'launching') return 'preparing'
  if (state === 'running') return 'running'
  return 'idle'
}

/**
 * カードの幅から倍率を出し、`--card-scale` として要素に直接書く（React の再描画はしない）。
 * 中身はこの倍率の `zoom` で描くので、文字・余白・ボタンが背景と同じ比率で伸縮する。
 */
function useCardScaleRef() {
  const observerRef = useRef<ResizeObserver | null>(null)
  return useCallback((el: HTMLDivElement | null) => {
    observerRef.current?.disconnect()
    observerRef.current = null
    if (!el) return
    const apply = (width: number) => {
      if (width > 0) el.style.setProperty('--card-scale', String(width / CARD_DESIGN_WIDTH))
    }
    apply(getLocalRect(el).width)
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) apply(entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width)
    })
    observer.observe(el)
    observerRef.current = observer
  }, [])
}

function Chip({ children, onArt = false }: { children: ReactNode; onArt?: boolean }) {
  return (
    <span
      className={[
        'inline-flex min-w-0 items-center gap-1.5 px-2 py-0.5 text-base leading-tight text-[var(--color-text)]',
        // 背景の絵の上ではタグ風（角を少し残した四角 + 細い縁）。面の色はほぼ不透明なので文字はそのまま読める
        onArt
          ? 'rounded-[0.3rem] bg-[color-mix(in_srgb,var(--color-surface)_88%,transparent)] shadow-[0_0_0_1px_rgb(0_0_0/0.08)]'
          : 'rounded-full bg-[var(--color-hover)]',
      ].join(' ')}
    >
      {children}
    </span>
  )
}

export const InstanceCard = memo(function InstanceCard({
  instance,
  variant = 'list',
  density = 'default',
  className = '',
  onContextMenu,
}: Props) {
  const { t } = useTranslation()
  const metaId = useId()
  const status = useCardStatus(instance.id)
  const hasLaunchError = useLaunchStore((s) => s.errorProfileId === instance.id)
  const bannerTint = useBannerTint(instance)
  const iconSrc = useInstanceIconSrc(instance)
  const preset = instance.iconPreset ?? DEFAULT_INSTANCE_ICON_PRESET
  const veil = useArtVeil(
    iconSrc,
    `${instance.id}:${instance.iconFile ?? ''}`,
    preset.backdrop,
    preset.backdropColor,
  )
  const loaderIcons = useModrinthLoaderIcons()
  const scaleRef = useCardScaleRef()
  const hero = variant === 'hero'
  const compact = !hero && density === 'compact'

  const loaderLabel = formatLoaderLabel(instance.loader, t)
  const lastPlayed = formatLastPlayed(instance.lastPlayedAt, t)

  const statusLabel =
    status === 'creating'
      ? t('content.creatingInstance')
      : status === 'preparing'
        ? t('instances.card.preparing')
        : status === 'running'
          ? t('instances.card.running')
          : null

  // 右クリックと、フォーカス中のメニューキー / Shift+F10 は同じ contextmenu イベントで来る
  const handleContextMenu = (e: MouseEvent) => {
    if (!onContextMenu) return
    e.preventDefault()
    e.stopPropagation()
    onContextMenu({ x: e.clientX, y: e.clientY }, instance)
  }

  // 本文（名前 + 補足）/ ボタンの列。ボタンは 2 行をまたいでカードの縦中央に置く。
  // カード全体のクリックは名前リンクの ::after を伸ばして実現（入れ子の対話要素を作らない）
  const content = (
    <>
      {/*
        一覧カードの名前は、右端の起動ボタンの列の下まで使ってカードいっぱいに出す。
        ボタンは普段は右へ隠れているので文字は全部見える。ホバーでボタンが出ると、その分の文字は隠れる
      */}
      <h3
        className={[
          'row-start-1 min-w-0 self-end',
          hero ? 'col-start-2' : 'col-start-2 col-end-4 pr-3',
        ].join(' ')}
      >
        <Link
          to={`/library/${instance.id}`}
          aria-describedby={`${metaId}-chips ${metaId}-status`}
          className={[
            // 一覧カードは名前を 2 行まで折り返す（文字を大きくしても名前が「…」にならないように）
            hero ? 'block truncate' : 'line-clamp-2 break-words',
            'rounded-sm outline-none',
            'after:absolute after:inset-0 after:rounded-[inherit]',
            ART_TEXT_STRONG_CLASS,
            // 日本語は細字だと掠れて見えるので medium。英数字も同じ太さに揃える
            'font-medium',
            hero ? 'text-xl leading-snug' : 'text-2xl leading-tight',
          ].join(' ')}
        >
          {instance.name}
        </Link>
      </h3>

      {/* 名前リンクの補足として読み上げる（バージョン / ローダー、状態 / 最終プレイ）。高さが低いので縦に詰めて積む */}
      <div
        className={[
          'row-start-2 flex min-w-0 flex-col items-start justify-start gap-0.5 self-start overflow-hidden',
          // 一覧はタイトル同様ボタン列まで使い、NeoForge など長いローダー名が「…」にならないようにする
          hero ? 'col-start-2' : 'col-start-2 col-end-4 pr-3',
        ].join(' ')}
      >
        <div
          id={`${metaId}-chips`}
          className="flex max-w-full min-w-0 items-center gap-1 overflow-hidden"
        >
          <Chip onArt={!hero}>
            <span className="shrink-0 font-medium">{instance.minecraftVersion}</span>
            <span className="sr-only">, </span>
            <CardLoaderIcon loader={instance.loader} icons={loaderIcons} />
            <span className="shrink-0 whitespace-nowrap font-medium">{loaderLabel}</span>
          </Chip>
        </div>
        <p
          id={`${metaId}-status`}
          aria-live="polite"
          className={[
            'flex max-w-full min-w-0 items-center gap-1 font-medium leading-snug',
            compact ? 'text-sm' : 'text-base',
            hero ? 'text-[var(--color-text-muted)]' : ART_TEXT_SOFT_CLASS,
          ].join(' ')}
        >
          {statusLabel ? (
            <>
              <span
                aria-hidden
                className={[
                  'size-2 shrink-0 rounded-full',
                  status === 'running'
                    ? 'bg-[var(--color-success)]'
                    : 'bg-[var(--color-accent)] motion-safe:animate-pulse',
                ].join(' ')}
              />
              <span className="truncate text-[var(--color-text)]">{statusLabel}</span>
            </>
          ) : (
            <>
              <IconClock size={15} stroke={1.75} aria-hidden className="shrink-0" />
              <span className="sr-only">{t('instances.lastPlayed')}: </span>
              <span className="truncate">{lastPlayed}</span>
            </>
          )}
        </p>
      </div>

      {/* ヒーローカードの起動ボタン（一覧カードは右端の面として別に置く） */}
      {hero ? (
        <div className="relative z-10 col-start-3 row-span-2 row-start-1 ml-2 mr-3 self-center justify-self-end">
          <InstanceLaunchButton instanceId={instance.id} size="lg" showProgress={false} />
        </div>
      ) : null}
    </>
  )

  return (
    <div
      ref={hero ? undefined : scaleRef}
      onContextMenu={handleContextMenu}
      // ホバー時は、インスタンスの色（背景に合わせた色）を淡くにじませた縁で強調する（カードは大きくしない）
      style={{ '--card-accent': bannerTint ?? 'var(--color-accent)' } as CSSProperties}
      className={[
        'group relative min-w-0 overflow-hidden',
        'rounded-[var(--radius-lg)] border bg-[var(--color-surface)]',
        'border-[color-mix(in_srgb,var(--color-text)_16%,var(--color-border))]',
        'shadow-[0_1px_2px_rgba(0,0,0,0.05)]',
        'transition-[border-color,box-shadow] duration-200 ease-out',
        'hover:border-[color-mix(in_srgb,var(--card-accent)_65%,var(--color-border))]',
        // 外側へ淡い 2px のにじみ + 下側の柔らかい影（一覧側で周りに余白を取ってあるので切れない）
        'hover:shadow-[0_0_0_2px_color-mix(in_srgb,var(--card-accent)_18%,transparent),0_8px_16px_-14px_rgb(0_0_0/0.3)]',
        // キーボードフォーカス: 枠の内側に太いリング（スクロール領域でも欠けない）
        'has-[a:focus-visible]:border-[var(--color-text)] has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-inset has-[a:focus-visible]:ring-[var(--color-text)]',
        hero
          ? 'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 p-5'
          : // 縦横比は bannerStyles の CARD_ASPECT_*。背景はカード全面で、右端フェードはカード幅（cqw）に比例
            `${CARD_ASPECT_CLASS} [container-type:inline-size]`,
        className,
      ].join(' ')}
    >
      {hero ? (
        <>
          <InstanceIcon
            instance={instance}
            size="lg"
            className="col-start-1 row-span-2 row-start-1 self-center"
          />
          {content}
        </>
      ) : (
        <>
          <InstanceBanner instance={instance} veil={veil} />
          {/*
            中身は基準の幅（360px）で組み、カード幅との比を zoom に掛ける。
            左は背景デザイン用の帯（CARD_CONTENT_START）。右端の 7rem は起動ボタンの面で、本文はそこへ食い込まない
          */}
          <div
            className="absolute inset-0 grid content-center items-center gap-y-1"
            style={{
              zoom: 'var(--card-scale, 1)',
              gridTemplateColumns: `${CARD_CONTENT_START} minmax(0, 1fr) 7rem`,
            }}
          >
            {content}
          </div>
          {/*
            起動ボタン: 右端の縦いっぱいの面（幅 7rem = 上のボタン列と同じ）。リンクのオーバーレイより前面に置いて
            クリック・フォーカスできるようにする。起動準備中・実行中・エラーがあるときは状態を見せたいので、隠さず常に出す。
            影は clip-path で切られるので、外側の要素に drop-shadow で付ける。
            will-change で常に別の層にしておく（動くあいだだけ層が分かれると、下の文字の描き方が切り替わってぶれて見える）
          */}
          <div
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-28"
            style={{ zoom: 'var(--card-scale, 1)' }}
          >
            <div
              className={[
                'pointer-events-auto size-full will-change-[opacity,translate] drop-shadow-[-2px_0_3px_rgb(0_0_0/0.22)]',
                status !== 'idle' || hasLaunchError ? '' : LAUNCH_REVEAL_CLASS,
              ].join(' ')}
            >
              <InstanceLaunchButton instanceId={instance.id} size="edge" showProgress={false} />
            </div>
          </div>
        </>
      )}
    </div>
  )
})
