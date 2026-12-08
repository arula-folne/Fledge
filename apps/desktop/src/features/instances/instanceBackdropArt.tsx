import { backdropImageUrl, plainBackdropBackground } from './instanceBackdrops'

/** カード背景の絵。親（relative）全面に敷く。装飾なので読み上げない。`color` は無地のときだけ使う */
export function BackdropArt({
  kind,
  color,
  className = '',
}: {
  kind: string
  color?: string | null
  className?: string
}) {
  const src = backdropImageUrl(kind)
  if (!src) {
    return (
      <div
        aria-hidden
        className={['absolute inset-0', className].join(' ')}
        style={{ background: plainBackdropBackground(color) }}
      />
    )
  }
  return (
    <img
      aria-hidden
      src={src}
      alt=""
      draggable={false}
      className={['absolute inset-0 size-full object-cover', className].join(' ')}
    />
  )
}
