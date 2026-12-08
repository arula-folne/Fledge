/** WCAG 2.x の相対輝度とコントラスト比（非テキスト 3:1 / テキスト 4.5:1 の判定用） */

export type Rgb = { r: number; g: number; b: number }

/** `#rgb` / `#rrggbb` / `#rrggbbaa` を RGB に。解釈できなければ null */
export function parseHexColor(input: string): Rgb | null {
  const hex = input.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]+$/.test(hex)) return null
  if (hex.length === 3 || hex.length === 4) {
    const [r, g, b] = [hex[0]!, hex[1]!, hex[2]!].map((c) => Number.parseInt(c + c, 16))
    return { r: r!, g: g!, b: b! }
  }
  if (hex.length === 6 || hex.length === 8) {
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16),
    }
  }
  return null
}

export function relativeLuminance({ r, g, b }: Rgb): number {
  const toLinear = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const hi = Math.max(la, lb)
  const lo = Math.min(la, lb)
  return (hi + 0.05) / (lo + 0.05)
}

/** 前景 `over` を不透明度 `alpha` で `under` に重ねた色 */
export function blendOver(over: Rgb, under: Rgb, alpha: number): Rgb {
  const mix = (o: number, u: number) => Math.round(o * alpha + u * (1 - alpha))
  return { r: mix(over.r, under.r), g: mix(over.g, under.g), b: mix(over.b, under.b) }
}

export function rgbToCss({ r, g, b }: Rgb): string {
  return `rgb(${r} ${g} ${b})`
}

const BLACK: Rgb = { r: 0, g: 0, b: 0 }
const WHITE: Rgb = { r: 255, g: 255, b: 255 }

/**
 * 絵を面の色へ溶かすときの最小の溶かし具合（0 = 絵のまま、1 = 面の色だけ）。
 * `samples`（絵の中の色の見本。明るい側・暗い側を含める）のどの色の上でも、
 * `texts` のすべての文字色が `min` 以上のコントラストになる最小値を返す（絵をなるべく残す）。
 */
export function surfaceVeilAlpha(
  samples: readonly Rgb[],
  surface: Rgb,
  texts: readonly Rgb[],
  min = 4.5,
): number {
  for (let step = 0; step <= 20; step += 1) {
    const alpha = step / 20
    const ok = samples.every((c) => {
      const bg = blendOver(surface, c, alpha)
      return texts.every((text) => contrastRatio(text, bg) >= min)
    })
    if (ok) return alpha
  }
  return 1
}

/**
 * 前景色 `fg` を、背景 `bg`（複数なら最悪の 1 色）に対して `min` 以上のコントラストにする。
 * 足りなければ黒か白へ少しずつ寄せる（色相はなるべく保つ）。既に足りていれば元の色を返す。
 */
export function ensureContrast(fg: Rgb, bgs: readonly Rgb[], min = 3): Rgb {
  const worst = (c: Rgb) => Math.min(...bgs.map((bg) => contrastRatio(c, bg)))
  if (bgs.length === 0 || worst(fg) >= min) return fg
  // 背景が明るければ黒方向、暗ければ白方向のほうが届きやすい
  const avgLum = bgs.reduce((sum, bg) => sum + relativeLuminance(bg), 0) / bgs.length
  const order = avgLum > 0.4 ? [BLACK, WHITE] : [WHITE, BLACK]
  for (const target of order) {
    for (let step = 1; step <= 20; step += 1) {
      const candidate = blendOver(target, fg, step / 20)
      if (worst(candidate) >= min) return candidate
    }
  }
  return order[0]!
}
