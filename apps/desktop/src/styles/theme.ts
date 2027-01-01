import type { Settings } from '@fledge/shared'
import { getSeasonTheme } from './themeSeasons'

type ResolvedMode = 'light' | 'dark' | 'color' | 'oled'

function resolveMode(settings: Settings): ResolvedMode {
  if (settings.themeMode === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return settings.themeMode
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

/** アクセント等の上に載せる文字色（明るい→黒 / 濃い→白） */
export function contrastTextOnColor(color: { r: number; g: number; b: number }): '#1a1a1c' | '#ffffff' {
  // 知覚輝度（YIQ）。WCAG 線形輝度より「明るい／濃い」の体感に近い
  const y = (0.299 * color.r + 0.587 * color.g + 0.114 * color.b) / 255
  return y >= 0.55 ? '#1a1a1c' : '#ffffff'
}

function rgbCss(c: { r: number; g: number; b: number }): string {
  return `rgb(${c.r}, ${c.g}, ${c.b})`
}

function clampByte(n: number): number {
  return Math.min(255, Math.max(0, Math.round(n)))
}

function blendRgb(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number },
  t: number,
): { r: number; g: number; b: number } {
  return {
    r: clampByte(a.r + (b.r - a.r) * t),
    g: clampByte(a.g + (b.g - a.g) * t),
    b: clampByte(a.b + (b.b - a.b) * t),
  }
}

export type ThemeTokens = {
  bg: string
  surface: string
  input: string
  border: string
  text: string
  textMuted: string
  accent: string
  accentSoft: string
  hover: string
  onAccent: string
  scrollbar: string
  zebra: string
  scheme: 'light' | 'dark'
  bodyBg: string
}

/**
 * 標準ライト／ダーク／OLED の実色。
 * - `bg` / `surface`: CSS 変数（パネル等）
 * - `pageBg`: 実際のページ背景（body グラデ上端）。カラープリセットはこの色を使う
 * - ライト／ダークは folne-website（Futuristic Minimalism: #6BC5D9 / #3389B8）に寄せる
 */
export const STANDARD_THEME_COLORS = {
  light: {
    // シアン寄りとホワイト寄りの中間（面は純白）
    bg: { r: 243, g: 247, b: 250 }, // #f3f7fa --color-bg
    pageBg: { r: 247, g: 250, b: 252 }, // #f7fafc body 上端
    pageBgBottom: { r: 238, g: 244, b: 248 }, // #eef4f8
    surface: { r: 255, g: 255, b: 255 }, // #ffffff
    accent: { r: 107, g: 197, b: 217 }, // #6bc5d9
  },
  dark: {
    bg: { r: 22, g: 32, b: 44 }, // #16202c --color-bg
    pageBg: { r: 17, g: 25, b: 35 }, // #111923 body 上端
    pageBgBottom: { r: 12, g: 18, b: 25 }, // #0c1219
    surface: { r: 26, g: 37, b: 51 }, // #1a2533
    accent: { r: 107, g: 197, b: 217 }, // #6bc5d9
  },
  oled: {
    bg: { r: 0, g: 0, b: 0 },
    pageBg: { r: 0, g: 0, b: 0 },
    pageBgBottom: { r: 0, g: 0, b: 0 },
    surface: { r: 18, g: 18, b: 18 }, // #121212
    accent: { r: 142, g: 212, b: 230 }, // #8ed4e6
  },
} as const

function sameThemeRgb(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number },
): boolean {
  return a.r === b.r && a.g === b.g && a.b === b.b
}

/** folne-website 風の放射グラデ＋ベース色（body 背景） */
function folneBodyBg(pageBg: string, pageBgBottom: string, accentGlow: string, spot: string): string {
  return [
    `radial-gradient(ellipse 80% 50% at 50% -8%, ${accentGlow}, transparent 58%)`,
    `radial-gradient(ellipse 70% 40% at 100% 0%, ${spot}, transparent 55%)`,
    `linear-gradient(180deg, ${pageBg} 0%, ${pageBgBottom} 100%)`,
  ].join(', ')
}

