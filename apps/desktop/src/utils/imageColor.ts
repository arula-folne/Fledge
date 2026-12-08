import { useEffect, useState } from 'react'
import { relativeLuminance, type Rgb } from './contrast'

/** 色の傾向を取るために縮小する一辺（小さいほど速い。色の傾向だけ見れば十分） */
const SAMPLE_SIZE = 24

export type ImageAnalysis = {
  /** 代表色（彩度の高い画素を彩度で重み付けした平均） */
  dominant: Rgb
  /** 明暗の幅（暗い側 5% / 中央 / 明るい側 95% の画素）。文字を載せるときの最悪値の見積もりに使う */
  tones: readonly Rgb[]
}

/** 結果のキャッシュ（同じ画像で何度も読まない）。null は「取れなかった」も覚える */
const cache = new Map<string, ImageAnalysis | null>()

async function samplePixels(src: string): Promise<Rgb[] | null> {
  const img = new Image()
  img.decoding = 'async'
  img.src = src
  try {
    await img.decode()
  } catch {
    return null
  }

  const canvas = document.createElement('canvas')
  canvas.width = SAMPLE_SIZE
  canvas.height = SAMPLE_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)

  let data: Uint8ClampedArray
  try {
    data = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data
  } catch {
    return null
  }

  const pixels: Rgb[] = []
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue
    pixels.push({ r: data[i]!, g: data[i + 1]!, b: data[i + 2]! })
  }
  return pixels.length > 0 ? pixels : null
}

function dominantOf(pixels: readonly Rgb[]): Rgb {
  let wr = 0
  let wg = 0
  let wb = 0
  let weight = 0
  let ar = 0
  let ag = 0
  let ab = 0

  for (const { r, g, b } of pixels) {
    ar += r
    ag += g
    ab += b

    const max = Math.max(r, g, b) / 255
    const min = Math.min(r, g, b) / 255
    const lightness = (max + min) / 2
    if (lightness < 0.15 || lightness > 0.85) continue
    const delta = max - min
    if (delta === 0) continue
    const saturation = delta / (1 - Math.abs(2 * lightness - 1))
    if (saturation < 0.25) continue
    wr += r * saturation
    wg += g * saturation
    wb += b * saturation
    weight += saturation
  }

  if (weight > 0) {
    return { r: Math.round(wr / weight), g: Math.round(wg / weight), b: Math.round(wb / weight) }
  }
  const n = pixels.length
  return { r: Math.round(ar / n), g: Math.round(ag / n), b: Math.round(ab / n) }
}

function tonesOf(pixels: readonly Rgb[]): Rgb[] {
  const sorted = [...pixels].sort((a, b) => relativeLuminance(a) - relativeLuminance(b))
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))]!
  return [at(0.05), at(0.5), at(0.95)]
}

/** 画像の代表色と明暗の幅。読み込めない・キャンバスが汚染されている場合は null */
export async function analyzeImage(src: string): Promise<ImageAnalysis | null> {
  const pixels = await samplePixels(src)
  if (!pixels) return null
  return { dominant: dominantOf(pixels), tones: tonesOf(pixels) }
}

/** `analyzeImage` のフック。`cacheKey` は画像が変わったら変わる軽い識別子（data URL そのものは重いので使わない） */
export function useImageAnalysis(src: string | null, cacheKey: string): ImageAnalysis | null {
  const [result, setResult] = useState<ImageAnalysis | null>(() =>
    src ? (cache.get(cacheKey) ?? null) : null,
  )

  useEffect(() => {
    if (!src) {
      setResult(null)
      return
    }
    const hit = cache.get(cacheKey)
    if (hit !== undefined) {
      setResult(hit)
      return
    }
    let alive = true
    void analyzeImage(src).then((next) => {
      cache.set(cacheKey, next)
      if (alive) setResult(next)
    })
    return () => {
      alive = false
    }
  }, [src, cacheKey])

  return result
}

/** 画像の代表色だけ欲しいとき */
export function useDominantColor(src: string | null, cacheKey: string): Rgb | null {
  return useImageAnalysis(src, cacheKey)?.dominant ?? null
}
