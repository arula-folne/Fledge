import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getFledgeUiScaleRoot, getLocalRect, getLocalViewport } from '../layout/fledgeUiScaleRoot'

const HOVER_DELAY_MS = 280

type Props = {
  label: string
  /** ボタン自体の aria-label（未指定時は説明文を流用） */
  'aria-label'?: string
}

/**
 * テキスト横の i マーク。ホバーまたはクリックで説明を表示する。
 * クリックで固定表示し、外側クリック / Escape / 再クリックで閉じる。
 */
export function InfoHint({ label, 'aria-label': ariaLabel }: Props) {
  const tipId = useId()
  const rootRef = useRef<HTMLSpanElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<number | null>(null)
  const [pinned, setPinned] = useState(false)
  const [hoverOpen, setHoverOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const open = pinned || hoverOpen

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const measure = useCallback(() => {
    const el = btnRef.current
    if (!el) return null
    const rect = getLocalRect(el)
    const vw = getLocalViewport().width
    const tipWidth = Math.min(24 * 16, vw - 16)
    let left = rect.left + rect.width / 2
    left = Math.max(8 + tipWidth / 2, Math.min(left, vw - 8 - tipWidth / 2))
    return { top: rect.top - 8, left }
  }, [])

  const show = useCallback(() => {
    const next = measure()
    if (!next) return
    setPos(next)
  }, [measure])

  const closeHover = useCallback(() => {
    clearTimer()
    setHoverOpen(false)
    if (!pinned) setPos(null)
  }, [clearTimer, pinned])

  const scheduleHover = useCallback(() => {
    if (!label || pinned) return
    clearTimer()
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      show()
      setHoverOpen(true)
    }, HOVER_DELAY_MS)
  }, [clearTimer, label, pinned, show])

  const togglePin = useCallback(() => {
    clearTimer()
    setPinned((current) => {
      const next = !current
      if (next) {
        show()
        setHoverOpen(false)
      } else {
        setPos(null)
      }
      return next
    })
  }, [clearTimer, show])

  useEffect(() => () => clearTimer(), [clearTimer])

  useEffect(() => {
    if (!open) return
    const onScroll = () => {
      // スクロール中は取り残さない（固定表示も閉じる）
      clearTimer()
      setPinned(false)
      setHoverOpen(false)
      setPos(null)
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open, clearTimer])

  useEffect(() => {
    if (!pinned) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (rootRef.current?.contains(target)) return
      if (tipRef.current?.contains(target)) return
      setPinned(false)
      setPos(null)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false)
        setPos(null)
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [pinned])

  if (!label) return null

  return (
    <span
      ref={rootRef}
      className="inline-flex shrink-0 items-center justify-center"
      onPointerEnter={scheduleHover}
      onPointerLeave={closeHover}
    >
      <button
        ref={btnRef}
        type="button"
        aria-label={ariaLabel ?? label}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        className={[
          'inline-flex size-3.5 shrink-0 items-center justify-center rounded-full transition-[background-color,color,transform,box-shadow] duration-200',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]',
          pinned
            ? 'scale-105 bg-[var(--color-accent)] text-[var(--color-on-accent)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_22%,transparent)]'
            : 'bg-[color-mix(in_srgb,var(--color-text)_10%,transparent)] text-[color-mix(in_srgb,var(--color-text)_62%,transparent)] hover:scale-105 hover:bg-[color-mix(in_srgb,var(--color-text)_16%,transparent)] hover:text-[var(--color-text)]',
        ].join(' ')}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          togglePin()
        }}
      >
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          width="10"
          height="10"
          className="block"
          fill="currentColor"
        >
          <circle cx="8" cy="4.2" r="1.15" />
          <rect x="7.15" y="6.6" width="1.7" height="5.6" rx="0.85" />
        </svg>
      </button>
      {open && pos
        ? createPortal(
            <div
              ref={tipRef}
              id={tipId}
              role="tooltip"
              className="pointer-events-none fixed z-[11010] max-w-[24rem] -translate-x-1/2 -translate-y-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--color-text)] shadow-md"
              style={{ top: pos.top, left: pos.left }}
            >
              {label}
            </div>,
            getFledgeUiScaleRoot(),
          )
        : null}
    </span>
  )
}
