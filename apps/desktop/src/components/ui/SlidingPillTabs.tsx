import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'

export type SlidingPillTabItem = {
  id: string
  label: ReactNode
  /** 非選択時のラベル色（アイコン色など） */
  inactiveClassName?: string
  /** 選択中のスライド面の背景色など */
  activePillClassName?: string
  /** 選択中の文字色（既定: on-selection） */
  activeTextClassName?: string
  ariaLabel?: string
}

type Props = {
  items: SlidingPillTabItem[]
  activeId: string
  onChange: (id: string) => void
  onPrefetch?: (id: string) => void
  /** sm: インスタンス詳細 / コンテンツフィルター、md: 検索タブ、lg: 設定のテーマ系統 */
  size?: 'sm' | 'md' | 'lg'
  /**
   * 項目全体を囲む加工フレーム（カプセル）。
   * 既定 true（インスタンス詳細・コンテンツ検索など）。
   */
  framed?: boolean
  /**
   * ホイール操作。
   * navigate: タブ切替／横スクロール（検索カテゴリ向け、既定）
   * passthrough: 何もしない（設定の on/off 行など縦スクロール中に置く場合）
   */
  wheelBehavior?: 'navigate' | 'passthrough'
  className?: string
  'aria-label'?: string
}

/** Modrinth 風のカプセル枠（縁＋面） */
export const PILL_GROUP_FRAME_CLASS =
  'rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[inset_0_1px_0_color-mix(in_srgb,white_8%,transparent)]'

type PillRect = { left: number; top: number; width: number; height: number }

/**
 * 選択中のタブ下をピルがスライドするセグメントコントロール。
 * 外側・選択面ともカプセルで、中身は縦横とも中央揃え。
 */
export function SlidingPillTabs({
  items,
  activeId,
  onChange,
  onPrefetch,
  size = 'sm',
  framed = true,
  wheelBehavior = 'navigate',
  className = '',
  'aria-label': ariaLabel,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null)
  const btnRefs = useRef(new Map<string, HTMLButtonElement>())
  const wheelAccRef = useRef(0)
  const activeIdRef = useRef(activeId)
  const itemsRef = useRef(items)
  const onChangeRef = useRef(onChange)
  activeIdRef.current = activeId
  itemsRef.current = items
  onChangeRef.current = onChange
  const [pill, setPill] = useState<PillRect | null>(null)
  const [ready, setReady] = useState(false)

  const setBtnRef = useCallback((id: string, el: HTMLButtonElement | null) => {
    if (el) btnRefs.current.set(id, el)
    else btnRefs.current.delete(id)
  }, [])

  const measure = useCallback(() => {
    const list = listRef.current
    const btn = btnRefs.current.get(activeId)
    if (!list || !btn) {
      setPill(null)
      return
    }
    // border 付きフレームでは getBoundingClientRect 差分だと clientLeft/Top 分ずれる。
    setPill({
      left: btn.offsetLeft,
      top: btn.offsetTop,
      width: btn.offsetWidth,
      height: btn.offsetHeight,
    })
  }, [activeId])

  useLayoutEffect(() => {
    measure()
    const frame = requestAnimationFrame(() => {
      measure()
      setReady(true)
    })
    const list = listRef.current
    if (!list) return () => cancelAnimationFrame(frame)

    const ro = new ResizeObserver(() => measure())
    ro.observe(list)
    for (const el of btnRefs.current.values()) ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measure, items])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const ids = items.map((item) => item.id)
    const index = ids.indexOf(activeId)
    if (index < 0) return
    const next =
      e.key === 'ArrowRight'
        ? ids[(index + 1) % ids.length]!
        : ids[(index - 1 + ids.length) % ids.length]!
    onChange(next)
    btnRefs.current.get(next)?.focus()
  }

  // React の onWheel は passive になり縦スクロールを止められないことがあるため、native + passive:false
  useEffect(() => {
    if (wheelBehavior === 'passthrough') return
    const el = listRef.current
    if (!el) return

    const onWheel = (e: WheelEvent) => {
      const tabs = itemsRef.current
      if (tabs.length < 2) return

      const delta =
        Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
      if (delta === 0) return

      // タブ上では縦スクロールを完全に止めて横操作だけにする
      e.preventDefault()
      e.stopPropagation()

      const canScroll = el.scrollWidth > el.clientWidth + 1
      if (canScroll) {
        el.scrollLeft += delta
        return
      }

      wheelAccRef.current += delta
      const threshold = 36
      if (Math.abs(wheelAccRef.current) < threshold) return
      const dir = wheelAccRef.current > 0 ? 1 : -1
      wheelAccRef.current = 0

      const ids = tabs.map((item) => item.id)
      const active = activeIdRef.current
      const index = ids.indexOf(active)
      const current = index < 0 ? 0 : index
      const nextIndex = Math.max(0, Math.min(ids.length - 1, current + dir))
      const next = ids[nextIndex]
      if (!next || next === active) return
      onChangeRef.current(next)
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [wheelBehavior])

  // 固定高さ + leading-none で行ボックス下寄りを防ぐ（少し余白を持たせる）
  const sizeClass =
    size === 'lg'
      ? 'h-11 px-5 text-[15px]'
      : size === 'md'
        ? 'h-9 px-3.5 text-sm'
        : 'h-8 px-3 text-xs'
  const activeItem = items.find((item) => item.id === activeId)

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={[
        // overflow は狭い幅でタブがはみ出すとき用。スクロールバー自体は出さない（folne の単一カテゴリ枠で特に目立つ）
        'relative inline-flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden',
        framed ? PILL_GROUP_FRAME_CLASS : '',
        className,
      ].join(' ')}
    >
      {pill ? (
        <div
          aria-hidden
          className={[
            'pointer-events-none absolute left-0 top-0 rounded-full',
            activeItem?.activePillClassName ?? 'bg-[var(--color-selection)]',
            ready
              ? 'transition-[transform,width,height,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none'
              : '',
          ].join(' ')}
          style={{
            width: pill.width,
            height: pill.height,
            transform: `translate3d(${pill.left}px, ${pill.top}px, 0)`,
          }}
        />
      ) : null}
      {items.map((item) => {
        const selected = item.id === activeId
        return (
          <button
            key={item.id}
            ref={(el) => setBtnRef(item.id, el)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={item.ariaLabel}
            tabIndex={selected ? 0 : -1}
            onMouseEnter={() => onPrefetch?.(item.id)}
            onFocus={() => onPrefetch?.(item.id)}
            onClick={() => {
              if (!selected) onChange(item.id)
            }}
            className={[
              'relative z-[1] inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full font-medium leading-none transition-colors',
              '[&_svg]:block [&_svg]:shrink-0',
              '[&_span]:inline-flex [&_span]:items-center [&_span]:gap-1 [&_span]:leading-none',
              sizeClass,
              selected
                ? (item.activeTextClassName ?? 'text-[var(--color-on-selection)]')
                : [
                    'text-[var(--color-text-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]',
                    item.inactiveClassName ?? '',
                  ].join(' '),
            ].join(' ')}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}