function tokensForLight(): ThemeTokens {
  const { bg, pageBg, pageBgBottom, surface, accent } = STANDARD_THEME_COLORS.light
  return {
    bg: rgbCss(bg),
    surface: rgbCss(surface),
    input: '#ffffff',
    border: '#d9e4eb',
    text: '#303b46',
    textMuted: '#5a6876',
    accent: rgbCss(accent),
    accentSoft: '#e5f0f4',
    hover: 'rgba(48, 59, 70, 0.065)',
    onAccent: '#111923',
    scrollbar: '#b2c2ce',
    zebra: '#eef4f8',
    scheme: 'light',
    bodyBg: folneBodyBg(
      rgbCss(pageBg),
      rgbCss(pageBgBottom),
      'rgba(107, 197, 217, 0.14)',
      'rgba(51, 137, 184, 0.045)',
    ),
  }
}

/** folne-website ダーク（#111923 / #1a2533） */
function tokensForDark(): ThemeTokens {
  const { bg, pageBg, pageBgBottom, surface, accent } = STANDARD_THEME_COLORS.dark
  return {
    bg: rgbCss(bg),
    surface: rgbCss(surface),
    input: rgbCss(bg),
    border: '#2c3b4c',
    text: '#eef5f8',
    textMuted: '#b7c7d2',
    accent: rgbCss(accent),
    accentSoft: '#243342',
    hover: 'rgba(220, 234, 240, 0.08)',
    onAccent: '#111923',
    scrollbar: '#1a2533',
    zebra: rgbCss(pageBg),
    scheme: 'dark',
    bodyBg: folneBodyBg(
      rgbCss(pageBg),
      rgbCss(pageBgBottom),
      'rgba(107, 197, 217, 0.1)',
      'rgba(107, 197, 217, 0.05)',
    ),
  }
}

function tokensForOled(): ThemeTokens {
  const { bg, surface, accent } = STANDARD_THEME_COLORS.oled
  return {
    bg: rgbCss(bg),
    surface: rgbCss(surface),
    input: '#050505',
    border: '#2a2a2a',
    text: '#f5f5f5',
    textMuted: '#a3a3a3',
    accent: rgbCss(accent),
    accentSoft: '#161616',
    hover: 'rgba(255, 255, 255, 0.08)',
    onAccent: '#000000',
    scrollbar: '#333333',
    zebra: '#0a0a0a',
    scheme: 'dark',
    bodyBg: rgbCss(bg),
  }
}

/**
 * 色テーマ。
 * 標準ライト／ダーク／OLED と同じ base+accent なら、実テーマトークンをそのまま使う
 * （pageBg 由来のカラー導出だと背景が一段暗く見えるため）。
 * それ以外は選んだ RGB をそのまま使い、面の階層だけ白／黒でわずかに上げ下げする。
 */
