import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { IconRestore } from '@tabler/icons-react'
import { MAX_INSTANCE_ICON_BYTES } from '@fledge/shared'
import { CARD_ASPECT_RATIO } from './bannerStyles'

/** カードの背景と同じ縦横比（幅 ÷ 高さ） */
const CARD_ASPECT = CARD_ASPECT_RATIO
/** 書き出す絵の最大の横幅（これ以上は縮める） */
const OUTPUT_MAX_WIDTH = 1200
/** 拡大率の上限（1 = 枠が画像に収まる最大の大きさ） */
const MAX_ZOOM = 5
/** ホイール 1 目盛り（deltaY 100 前後）あたりの拡大の変化の強さ */
const WHEEL_SENSITIVITY = 0.002
/** 画像の周りの余白（px）。枠が画像の端にあるときも角のつまみが欠けないようにする */
const STAGE_PADDING = 12

export type ImageSize = { w: number; h: number }

/** 切り出す範囲（元の画像の px）。高さは常に幅 ÷ CARD_ASPECT */
export type CropRect = { x: number; y: number; w: number }

export type CroppedImage = {
  bytes: number[]
  /** 保存名の元（拡張子は書き出した形式に合わせてある） */
  fileName: string
  previewUrl: string
}

type Corner = 'nw' | 'ne' | 'sw' | 'se'

type Drag =
  | { kind: 'move'; pointerId: number; startX: number; startY: number; rect: CropRect }
  | { kind: 'resize'; pointerId: number; corner: Corner; rect: CropRect }

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function baseName(name: string) {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  return stem || 'image'
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image load failed'))
    img.src = src
  })
}

/** 枠が画像に収まる最大の幅 */
function maxCropWidth(natural: ImageSize) {
  return Math.min(natural.w, natural.h * CARD_ASPECT)
}

/** 最初の範囲: 画像に収まる最大の大きさで中央 */
export function initialCropRect(natural: ImageSize): CropRect {
  const w = maxCropWidth(natural)
  return { w, x: (natural.w - w) / 2, y: (natural.h - w / CARD_ASPECT) / 2 }
}

/** 範囲が画像全体と（1px 未満の差で）同じか。同じなら切り出さずに元のファイルを使える */
export function isFullCrop(rect: CropRect, natural: ImageSize) {
  return (
    rect.x < 1 &&
    rect.y < 1 &&
    Math.abs(rect.w - natural.w) < 1 &&
    Math.abs(rect.w / CARD_ASPECT - natural.h) < 1
  )
}

/** 枠を画像の内側・大きさの範囲に収める */
function fitRect(rect: CropRect, natural: ImageSize): CropRect {
  const maxW = maxCropWidth(natural)
  const w = clamp(rect.w, maxW / MAX_ZOOM, maxW)
  return {
    w,
    x: clamp(rect.x, 0, natural.w - w),
    y: clamp(rect.y, 0, natural.h - w / CARD_ASPECT),
  }
}

/** 中心を保ったまま枠の幅を変える */
function resizeAroundCenter(rect: CropRect, w: number, natural: ImageSize): CropRect {
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.w / CARD_ASPECT / 2
  return fitRect({ w, x: cx - w / 2, y: cy - w / CARD_ASPECT / 2 }, natural)
}

/** 角をつかんで大きさを変える（反対側の角は動かさない） */
function resizeFromCorner(
  start: CropRect,
  corner: Corner,
  px: number,
  py: number,
  natural: ImageSize,
): CropRect {
  const growsLeft = corner === 'nw' || corner === 'sw'
  const growsUp = corner === 'nw' || corner === 'ne'
  const ax = growsLeft ? start.x + start.w : start.x
  const ay = growsUp ? start.y + start.w / CARD_ASPECT : start.y
  const roomW = growsLeft ? ax : natural.w - ax
  const roomH = growsUp ? ay : natural.h - ay
  const maxW = Math.min(roomW, roomH * CARD_ASPECT)
  const minW = Math.min(maxCropWidth(natural) / MAX_ZOOM, maxW)
  const wanted = Math.max(
    growsLeft ? ax - px : px - ax,
    (growsUp ? ay - py : py - ay) * CARD_ASPECT,
  )
  const w = clamp(wanted, minW, maxW)
  return { w, x: growsLeft ? ax - w : ax, y: growsUp ? ay - w / CARD_ASPECT : ay }
}

/**
 * 範囲を切り出して書き出す。WebP（使えなければ PNG）で、上限のサイズに収まるまで画質を下げる。
 */
