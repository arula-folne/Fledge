import type { InstanceIconPreset } from '@fledge/shared'
import { DEFAULT_INSTANCE_ICON_PRESET } from '@fledge/shared'
import { artVeilBackground, type ArtVeil } from './artText'
import {
  CARD_BANNER_BOX_CLASS,
  CARD_BANNER_FADE_STYLE,
  CARD_VEIL_CLEAR_AT,
  CARD_VEIL_TEXT_AT,
} from './bannerStyles'
import { InstanceBannerArt, InstanceIconTile } from './instanceIconPresets'
import { useInstanceIconSrc, type IconInstance } from './useInstanceIconSrc'

type Size = 'sm' | 'md' | 'lg'

type Props = {
  instance?: IconInstance
  /** 作成ウィザードのカスタム画像プレビュー */
  previewSrc?: string | null
  /** 作成ウィザードのプリセットプレビュー */
  preset?: InstanceIconPreset | null
  size?: Size
  className?: string
  /** 指定時のみ画像として読み上げる（既定は隣にある名前が読まれるので装飾扱い） */
  label?: string
}

const dimClass: Record<Size, string> = {
  sm: 'size-8',
  md: 'size-12',
  lg: 'size-16',
}

export function InstanceIcon({
  instance,
  previewSrc,
  preset,
  size = 'md',
  className = '',
  label,
}: Props) {
  const src = useInstanceIconSrc(instance, previewSrc)
  if (src) {
    return (
      <div
        className={[
          dimClass[size],
          'relative flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] bg-[var(--color-surface)]',
          className,
        ].join(' ')}
        {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      >
        <img src={src} alt="" className="size-full object-cover" draggable={false} />
        {/* 明るい画像でもカード面から輪郭が分かるように内側へ細い縁 */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.14)]"
        />
      </div>
    )
  }

  return (
    <InstanceIconTile
      preset={preset ?? instance?.iconPreset ?? DEFAULT_INSTANCE_ICON_PRESET}
      size={size}
      className={className}
      label={label}
    />
  )
}

/**
 * インスタンスカードの背景。アイコンの「背景 + グリフ + 色」の組み合わせ（またはカスタム画像）を
 * カード全面に敷き、右端（起動ボタンのあたり）で曲線状に薄れさせる。
 * 文字の後ろでは `veil` の分だけ面の色へ溶かす（左端のアイコンのあたりは絵をそのまま見せる）。
 * 装飾なので読み上げない。呼び出し側のカードは relative + overflow-hidden + `container-type: inline-size` にすること。
 */
export function InstanceBanner({ instance, veil }: { instance: IconInstance; veil: ArtVeil }) {
  const src = useInstanceIconSrc(instance)
  const overlays = (
    <div
      className="absolute inset-0"
      style={{ background: artVeilBackground(veil, CARD_VEIL_TEXT_AT, CARD_VEIL_CLEAR_AT) }}
    />
  )

  return (
    <div aria-hidden className={CARD_BANNER_BOX_CLASS} style={CARD_BANNER_FADE_STYLE}>
      {src ? (
        <>
          <img src={src} alt="" className="size-full object-cover" draggable={false} />
          {overlays}
        </>
      ) : (
        <InstanceBannerArt
          preset={instance.iconPreset ?? DEFAULT_INSTANCE_ICON_PRESET}
          className="inset-0"
        >
          {overlays}
        </InstanceBannerArt>
      )}
    </div>
  )
}