function tokensForColor(
  base: { r: number; g: number; b: number },
  accentIn: { r: number; g: number; b: number },
): ThemeTokens {
  const light = STANDARD_THEME_COLORS.light
  const dark = STANDARD_THEME_COLORS.dark
  const oled = STANDARD_THEME_COLORS.oled
  if (
    sameThemeRgb(accentIn, light.accent) &&
    (sameThemeRgb(base, light.pageBg) ||
      sameThemeRgb(base, light.bg) ||
      sameThemeRgb(base, { r: 255, g: 255, b: 255 }))
  ) {
    return tokensForLight()
  }
  if (
    sameThemeRgb(accentIn, dark.accent) &&
    (sameThemeRgb(base, dark.pageBg) || sameThemeRgb(base, dark.bg))
  ) {
    return tokensForDark()
  }
  if (sameThemeRgb(accentIn, oled.accent) && sameThemeRgb(base, oled.pageBg)) {
    return tokensForOled()
  }

  const darkFg = relativeLuminance(base.r, base.g, base.b) < 0.42
  const white = { r: 255, g: 255, b: 255 }
  const black = { r: 0, g: 0, b: 0 }
  const onAccent = contrastTextOnColor(accentIn)
  const onBase = contrastTextOnColor(base)
  const textRgb = onBase === '#ffffff' ? white : { r: 26, g: 26, b: 28 }
  const textMuted = blendRgb(textRgb, base, 0.4)

  if (darkFg) {
    const surface = blendRgb(base, white, 0.1)
    const input = blendRgb(base, black, 0.12)
    const border = blendRgb(base, white, 0.18)
    const soft = blendRgb(base, accentIn, 0.28)
    const zebra = blendRgb(base, white, 0.06)
    const scroll = blendRgb(base, black, 0.2)
    const bodyTop = blendRgb(base, white, 0.05)
    const bodyBot = blendRgb(base, black, 0.1)
    return {
      bg: rgbCss(base),
      surface: rgbCss(surface),
      input: rgbCss(input),
      border: rgbCss(border),
      text: onBase,
      textMuted: rgbCss(textMuted),
      accent: rgbCss(accentIn),
      accentSoft: rgbCss(soft),
      hover: 'rgba(255, 255, 255, 0.1)',
      onAccent,
      scrollbar: rgbCss(scroll),
      zebra: rgbCss(zebra),
      scheme: 'dark',
      bodyBg: `linear-gradient(180deg, ${rgbCss(bodyTop)} 0%, ${rgbCss(bodyBot)} 100%)`,
    }
  }

  const surface = blendRgb(base, white, 0.28)
  const input = blendRgb(base, white, 0.4)
  const border = blendRgb(base, black, 0.12)
  const soft = blendRgb(base, accentIn, 0.18)
  const zebra = blendRgb(base, black, 0.04)
  const scroll = blendRgb(base, black, 0.18)
  const bodyTop = blendRgb(base, white, 0.12)
  const bodyBot = blendRgb(base, black, 0.04)
  return {
    bg: rgbCss(base),
    surface: rgbCss(surface),
    input: rgbCss(input),
    border: rgbCss(border),
    text: onBase,
    textMuted: rgbCss(textMuted),
    accent: rgbCss(accentIn),
    accentSoft: rgbCss(soft),
    hover: 'rgba(0, 0, 0, 0.07)',
    onAccent,
    scrollbar: rgbCss(scroll),
    zebra: rgbCss(zebra),
    scheme: 'light',
    bodyBg: `linear-gradient(180deg, ${rgbCss(bodyTop)} 0%, ${rgbCss(bodyBot)} 100%)`,
  }
}