export async function cropToCardImage(
  src: string,
  rect: CropRect,
  fileName: string,
): Promise<CroppedImage> {
  const img = await loadImage(src)
  const outW = Math.max(1, Math.min(OUTPUT_MAX_WIDTH, Math.round(rect.w)))
  const outH = Math.max(1, Math.round(outW / CARD_ASPECT))
  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no 2d context')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.w / CARD_ASPECT, 0, 0, outW, outH)

  let blob: Blob | null = null
  let ext = 'webp'
  for (const quality of [0.92, 0.8, 0.65, 0.5]) {
    const next = await canvasToBlob(canvas, 'image/webp', quality)
    if (next && next.type === 'image/webp') {
      blob = next
      if (next.size <= MAX_INSTANCE_ICON_BYTES) break
    } else {
      blob = null
      break
    }
  }
  if (!blob) {
    // WebP を書き出せない環境（PNG は可逆なので画質の調整は無い）
    blob = await canvasToBlob(canvas, 'image/png')
    ext = 'png'
  }
  if (!blob || blob.size > MAX_INSTANCE_ICON_BYTES) throw new Error('encode failed')

  return {
    bytes: Array.from(new Uint8Array(await blob.arrayBuffer())),
    fileName: `${baseName(fileName)}.${ext}`,
    previewUrl: URL.createObjectURL(blob),
  }
}

const CORNERS: Array<{ id: Corner; className: string }> = [
  { id: 'nw', className: '-left-2 -top-2 cursor-nwse-resize' },
  { id: 'ne', className: '-right-2 -top-2 cursor-nesw-resize' },
  { id: 'sw', className: '-bottom-2 -left-2 cursor-nesw-resize' },
  { id: 'se', className: '-bottom-2 -right-2 cursor-nwse-resize' },
]

type Props = {
  src: string
  natural: ImageSize
  rect: CropRect
  onChange: (next: CropRect) => void
  disabled?: boolean
}

/**
 * 画像全体を出し、カードに使う範囲を明るい枠で示す（外側は暗くする）。
 * 枠はドラッグで移動、角・スライダー・ホイールで大きさを変える。枠の外を押すとそこへ枠を移す。
 * 置き場所の残りの高さいっぱいまで広がる（親は高さの決まった縦並びにする）。
 */
