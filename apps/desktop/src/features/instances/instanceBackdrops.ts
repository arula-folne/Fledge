import {
  DEFAULT_INSTANCE_ICON_PRESET,
  DEFAULT_PLAIN_BACKDROP_COLOR,
  INSTANCE_ICON_BACKDROPS,
  normalizeInstanceBackdrop,
  type InstanceIconBackdrop,
  type InstanceIconPreset,
} from '@fledge/shared'
import { parseHexColor, rgbToCss, type Rgb } from '../../utils/contrast'
import amethystGeodeArt from '../../assets/instance-backdrops/amethystGeode.webp'
import auroraArt from '../../assets/instance-backdrops/aurora.webp'
import badlandsArt from '../../assets/instance-backdrops/badlands.webp'
import caveArt from '../../assets/instance-backdrops/cave.webp'
import crimsonForestArt from '../../assets/instance-backdrops/crimsonForest.webp'
import crystalArt from '../../assets/instance-backdrops/crystal.webp'
import deepDarkArt from '../../assets/instance-backdrops/deepDark.webp'
import desertArt from '../../assets/instance-backdrops/desert.webp'
import flowerForestArt from '../../assets/instance-backdrops/flowerForest.webp'
import forestArt from '../../assets/instance-backdrops/forest.webp'
import goldArt from '../../assets/instance-backdrops/gold.webp'
import iceSpikesArt from '../../assets/instance-backdrops/iceSpikes.webp'
import jungleArt from '../../assets/instance-backdrops/jungle.webp'
import lushCavesArt from '../../assets/instance-backdrops/lushCaves.webp'
import mangroveArt from '../../assets/instance-backdrops/mangrove.webp'
import mushroomFieldsArt from '../../assets/instance-backdrops/mushroomFields.webp'
import netherArt from '../../assets/instance-backdrops/nether.webp'
import paleGardenArt from '../../assets/instance-backdrops/paleGarden.webp'
import plainsArt from '../../assets/instance-backdrops/plains.webp'
import sakuraArt from '../../assets/instance-backdrops/sakura.webp'
import savannaArt from '../../assets/instance-backdrops/savanna.webp'
import seaArt from '../../assets/instance-backdrops/sea.webp'
import skyArt from '../../assets/instance-backdrops/sky.webp'
import snowArt from '../../assets/instance-backdrops/snow.webp'
import snowyPeaksArt from '../../assets/instance-backdrops/snowyPeaks.webp'
import spaceArt from '../../assets/instance-backdrops/space.webp'
import sunsetArt from '../../assets/instance-backdrops/sunset.webp'
import swampArt from '../../assets/instance-backdrops/swamp.webp'
import taigaArt from '../../assets/instance-backdrops/taiga.webp'
import theEndArt from '../../assets/instance-backdrops/theEnd.webp'
import villageArt from '../../assets/instance-backdrops/village.webp'
import warpedForestArt from '../../assets/instance-backdrops/warpedForest.webp'

/**
 * カード背景デザイン。シーズンテーマと同じ柔らかいイラストの質感で、横長に描いてある。
 * 見せ場は左寄り、右へ行くほど落ち着いた絵にしてある（右側は文字とボタンが載り、面の色へ溶ける）。
 * plain だけはイラストを持たない控えめなグラデーション。
 */
const BACKDROP_IMAGES: Record<Exclude<InstanceIconBackdrop, 'plain'>, string> = {
  crystal: crystalArt,
  sky: skyArt,
  space: spaceArt,
  sakura: sakuraArt,
  aurora: auroraArt,
  sunset: sunsetArt,
  forest: forestArt,
  sea: seaArt,
  nether: netherArt,
  snow: snowArt,
  gold: goldArt,
  plains: plainsArt,
  desert: desertArt,
  jungle: jungleArt,
  swamp: swampArt,
  badlands: badlandsArt,
  snowyPeaks: snowyPeaksArt,
  cave: caveArt,
  mushroomFields: mushroomFieldsArt,
  savanna: savannaArt,
  taiga: taigaArt,
  mangrove: mangroveArt,
  lushCaves: lushCavesArt,
  deepDark: deepDarkArt,
  theEnd: theEndArt,
  iceSpikes: iceSpikesArt,
  warpedForest: warpedForestArt,
  crimsonForest: crimsonForestArt,
  paleGarden: paleGardenArt,
  flowerForest: flowerForestArt,
  village: villageArt,
  amethystGeode: amethystGeodeArt,
}

/**
 * 新規作成時の初期アイコン。カード背景（テーマ）だけをランダムにし、形と色は既定のまま。
 * 作成画面を開くたびに選び直す。ユーザーは作成前に好きな背景へ変えられる。
 */
export function randomInstanceIconPreset(random: () => number = Math.random): InstanceIconPreset {
  const index = Math.min(INSTANCE_ICON_BACKDROPS.length - 1, Math.floor(random() * INSTANCE_ICON_BACKDROPS.length))
  return { ...DEFAULT_INSTANCE_ICON_PRESET, backdrop: INSTANCE_ICON_BACKDROPS[index] ?? 'plain' }
}

/** 背景デザインのイラスト画像（plain は null） */
export function backdropImageUrl(kind: string): string | null {
  const id = normalizeInstanceBackdrop(kind)
  return id === 'plain' ? null : BACKDROP_IMAGES[id]
}

/**
 * アイコンが載る位置（左端から幅の 2〜18%、高さの 25〜75%）の実測色。
 * 背景無しアイコンの色が埋もれないか判定する基準。
 */
