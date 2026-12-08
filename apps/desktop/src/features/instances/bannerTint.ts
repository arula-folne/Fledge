import { useMemo } from 'react'
import type { InstanceProfile } from '@fledge/shared'
import { DEFAULT_INSTANCE_ICON_PRESET, DEFAULT_PLAIN_BACKDROP_COLOR, normalizeInstanceBackdrop } from '@fledge/shared'
import { ensureContrast, parseHexColor, rgbToCss } from '../../utils/contrast'
import { useDominantColor } from '../../utils/imageColor'
import { useSurfaceRgb } from '../../utils/surfaceColor'
import { artImageSource } from './artText'
import { plainBackdropColor } from './instanceBackdrops'
import { useInstanceIconSrc } from './useInstanceIconSrc'

/** 非テキスト（カードの縁）の最低コントラスト。縁は画面の面に載るので面に対して確保する */
const MIN_EDGE_CONTRAST = 3

/**
 * カード背景（プリセットのイラスト / カスタム画像）の代表色。ホバー時のカードの縁取りに使う（CSS の色）。
 * 色は装飾にだけ使い、縁が画面の面から読めることを必ず保つ。
 * 色が取れないとき、および無地が既定色のときは null（既定のアクセント色のまま）。
 * 無地を別の色にしているときは、その色に合わせる。
 */
export function useBannerTint(
  instance: Pick<InstanceProfile, 'id' | 'iconFile' | 'iconPreset'>,
): string | null {
  const surface = useSurfaceRgb()
  const custom = useInstanceIconSrc(instance)
  const preset = instance.iconPreset ?? DEFAULT_INSTANCE_ICON_PRESET
  const art = artImageSource(custom, `${instance.id}:${instance.iconFile ?? ''}`, preset.backdrop)
  const sampled = useDominantColor(art.src, art.key)
  const plainHex =
    !art.src && normalizeInstanceBackdrop(preset.backdrop) === 'plain'
      ? plainBackdropColor(preset.backdropColor)
      : null
  const plainTint = plainHex && plainHex !== DEFAULT_PLAIN_BACKDROP_COLOR ? plainHex : null

  return useMemo(() => {
    const base = sampled ?? (plainTint ? parseHexColor(plainTint) : null)
    if (!base) return null
    return rgbToCss(ensureContrast(base, [surface], MIN_EDGE_CONTRAST))
  }, [sampled, plainTint, surface])
}
