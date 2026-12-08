import { useMemo, useSyncExternalStore } from 'react'
import { parseHexColor, type Rgb } from './contrast'

const SURFACE_FALLBACK: Rgb = { r: 248, g: 246, b: 242 }
const TEXT_FALLBACK: Rgb = { r: 44, g: 42, b: 39 }

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style', 'class', 'data-theme-custom', 'data-theme-season'],
  })
  return () => observer.disconnect()
}

/** テーマ変更（root の style 属性）が変わるたびに値が変わる、安定した文字列スナップショット */
function getSnapshot(): string {
  return document.documentElement.getAttribute('style') ?? ''
}

function getServerSnapshot(): string {
  return ''
}

/** `var(--color-surface)` 等を実際の RGB に解決する（color-mix などもブラウザに計算させる） */
function resolveCssColor(value: string): Rgb | null {
  const probe = document.createElement('span')
  probe.style.color = value
  probe.style.display = 'none'
  document.body.appendChild(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()
  const rgb = computed.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/)
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) }
  // color-mix の結果は `color(srgb 0.1 0.2 0.3)` で返ることがある
  const srgb = computed.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/)
  if (srgb) {
    const to255 = (v: string) => Math.round(Math.min(1, Math.max(0, Number(v))) * 255)
    return { r: to255(srgb[1]!), g: to255(srgb[2]!), b: to255(srgb[3]!) }
  }
  return parseHexColor(computed)
}

/** 現在のテーマの色（CSS の値）を RGB で。テーマが切り替わると再描画される */
function useThemeRgb(cssValue: string, fallback: Rgb): Rgb {
  const key = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  return useMemo(() => {
    void key
    if (typeof document === 'undefined') return fallback
    return resolveCssColor(cssValue) ?? fallback
  }, [key, cssValue, fallback])
}

/**
 * 現在のテーマのカード面の色。背景無しのアイコンが面に埋もれないよう、
 * コントラスト調整の基準に使う。
 */
export function useSurfaceRgb(): Rgb {
  return useThemeRgb('var(--color-surface)', SURFACE_FALLBACK)
}

/** 現在のテーマの本文の文字色 */
export function useTextRgb(): Rgb {
  return useThemeRgb('var(--color-text)', TEXT_FALLBACK)
}