export function applyTokens(tokens: ThemeTokens): void {
  const root = document.documentElement
  root.style.setProperty('--color-bg', tokens.bg)
  root.style.setProperty('--color-surface', tokens.surface)
  root.style.setProperty('--color-input', tokens.input)
  root.style.setProperty('--color-border', tokens.border)
  root.style.setProperty('--color-text', tokens.text)
  root.style.setProperty('--color-text-muted', tokens.textMuted)
  root.style.setProperty('--color-accent', tokens.accent)
  root.style.setProperty('--color-accent-soft', tokens.accentSoft)
  root.style.setProperty('--color-hover', tokens.hover)
  root.style.setProperty('--color-on-accent', tokens.onAccent)
  // メニュー選択など: アクセントに追従
  root.style.setProperty('--color-selection', tokens.accent)
  root.style.setProperty('--color-on-selection', tokens.onAccent)
  root.style.setProperty(
    '--color-selection-soft',
    `color-mix(in srgb, ${tokens.accent} 28%, transparent)`,
  )
  root.style.setProperty('--color-scrollbar', tokens.scrollbar)
  root.style.setProperty('--color-zebra', tokens.zebra)
  if (tokens.scheme === 'dark') {
    root.style.setProperty(
      '--shadow-soft',
      '0 1px 0 rgba(0, 0, 0, 0.28), 0 10px 24px rgba(0, 0, 0, 0.28)',
    )
    root.style.setProperty(
      '--shadow-card',
      '0 1px 0 rgba(0, 0, 0, 0.32), 0 14px 32px rgba(0, 0, 0, 0.34)',
    )
  } else {
    root.style.setProperty(
      '--shadow-soft',
      '0 1px 0 rgba(17, 25, 35, 0.03), 0 8px 24px rgba(51, 137, 184, 0.06)',
    )
    root.style.setProperty(
      '--shadow-card',
      '0 1px 0 rgba(17, 25, 35, 0.04), 0 12px 32px rgba(51, 137, 184, 0.08)',
    )
  }
  root.style.setProperty('color-scheme', tokens.scheme)
  root.style.color = tokens.text
  document.body.style.background = tokens.bodyBg
  document.body.style.color = tokens.text
}

const DEFAULT_THEME_BASE = { ...STANDARD_THEME_COLORS.light.pageBg }
const DEFAULT_THEME_ACCENT = { ...STANDARD_THEME_COLORS.light.accent }

function resolveThemeColor(
  color: { r: number; g: number; b: number } | null | undefined,
  fallback: { r: number; g: number; b: number },
): { r: number; g: number; b: number } {
  if (!color || typeof color.r !== 'number' || typeof color.g !== 'number' || typeof color.b !== 'number') {
    return { ...fallback }
  }
  return {
    r: Math.min(255, Math.max(0, Math.round(color.r))),
    g: Math.min(255, Math.max(0, Math.round(color.g))),
    b: Math.min(255, Math.max(0, Math.round(color.b))),
  }
}

/**
 * カスタム壁紙用。カラーテーマの幕はかけない（読みやすさはパネル側のガラスに任せる）。
 */
export function customThemeOverlayClass(): string {
  return 'bg-transparent'
}

/** 画像が選ばれているときだけカスタムテーマを実適用する（空の custom はスタンダード見た目） */
export function isCustomThemeInUse(settings: Settings): boolean {
  return settings.themeFamily === 'custom' && Boolean(settings.customThemeImageId)
}

function applyStandardTheme(settings: Settings): void {
  const mode = resolveMode(settings)
  if (mode === 'oled') applyTokens(tokensForOled())
  else if (mode === 'dark') applyTokens(tokensForDark())
  else if (mode === 'color') {
    applyTokens(
      tokensForColor(
        resolveThemeColor(settings.themeColor, DEFAULT_THEME_BASE),
        resolveThemeColor(settings.themeAccentColor, DEFAULT_THEME_ACCENT),
      ),
    )
  } else applyTokens(tokensForLight())
}

/**
 * シーズン／カスタム壁紙上の UI クローム。
 * カラーテーマ（themeColor）は使わず、ライト／ダーク／OLED のみ。
 */
function applyIllustratedChrome(settings: Settings): void {
  const mode = resolveMode(settings)
  if (mode === 'oled') applyTokens(tokensForOled())
  else if (mode === 'dark') applyTokens(tokensForDark())
  else applyTokens(tokensForLight())
}

export function applyTheme(settings: Settings): void {
  const root = document.documentElement
  if (settings.themeFamily === 'season') {
    const season = getSeasonTheme(settings.seasonThemeId)
    if (season) {
      delete root.dataset.themeCustom
      root.dataset.themeSeason = season.id
      root.dataset.themeSeasonTone = resolveSeasonDark(settings) ? 'dark' : 'light'
      // シーズン固有トークンのみ（カラーテーマは適用しない）
      applyTokens(resolveSeasonDark(settings) ? season.dark : season.light)
      return
    }
  }
  delete root.dataset.themeSeason
  delete root.dataset.themeSeasonTone

  if (isCustomThemeInUse(settings)) {
    root.dataset.themeCustom = '1'
    // 壁紙をカラーテーマで上書きしない
    applyIllustratedChrome(settings)
    return
  }
  delete root.dataset.themeCustom

  // custom でも画像なしならスタンダードを出す（themeFamily 自体は custom のまま維持可）
  applyStandardTheme(settings)
}