const BACKDROP_TONES: Record<InstanceIconBackdrop, readonly string[]> = {
  plain: ['#2f3a4b', '#3b4759'],
  crystal: ['#88c4f9', '#83c0f4', '#83addf', '#add7ff'],
  sky: ['#d9e5e9', '#e0ecf0', '#dae6e8', '#dfebed'],
  space: ['#452873', '#5b3e89', '#3e286f', '#422c73'],
  sakura: ['#edb0ae', '#ffc4c2', '#db8c93', '#f7a8af'],
  aurora: ['#113e7e', '#235191', '#22448b', '#26488f'],
  sunset: ['#f0985f', '#fea66d', '#964c51', '#c1777c'],
  forest: ['#4d6838', '#668151', '#3a5016', '#687e44'],
  sea: ['#89a27e', '#a7c19d', '#828c6f', '#929d7f'],
  nether: ['#7b2210', '#9d4431', '#6e1b01', '#af5d42'],
  snow: ['#b9cce1', '#cadef3', '#c0c4d1', '#b7bcc9'],
  gold: ['#84480d', '#a1652a', '#7e4100', '#cf9145'],
  plains: ['#6e974a', '#8db669', '#9fb734', '#a9c23e'],
  desert: ['#9f8c4c', '#b5a262', '#69611e', '#8d8542'],
  jungle: ['#355433', '#1f3e1c', '#2a4a23', '#21411a'],
  swamp: ['#415648', '#43584a', '#31463b', '#44594d'],
  badlands: ['#ad5930', '#c6734a', '#b95723', '#c4622f'],
  snowyPeaks: ['#bae0fa', '#b0d7f0', '#add1f5', '#98bce0'],
  cave: ['#7f4445', '#935859', '#71353c', '#91545b'],
  mushroomFields: ['#bb685e', '#be6c61', '#b27f7a', '#9b6964'],
  savanna: ['#6a580e', '#d09427', '#edae3a', '#ccefec'],
  taiga: ['#1a5536', '#156351', '#1c7058', '#5a8e3f'],
  mangrove: ['#313730', '#444338', '#39594e', '#4e6e5f'],
  lushCaves: ['#2b2f33', '#40393d', '#90324f', '#be3e50'],
  deepDark: ['#03162b', '#071b2f', '#012239', '#1a293b'],
  theEnd: ['#0d091f', '#150f28', '#271d40', '#3f2b72'],
  iceSpikes: ['#81c2f3', '#a6d2f8', '#c8e9fe', '#def2ff'],
  warpedForest: ['#003758', '#034b6b', '#137188', '#0ea0a1'],
  crimsonForest: ['#550a14', '#41151b', '#7e0b16', '#9d0f14'],
  paleGarden: ['#97938e', '#a8acaf', '#abafb5', '#afb3b8'],
  flowerForest: ['#518b33', '#6daf82', '#aeba2b', '#b8d144'],
  village: ['#784a15', '#62630a', '#8d6d28', '#b47e51'],
  amethystGeode: ['#665ec9', '#8d62f0', '#9a71ef', '#c18cf2'],
}

const DEFAULT_PLAIN_RGB: Rgb = { r: 0x3a, g: 0x45, b: 0x56 }

function rgbToHex({ r, g, b }: Rgb): string {
  const hex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${hex(r)}${hex(g)}${hex(b)}`
}

function plainRgb(input: string | null | undefined): Rgb {
  return (input ? parseHexColor(input) : null) ?? DEFAULT_PLAIN_RGB
}

/** 解釈できる色は `#rrggbb` に揃える。空や不正な値は無地の既定色 */
export function plainBackdropColor(input: string | null | undefined): string {
  return input && parseHexColor(input) ? rgbToHex(plainRgb(input)) : DEFAULT_PLAIN_BACKDROP_COLOR
}

function shiftToward(color: Rgb, target: number, amount: number): Rgb {
  const mix = (n: number) => Math.round(n + (target - n) * amount)
  return { r: mix(color.r), g: mix(color.g), b: mix(color.b) }
}

/**
 * 無地の塗り。選んだ色を中間に、黒へ 28%・白へ 8% 寄せた両端で、今までのスレートと同じ浅いグラデーションにする。
 * 既定色 `#3a4556` のとき、以前の `#2a3340 → #3a4556 → #4a5668` とほぼ同じ見え方になる。
 */
export function plainBackdropBackground(input: string | null | undefined): string {
  const base = plainRgb(input)
  const dark = rgbToCss(shiftToward(base, 0, 0.28))
  const light = rgbToCss(shiftToward(base, 255, 0.08))
  return `linear-gradient(115deg, ${dark} 0%, ${rgbToCss(base)} 55%, ${light} 100%)`
}

/** 無地の上でアイコンと文字のコントラストを見るための色（暗い端・中間・明るい端） */
export function plainBackdropSamples(input: string | null | undefined): readonly string[] {
  const base = plainRgb(input)
  return [
    rgbToHex(shiftToward(base, 0, 0.28)),
    rgbToHex(base),
    rgbToHex(shiftToward(base, 255, 0.08)),
  ]
}

export function backdropTones(kind: string, plainColor?: string | null): readonly string[] {
  const id = normalizeInstanceBackdrop(kind)
  if (id === 'plain') return plainBackdropSamples(plainColor)
  return BACKDROP_TONES[id]
}
