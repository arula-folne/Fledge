import { useMemo } from 'react'
import { normalizeInstanceBackdrop } from '@fledge/shared'
import { blendOver, parseHexColor, surfaceVeilAlpha, type Rgb } from '../../utils/contrast'
import { useImageAnalysis } from '../../utils/imageColor'
import { useSurfaceRgb, useTextRgb } from '../../utils/surfaceColor'
import { backdropImageUrl, plainBackdropSamples } from './instanceBackdrops'

/**
 * 背景に使う絵の画像（カスタム画像があればそれ、なければプリセットのイラスト。plain は null）と、
 * その画像の解析結果を覚えておくキー。
 */
export function artImageSource(
  customSrc: string | null,
  customKey: string,
  backdrop: string,
): { src: string | null; key: string } {
  if (customSrc) return { src: customSrc, key: customKey }
  const url = backdropImageUrl(backdrop)
  return { src: url, key: url ? `backdrop:${normalizeInstanceBackdrop(backdrop)}` : '' }
}

/** 背景の絵を面の色へ溶かす膜。`alpha` は文字の後ろでの溶かし具合 */
export type ArtVeil = { surface: Rgb; alpha: number }

/** 背景の上の文字色（アプリ本来の文字色。補足行は面の色へ少し寄せる） */
export const ART_TEXT_STRONG_CLASS = 'text-[var(--color-text)]'
export const ART_TEXT_SOFT_CLASS = 'text-[color-mix(in_srgb,var(--color-text)_78%,var(--color-surface))]'
const SOFT_TEXT_WEIGHT = 0.78

/** カスタム画像の解析を待つあいだの既定（強めに溶かす。どんな画像でもまず読める） */
const PENDING_ALPHA = 0.8

/**
 * 背景（プリセットの絵 / カスタム画像）を、文字の後ろでどれだけ面の色へ溶かすか。
 * 文字はアプリ本来の色のまま、4.5:1 に届く最小限だけ溶かす（明るい絵はほぼそのまま残る）。
 */
export function useArtVeil(
  src: string | null,
  cacheKey: string,
  backdrop: string,
  plainColor?: string | null,
): ArtVeil {
  const surface = useSurfaceRgb()
  const text = useTextRgb()
  const art = artImageSource(src, cacheKey, backdrop)
  const analysis = useImageAnalysis(art.src, art.key)
  return useMemo(() => {
    const samples = art.src
      ? analysis?.tones
      : plainBackdropSamples(plainColor)
          .map(parseHexColor)
          .filter((c): c is Rgb => c != null)
    if (!samples || samples.length === 0) return { surface, alpha: PENDING_ALPHA }
    const soft = blendOver(text, surface, SOFT_TEXT_WEIGHT)
    return { surface, alpha: surfaceVeilAlpha(samples, surface, [text, soft]) }
  }, [art.src, analysis, surface, text, plainColor])
}

/**
 * 膜の塗り（面の色）。左端（アイコンのあたり）は透明で、文字の左端 `textAt` までになめらかに
 * 必要な濃さへ上がり、そこから `clearAt` で完全に面の色になるまで途切れず続く。
 * 一定の濃さの帯を作らないので、絵がカードへ自然に溶けていく。濃くなるほど文字は読みやすくなるだけ。
 */
export function artVeilBackground(veil: ArtVeil, textAt: string, clearAt: string): string {
  const { r, g, b } = veil.surface
  const a = veil.alpha
  const at = (alpha: number) => `rgb(${r} ${g} ${b} / ${alpha.toFixed(3)})`
  const afterText = (k: number) => `calc(${textAt} + (${clearAt} - ${textAt}) * ${k})`
  return [
    'linear-gradient(to right',
    `${at(0)} 0`,
    `${at(a * 0.06)} calc(${textAt} * 0.3)`,
    `${at(a * 0.3)} calc(${textAt} * 0.55)`,
    `${at(a * 0.7)} calc(${textAt} * 0.78)`,
    `${at(a * 0.94)} calc(${textAt} * 0.92)`,
    `${at(a)} ${textAt}`,
    `${at(a + (1 - a) * 0.4)} ${afterText(0.45)}`,
    `${at(a + (1 - a) * 0.85)} ${afterText(0.8)}`,
    `${at(1)} ${clearAt})`,
  ].join(', ')
}