/** シーズンテーマ用。toneSupport が固定ならそちら優先。それ以外は color→light / oled→dark、system は OS に従う */
export function resolveSeasonDark(settings: Settings): boolean {
  const season = getSeasonTheme(settings.seasonThemeId)
  if (season?.toneSupport === 'light') return false
  if (season?.toneSupport === 'dark') return true
  if (settings.themeMode === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  return settings.themeMode === 'dark' || settings.themeMode === 'oled'
}

type ThemeColor = { r: number; g: number; b: number }

export type ThemeColorPair = {
  base: ThemeColor
  accent: ThemeColor
}

let previewRaf = 0
let previewPending: ThemeColorPair | null = null

function clampThemeColor(color: ThemeColor): ThemeColor {
  return {
    r: Math.min(255, Math.max(0, Math.round(color.r))),
    g: Math.min(255, Math.max(0, Math.round(color.g))),
    b: Math.min(255, Math.max(0, Math.round(color.b))),
  }
}

function clampThemePair(pair: ThemeColorPair): ThemeColorPair {
  return { base: clampThemeColor(pair.base), accent: clampThemeColor(pair.accent) }
}

/** パレット表示用。選んだ RGB をそのまま見せる */
export function themeColorSwatchPreview(color: ThemeColor): string {
  const c = clampThemeColor(color)
  return `rgb(${c.r}, ${c.g}, ${c.b})`
}

function isIllustratedThemeActive(): boolean {
  const root = document.documentElement
  return root.dataset.themeCustom != null || root.dataset.themeSeason != null
}

/** 確定時用。通常のカラーテーマのみ即時反映（シーズン／カスタム中は無視） */
export function applyThemeColor(pair: ThemeColorPair): void {
  cancelThemeColorPreview()
  if (isIllustratedThemeActive()) return
  const next = clampThemePair(pair)
  applyTokens(tokensForColor(next.base, next.accent))
}

/**
 * ドラッグ中プレビュー用。通常のカラーテーマのみ。
 */
export function scheduleThemeColorPreview(pair: ThemeColorPair): void {
  previewPending = clampThemePair(pair)
  if (previewRaf) return
  previewRaf = requestAnimationFrame(() => {
    previewRaf = 0
    const next = previewPending
    previewPending = null
    if (!next) return
    if (isIllustratedThemeActive()) return
    applyTokens(tokensForColor(next.base, next.accent))
  })
}

export function cancelThemeColorPreview(): void {
  if (previewRaf) {
    cancelAnimationFrame(previewRaf)
    previewRaf = 0
  }
  previewPending = null
}

/** ライト／ダーク／OLED 切替時のカラーモード初期値（実際のページ背景色） */
export function defaultThemeColorsForMode(from: Settings['themeMode']): ThemeColorPair {
  const resolved =
    from === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : from
  if (resolved === 'oled') {
    return {
      base: { ...STANDARD_THEME_COLORS.oled.pageBg },
      accent: { ...STANDARD_THEME_COLORS.oled.accent },
    }
  }
  if (resolved === 'dark') {
    return {
      base: { ...STANDARD_THEME_COLORS.dark.pageBg },
      accent: { ...STANDARD_THEME_COLORS.dark.accent },
    }
  }
  return {
    base: { ...STANDARD_THEME_COLORS.light.pageBg },
    accent: { ...STANDARD_THEME_COLORS.light.accent },
  }
}