export function ImageCropEditor({ src, natural, rect, onChange, disabled = false }: Props) {
  const { t } = useTranslation()
  const boxRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const [box, setBox] = useState<ImageSize>({ w: 0, h: 0 })

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const read = () =>
      setBox({
        w: Math.max(0, el.clientWidth - STAGE_PADDING * 2),
        h: Math.max(0, el.clientHeight - STAGE_PADDING * 2),
      })
    read()
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const display = box.w > 0 && box.h > 0 ? Math.min(box.w / natural.w, box.h / natural.h) : 0
  const maxW = maxCropWidth(natural)
  const zoom = rect.w > 0 ? maxW / rect.w : 1
  const cropH = rect.w / CARD_ASPECT

  const setZoom = (nextZoom: number) => {
    onChange(resizeAroundCenter(rect, maxW / clamp(nextZoom, 1, MAX_ZOOM), natural))
  }

  // ホイールで大きさを変える（周りのスクロールは止めたいので passive にしない）
  const wheelRef = useRef<(e: WheelEvent) => void>(() => {})
  useEffect(() => {
    wheelRef.current = (e) => {
      e.preventDefault()
      if (!disabled) setZoom(zoom * Math.exp(-e.deltaY * WHEEL_SENSITIVITY))
    }
  })
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => wheelRef.current(e)
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [display])

  /** 画面上の位置 → 元の画像の px */
  const toNatural = (clientX: number, clientY: number) => {
    const stage = stageRef.current?.getBoundingClientRect()
    if (!stage || stage.width <= 0) return { x: 0, y: 0, perPx: 1 }
    const perPx = natural.w / stage.width
    return { x: (clientX - stage.left) * perPx, y: (clientY - stage.top) * perPx, perPx }
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return
    const corner = (e.target as HTMLElement).closest<HTMLElement>('[data-corner]')?.dataset
      .corner as Corner | undefined
    e.currentTarget.setPointerCapture(e.pointerId)
    if (corner) {
      dragRef.current = { kind: 'resize', pointerId: e.pointerId, corner, rect }
      return
    }
    const p = toNatural(e.clientX, e.clientY)
    const inside = p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + cropH
    const start = inside
      ? rect
      : fitRect({ w: rect.w, x: p.x - rect.w / 2, y: p.y - cropH / 2 }, natural)
    if (!inside) onChange(start)
    dragRef.current = {
      kind: 'move',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      rect: start,
    }
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    if (drag.kind === 'move') {
      const { perPx } = toNatural(e.clientX, e.clientY)
      onChange(
        fitRect(
          {
            w: drag.rect.w,
            x: drag.rect.x + (e.clientX - drag.startX) * perPx,
            y: drag.rect.y + (e.clientY - drag.startY) * perPx,
          },
          natural,
        ),
      )
    } else {
      const p = toNatural(e.clientX, e.clientY)
      onChange(resizeFromCorner(drag.rect, drag.corner, p.x, p.y, natural))
    }
  }

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null
  }

  // 枠にフォーカスがあるとき: 矢印で移動（Shift で大きく）、+ / - で大きさ
  const onFrameKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const step = (e.shiftKey ? 0.1 : 0.02) * rect.w
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const move = moves[e.key]
    if (move) {
      e.preventDefault()
      onChange(fitRect({ w: rect.w, x: rect.x + move[0], y: rect.y + move[1] }, natural))
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault()
      setZoom(zoom * 1.1)
    } else if (e.key === '-') {
      e.preventDefault()
      setZoom(zoom / 1.1)
    }
  }

  const frameStyle = {
    left: rect.x * display,
    top: rect.y * display,
    width: rect.w * display,
    height: cropH * display,
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div
        ref={boxRef}
        className="relative flex min-h-40 flex-1 items-center justify-center overflow-hidden rounded-[var(--radius-md)] bg-[color-mix(in_srgb,var(--color-text)_8%,transparent)]"
        style={{ padding: STAGE_PADDING }}
      >
        {display > 0 ? (
          <div
            ref={stageRef}
            className="relative shrink-0 touch-none select-none"
            style={{ width: natural.w * display, height: natural.h * display }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {/* 絵と、枠の外を暗くする影（影は絵の外へはみ出さないよう切る） */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <img src={src} alt="" draggable={false} className="size-full max-w-none" />
              <div className="absolute shadow-[0_0_0_9999px_rgb(0_0_0/0.58)]" style={frameStyle} />
            </div>
            {/* 枠と角のつまみ（つまみは絵の端でも欠けないよう、切らない層に置く） */}
            <div
              role="group"
              tabIndex={disabled ? -1 : 0}
              aria-label={t('instances.iconImage.range')}
              onKeyDown={onFrameKeyDown}
              className="absolute cursor-move outline-none ring-2 ring-inset ring-white focus-visible:ring-[3px] focus-visible:ring-[var(--color-selection)]"
              style={frameStyle}
            >
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,transparent_33.2%,rgb(255_255_255/0.4)_33.2%,rgb(255_255_255/0.4)_33.5%,transparent_33.5%,transparent_66.5%,rgb(255_255_255/0.4)_66.5%,rgb(255_255_255/0.4)_66.8%,transparent_66.8%)]"
              />
              {CORNERS.map((corner) => (
                <span
                  key={corner.id}
                  data-corner={corner.id}
                  aria-hidden
                  className={[
                    'absolute grid size-4 place-items-center',
                    // 見た目より広い当たり判定
                    "before:absolute before:-inset-1.5 before:content-['']",
                    corner.className,
                  ].join(' ')}
                >
                  <span className="size-3.5 rounded-full border-2 border-white bg-[var(--color-accent)] shadow-[0_0_0_1px_rgb(0_0_0/0.35)]" />
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <div className="flex items-center gap-3 text-sm text-[var(--color-text-muted)]">
        <label className="flex min-w-0 flex-1 items-center gap-3">
          <span className="shrink-0">{t('instances.iconCrop.zoom')}</span>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            disabled={disabled}
            className="min-w-0 flex-1 accent-[var(--color-accent)]"
            onChange={(e) => setZoom(Number(e.currentTarget.value))}
          />
        </label>
        <button
          type="button"
          disabled={disabled}
          className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-1 text-xs outline-none transition-colors hover:bg-[color-mix(in_srgb,var(--color-text)_8%,transparent)] hover:text-[var(--color-text)] focus-visible:ring-2 focus-visible:ring-[var(--color-text)] disabled:opacity-50"
          onClick={() => onChange(initialCropRect(natural))}
        >
          <IconRestore size={14} stroke={1.75} aria-hidden />
          {t('instances.iconImage.reset')}
        </button>
      </div>
      <p className="text-xs leading-relaxed text-[var(--color-text-muted)]">
        {t('instances.iconCrop.hint')}
      </p>
    </div>
  )
}
