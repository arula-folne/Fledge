import type { CSSProperties } from 'react'

const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`

/**
 * 背景を文字の後ろまで敷き、右端 `width` の部品だけで曲線状に薄れさせるマスク。
 * 左側は不透明な 1 枚、右端は曲線の SVG を 1 枚（2 枚を並べる）。
 * 端の部品の縦横比が固定なので、箱の幅が変わっても曲線は歪まない。
 */
function fadeEndMask(svg: string, width: string): CSSProperties {
  return {
    maskImage: `linear-gradient(#000, #000), ${svgUrl(svg)}`,
    // 2 枚の境目に端数の隙間ができると縦の線が見えるので、不透明な側を 1px 重ねる
    maskSize: `calc(100% - ${width} + 1px) 100%, ${width} 100%`,
    maskPosition: 'left top, right top',
    maskRepeat: 'no-repeat, no-repeat',
  }
}

/**
 * カードの縦横比（幅 ÷ 高さ）。
 * Tailwind の `CARD_ASPECT_CLASS` と必ず一致させる。
 */
export const CARD_ASPECT_RATIO = 3

/** Tailwind 用。`CARD_ASPECT_RATIO` と必ず一致させる */
export const CARD_ASPECT_CLASS = 'aspect-[3/1]'

/**
 * カード右端の曲線フェード（幅 22cqw × カードの高さ。3:1 なので高さは 33.3cqw、縦横比 66:100）。
 * 上が短く、下が長い。起動ボタンはこの薄れる部分に載る（ボタンは自前の塗りを持つ）。
 */
const CARD_FADE_END_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 66 100" preserveAspectRatio="none">' +
  '<defs><filter id="f" x="-50%" y="-20%" width="200%" height="140%"><feGaussianBlur stdDeviation="4"/></filter></defs>' +
  '<path fill="#000" filter="url(#f)" d="M-40 -40 L10 -40 L10 0 Q28 70 58 100 L58 140 L-40 140 Z"/>' +
  '</svg>'

/** カード背景が薄れる幅。カード（`container-type: inline-size`）の幅に比例する */
export const CARD_FADE_WIDTH = '22cqw'

export const CARD_BANNER_FADE_STYLE = fadeEndMask(CARD_FADE_END_SVG, CARD_FADE_WIDTH)

/** カード背景の箱（カード全面）。中のアイコンは箱の幅・短辺に比例させる */
export const CARD_BANNER_BOX_CLASS =
  'pointer-events-none absolute inset-0 overflow-hidden [container-type:size]'

/** カード背景のアイコン位置と大きさ（左端から 6.5cqw、短辺の 40%） */
export const CARD_GLYPH_CLASS = 'left-[6.5cqw] size-[40cqmin]'

/**
 * 本文列の左端（背景だけの帯の幅）。大きいほど背景デザインが見える。
 * グリッド・膜の `CARD_VEIL_TEXT_AT` と揃える。
 */
export const CARD_CONTENT_START = '32%'

/** カードの膜が文字に必要な濃さに届く位置（本文列の左端の少し手前） */
export const CARD_VEIL_TEXT_AT = '30%'

/** カードの膜が完全に面の色になる位置（右端フェードの始まり = ボタン列の左端） */
export const CARD_VEIL_CLEAR_AT = '78%'

/**
 * 詳細画面ヘッダー右端の曲線フェード（幅は高さの 1.2 倍、基準は 6rem × 5rem）。
 * 背景は文字の後ろまで敷き、文字が終わった先のこの帯だけで薄れさせる。上が短く、下が長い。
 */
const HEADER_FADE_END_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 80" preserveAspectRatio="none">' +
  '<defs><filter id="f" x="-50%" y="-20%" width="200%" height="140%"><feGaussianBlur stdDeviation="5"/></filter></defs>' +
  '<path fill="#000" filter="url(#f)" d="M-60 -40 L14 -40 L14 0 Q40 56 84 80 L84 120 L-60 120 Z"/>' +
  '</svg>'

export const HEADER_BANNER_FADE_STYLE = fadeEndMask(
  HEADER_FADE_END_SVG,
  'var(--detail-header-fade, 6rem)',
)

/** ヘッダーの膜が文字に必要な濃さに届く位置。ここより左（戻るボタン・アイコン）は絵をそのまま見せる */
export const HEADER_VEIL_TEXT_AT = 'var(--detail-header-veil-text, 7.25rem)'

/** ヘッダーの膜が完全に面の色になる位置（右端フェードの始まり） */
export const HEADER_VEIL_CLEAR_AT = 'calc(100% - var(--detail-header-fade, 6rem))'
