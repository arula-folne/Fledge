import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  IconBox,
  IconBoxMultiple,
  IconCheck,
  IconCircle,
  IconCone,
  IconCrystalBall,
  IconCube,
  IconCube3dSphere,
  IconCube3dSphereOff,
  IconCubeOff,
  IconCubePlus,
  IconCubeSend,
  IconCubeSpark,
  IconCylinder,
  IconDiamond,
  IconDice,
  IconFlame,
  IconHexagon,
  IconHexagonalPrism,
  IconMoonStars,
  IconMountain,
  IconPackages,
  IconPalette,
  IconPhoto,
  IconPick,
  IconPyramid,
  IconReplace,
  IconShield,
  IconSparkles,
  IconStack3,
  IconStar,
  IconSword,
  IconTriangle,
  IconUpload,
  IconWorld,
} from '@tabler/icons-react'
import {
  DEFAULT_INSTANCE_ICON_PRESET,
  DEFAULT_PLAIN_BACKDROP_COLOR,
  INSTANCE_ICON_BACKDROPS,
  INSTANCE_ICON_EXTS,
  INSTANCE_ICON_VARIANTS,
  MAX_INSTANCE_ICON_BYTES,
  normalizeInstanceBackdrop,
  type InstanceIconPreset,
  type InstanceIconVariant,
} from '@fledge/shared'
import { Button } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import {
  contrastRatio,
  parseHexColor,
  relativeLuminance,
  type Rgb,
} from '../../utils/contrast'
import { contrastTextOnColor } from '../../styles/theme'
import { useSurfaceRgb } from '../../utils/surfaceColor'
import { artVeilBackground, useArtVeil } from './artText'
import {
  CARD_ASPECT_CLASS,
  CARD_ASPECT_RATIO,
  CARD_BANNER_BOX_CLASS,
  CARD_BANNER_FADE_STYLE,
  CARD_CONTENT_START,
  CARD_GLYPH_CLASS,
  CARD_VEIL_CLEAR_AT,
  CARD_VEIL_TEXT_AT,
} from './bannerStyles'
import { BackdropArt } from './instanceBackdropArt'
import {
  cropToCardImage,
  ImageCropEditor,
  initialCropRect,
  isFullCrop,
  loadImage,
  type CropRect,
  type ImageSize,
} from './ImageCropEditor'
import { backdropTones, plainBackdropColor } from './instanceBackdrops'

export const INSTANCE_ICON_COLOR_SWATCHES = [
  { id: 'snow', value: '#f4f7fa' },
  { id: 'iron', value: '#c8ced6' },
  { id: 'ice', value: '#a8d8ea' },
  { id: 'sky', value: '#6bb0df' },
  { id: 'water', value: '#3b8fd9' },
  { id: 'lapis', value: '#2f5fd0' },
  { id: 'warped', value: '#2ec4b6' },
  { id: 'prismarine', value: '#3fae9a' },
  { id: 'slime', value: '#7bcf4a' },
  { id: 'grass', value: '#5d9c3f' },
  { id: 'oak', value: '#c4a574' },
  { id: 'terracotta', value: '#c27a4a' },
  { id: 'sand', value: '#e0c878' },
  { id: 'gold', value: '#e0b03a' },
  { id: 'copper', value: '#d08a5a' },
  { id: 'pumpkin', value: '#e68a2e' },
  { id: 'redstone', value: '#c45c4a' },
  { id: 'netherrack', value: '#9a4545' },
  { id: 'crimson', value: '#c44d6a' },
  { id: 'magenta', value: '#d45aa8' },
  { id: 'chorus', value: '#9b7ed9' },
  { id: 'amethyst', value: '#8b6cf0' },
  { id: 'deepslate', value: '#4a5564' },
  { id: 'coal', value: '#2d3238' },
] as const

const ICON_COLOR_HUE_STEPS = 12
const ICON_COLOR_LIGHT_STEPS = [90, 74, 58, 42, 28] as const

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.min(255, Math.max(0, Math.round(n)))
}

function rgbToHex({ r, g, b }: Rgb): string {
  const h = (n: number) => clampByte(n).toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const S = s / 100
  const L = l / 100
  const C = (1 - Math.abs(2 * L - 1)) * S
  const Hp = (((h % 360) + 360) % 360) / 60
  const X = C * (1 - Math.abs((Hp % 2) - 1))
  let r1 = 0
  let g1 = 0
  let b1 = 0
  if (Hp < 1) [r1, g1, b1] = [C, X, 0]
  else if (Hp < 2) [r1, g1, b1] = [X, C, 0]
  else if (Hp < 3) [r1, g1, b1] = [0, C, X]
  else if (Hp < 4) [r1, g1, b1] = [0, X, C]
  else if (Hp < 5) [r1, g1, b1] = [X, 0, C]
  else [r1, g1, b1] = [C, 0, X]
  const m = L - C / 2
  return {
    r: clampByte((r1 + m) * 255),
    g: clampByte((g1 + m) * 255),
    b: clampByte((b1 + m) * 255),
  }
}

const ICON_COLOR_PALETTE_GRID: readonly string[] = (() => {
  const cells: string[] = []
  for (const light of ICON_COLOR_LIGHT_STEPS) {
    for (let i = 0; i < ICON_COLOR_HUE_STEPS; i++) {
      const hue = (i / ICON_COLOR_HUE_STEPS) * 360
      const sat = light >= 78 ? 68 : light <= 34 ? 78 : 74
      cells.push(rgbToHex(hslToRgb(hue, sat, light)))
    }
  }
  // Neutrals
  for (const light of [96, 80, 64, 48, 32, 16]) {
    cells.push(rgbToHex(hslToRgb(0, 0, light)))
  }
  return cells
})()

type CubeIconProps = {
  size?: number | string
  stroke?: number
  className?: string
  style?: CSSProperties
}

const VARIANT_ICON: Record<InstanceIconVariant, (props: CubeIconProps) => ReactNode> = {
  cube: (props) => <IconCube {...props} />,
  cubeOff: (props) => <IconCubeOff {...props} />,
  cube3dSphere: (props) => <IconCube3dSphere {...props} />,
  cube3dSphereOff: (props) => <IconCube3dSphereOff {...props} />,
  cubePlus: (props) => <IconCubePlus {...props} />,
  cubeSend: (props) => <IconCubeSend {...props} />,
  cubeSpark: (props) => <IconCubeSpark {...props} />,
  box: (props) => <IconBox {...props} />,
  boxMultiple: (props) => <IconBoxMultiple {...props} />,
  packages: (props) => <IconPackages {...props} />,
  dice: (props) => <IconDice {...props} />,
  pyramid: (props) => <IconPyramid {...props} />,
  hexagonalPrism: (props) => <IconHexagonalPrism {...props} />,
  stack3: (props) => <IconStack3 {...props} />,
  diamond: (props) => <IconDiamond {...props} />,
  circle: (props) => <IconCircle {...props} />,
  hexagon: (props) => <IconHexagon {...props} />,
  triangle: (props) => <IconTriangle {...props} />,
  star: (props) => <IconStar {...props} />,
  flame: (props) => <IconFlame {...props} />,
  mountain: (props) => <IconMountain {...props} />,
  world: (props) => <IconWorld {...props} />,
  sparkles: (props) => <IconSparkles {...props} />,
  shield: (props) => <IconShield {...props} />,
  cylinder: (props) => <IconCylinder {...props} />,
  cone: (props) => <IconCone {...props} />,
  moonStars: (props) => <IconMoonStars {...props} />,
  sword: (props) => <IconSword {...props} />,
  pick: (props) => <IconPick {...props} />,
  crystalBall: (props) => <IconCrystalBall {...props} />,
}

export function cubeIconFor(variant: InstanceIconVariant) {
  return VARIANT_ICON[variant] ?? VARIANT_ICON.cube
}

/** 非テキスト（UI 部品・図形）のコントラスト最低ライン */
const MIN_GLYPH_CONTRAST = 3

/**
 * 背景無しのアイコンの塗り。色は選んだものをそのまま使う（勝手に別の色へ変えない）。
 * 載る面（カード背景 or 画面の面）とのコントラストが足りないときだけ、アイコンの線の周りに
 * 反対側の明るさの細い縁取りを付けて見えるようにする（白いアイコンが明るい絵に載るなら暗い縁）。
 */
function glyphPaint(
  color: string,
  bgs: readonly Rgb[],
  baseStroke: number,
): { style: CSSProperties; stroke: number } {
  const rgb = parseHexColor(color)
  const worst =
    rgb && bgs.length > 0 ? Math.min(...bgs.map((bg) => contrastRatio(rgb, bg))) : Infinity
  if (!rgb || worst >= MIN_GLYPH_CONTRAST) return { style: { color }, stroke: baseStroke }
  const lightGlyph = relativeLuminance(rgb) > 0.4
  const edge = lightGlyph ? '0 0 0' : '255 255 255'
  return {
    style: {
      color,
      // 縁は薄く 1 重にして、選んだ色が主役のまま見えるようにする
      filter: `drop-shadow(0 0 1px rgb(${edge} / ${lightGlyph ? 0.55 : 0.75})) drop-shadow(0 1px 3px rgb(${edge} / 0.35))`,
    },
    // 縁取りのぶん選んだ色の面積が減るので、線を少し太くして補う
    stroke: baseStroke + 0.4,
  }
}

type TileProps = {
  preset?: InstanceIconPreset | null
  size?: 'md' | 'lg' | 'sm' | 'xl'
  className?: string
  /** 指定時のみ画像として読み上げる。省略時は装飾（aria-hidden） */
  label?: string
}

const tileClass = {
  sm: 'size-8',
  md: 'size-12',
  lg: 'size-16',
  xl: 'size-20',
} as const

const glyphSize = {
  sm: 22,
  md: 34,
  lg: 46,
  xl: 58,
} as const

/** 背景の無いアイコン（形 + 色だけ）。画面の面と同系色なら縁取りで見えるようにする */
export function InstanceIconTile({
  preset = DEFAULT_INSTANCE_ICON_PRESET,
  size = 'md',
  className = '',
  label,
}: TileProps) {
  const surface = useSurfaceRgb()
  const resolved = preset ?? DEFAULT_INSTANCE_ICON_PRESET
  const Icon = cubeIconFor(resolved.variant)
  const paint = glyphPaint(resolved.color, [surface], 1.7)

  return (
    <div
      className={[
        tileClass[size],
        'relative flex shrink-0 items-center justify-center',
        className,
      ].join(' ')}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {Icon({ size: glyphSize[size], stroke: paint.stroke, style: paint.style })}
    </div>
  )
}

/**
 * カード / ヘッダーの背景絵（背景デザイン + 背景無しアイコン）。
 * アイコンは選んだ色のまま。背景デザインと同系色なら縁取りで見えるようにする。
 * 右端のフェードは呼び出し側が箱のマスク（`bannerStyles`）で付ける。
 */
export function InstanceBannerArt({
  preset = DEFAULT_INSTANCE_ICON_PRESET,
  className = '',
  style,
  glyphClassName = CARD_GLYPH_CLASS,
  children,
}: {
  preset?: InstanceIconPreset | null
  className?: string
  style?: CSSProperties
  /** アイコンの位置と大きさ（縦は常に中央）。既定はカード用（箱の幅・短辺に比例） */
  glyphClassName?: string
  /** 絵とアイコンのあいだに重ねるもの（文字を読みやすくする膜など） */
  children?: ReactNode
}) {
  const resolved = preset ?? DEFAULT_INSTANCE_ICON_PRESET
  const Icon = cubeIconFor(resolved.variant)
  const tones = backdropTones(resolved.backdrop, resolved.backdropColor)
    .map(parseHexColor)
    .filter((c): c is Rgb => c != null)
  const paint = glyphPaint(resolved.color, tones, 1.8)

  return (
    <div
      aria-hidden
      className={['pointer-events-none absolute overflow-hidden', className].join(' ')}
      style={style}
    >
      <BackdropArt kind={resolved.backdrop} color={resolved.backdropColor} />
      {children}
      <div className={['absolute top-1/2 -translate-y-1/2', glyphClassName].join(' ')}>
        {Icon({
          size: '100%',
          stroke: paint.stroke,
          // 細い落ち影で、絵の上でも輪郭が立つようにする（縁取りが要るときは paint.style の filter が上書きする）
          className: 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)]',
          style: paint.style,
        })}
      </div>
    </div>
  )
}

/** 編集ダイアログ用のカード見本（実カードと同じ背景・文字色 + ダミー文字） */
export function InstanceCardPreview({
  preset,
  imageSrc,
  imageCrop,
}: {
  preset: InstanceIconPreset
  imageSrc?: string | null
  /**
   * 画像のうちカードに使う範囲（元の画像の px、高さは幅 ÷ CARD_ASPECT_RATIO）。
   * 指定時はその範囲だけをカードいっぱいに見せる（切り出し前の見本用）。省略時は全体を cover で敷く
   */
  imageCrop?: { natural: { w: number; h: number }; rect: { x: number; y: number; w: number } }
}) {
  const cropStyle: CSSProperties | undefined =
    imageCrop && imageCrop.rect.w > 0
      ? {
          width: `${(imageCrop.natural.w / imageCrop.rect.w) * 100}%`,
          left: `${(-imageCrop.rect.x / imageCrop.rect.w) * 100}%`,
          top: `${(-imageCrop.rect.y / (imageCrop.rect.w / CARD_ASPECT_RATIO)) * 100}%`,
        }
      : undefined
  const veil = useArtVeil(imageSrc ?? null, imageSrc ?? '', preset.backdrop, preset.backdropColor)
  const scrim = (
    <div
      className="absolute inset-0"
      style={{ background: artVeilBackground(veil, CARD_VEIL_TEXT_AT, CARD_VEIL_CLEAR_AT) }}
    />
  )

  return (
    <div
      aria-hidden
      className={`relative ${CARD_ASPECT_CLASS} w-full overflow-hidden rounded-[var(--radius-lg)] border border-[color-mix(in_srgb,var(--color-text)_16%,var(--color-border))] bg-[var(--color-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.05)] [container-type:inline-size]`}
    >
      <div className={CARD_BANNER_BOX_CLASS} style={CARD_BANNER_FADE_STYLE}>
        {imageSrc ? (
          <>
            {cropStyle ? (
              <img
                src={imageSrc}
                alt=""
                className="absolute h-auto max-w-none"
                style={cropStyle}
                draggable={false}
              />
            ) : (
              <img src={imageSrc} alt="" className="size-full object-cover" draggable={false} />
            )}
            {scrim}
          </>
        ) : (
          <InstanceBannerArt preset={preset} className="inset-0">
            {scrim}
          </InstanceBannerArt>
        )}
      </div>
      <div
        className="absolute inset-y-0 right-[31%] flex flex-col justify-center gap-2"
        style={{ left: CARD_CONTENT_START }}
      >
        <span className="h-3 w-3/4 rounded-full bg-[var(--color-text)] opacity-80" />
        <span className="h-2.5 w-1/2 rounded-full bg-[color-mix(in_srgb,var(--color-surface)_88%,transparent)]" />
        <span className="h-2 w-2/5 rounded-full bg-[color-mix(in_srgb,var(--color-text)_78%,var(--color-surface))] opacity-70" />
      </div>
    </div>
  )
}

function choiceClass(active: boolean) {
  return [
    'relative rounded-[var(--radius-md)] outline-none transition',
    // キーボードフォーカスは選択リングとは別の高コントラストリングで示す
    'focus-visible:ring-2 focus-visible:ring-[var(--color-text)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-surface)]',
    active
      ? 'ring-2 ring-[var(--color-selection)] ring-offset-2 ring-offset-[var(--color-surface)]'
      : 'hover:ring-1 hover:ring-[var(--color-border)]',
  ].join(' ')
}

/** 選択中を色以外でも示すチェック */
function SelectedMark({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={[
        'pointer-events-none absolute -right-1 -top-1 z-[2] grid size-4 place-items-center rounded-full bg-[var(--color-text)] text-[var(--color-surface)] shadow-sm',
        className,
      ].join(' ')}
    >
      <IconCheck size={11} stroke={3} />
    </span>
  )
}

/** 背景デザインの見本。カードと同じ縦横比で絵全体を見せ、右端だけ面の色へ薄れさせる */
function BackdropThumb({
  kind,
  color,
  comfortable,
}: {
  kind: string
  color?: string | null
  comfortable: boolean
}) {
  return (
    <span
      aria-hidden
      className={[
        'relative block overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]',
        comfortable ? `${CARD_ASPECT_CLASS} w-full` : 'h-7 w-21',
      ].join(' ')}
    >
      <span className="absolute inset-0 [mask-image:linear-gradient(to_right,#000_65%,transparent)]">
        <BackdropArt kind={kind} color={color} />
      </span>
    </span>
  )
}

type SectionProps = {
  value: InstanceIconPreset
  onChange: (next: InstanceIconPreset) => void
  /** 広いダイアログ向け（格子に並べ、見本を大きくする） */
  comfortable: boolean
}

function legendClass(comfortable: boolean) {
  return comfortable
    ? 'mb-2 text-sm font-medium text-[var(--color-text-muted)]'
    : 'mb-2 text-xs text-[var(--color-text-muted)]'
}

/** 形（背景無しアイコン）。広いときは列数を幅に合わせて増やす格子 */
function IconVariantSection({ value, onChange, comfortable }: SectionProps) {
  const { t } = useTranslation()
  return (
    <fieldset>
      <legend className={legendClass(comfortable)}>{t('instances.iconPreset.variant')}</legend>
      <div
        className={
          comfortable
            ? 'grid grid-cols-[repeat(auto-fill,2.5rem)] justify-between gap-1.5 ui-short:grid-cols-[repeat(auto-fill,2.25rem)] ui-short:gap-1'
            : 'flex flex-wrap gap-1.5'
        }
      >
        {INSTANCE_ICON_VARIANTS.map((variant) => (
          <button
            key={variant}
            type="button"
            aria-pressed={value.variant === variant}
            aria-label={t(`instances.iconPreset.variant.${variant}`)}
            className={[
              'grid place-items-center border border-[var(--color-border)] bg-[var(--color-surface)] p-0.5',
              comfortable ? 'size-10 ui-short:size-9' : '',
              choiceClass(value.variant === variant),
            ].join(' ')}
            onClick={() => onChange({ ...value, variant })}
          >
            <InstanceIconTile preset={{ ...value, variant }} size="sm" />
            {value.variant === variant ? <SelectedMark /> : null}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

type ColorSwatch = { id: string; value: string; label: string }

/** プリセット見本 + カラーパレット（グリッド / コード / ネイティブピッカー） */
function ColorPickerFields({
  current,
  presets,
  onPick,
  comfortable,
}: {
  current: string
  presets: readonly ColorSwatch[]
  onPick: (hex: string) => void
  comfortable: boolean
}) {
  const { t } = useTranslation()
  const normalized = current.toLowerCase()
  const parsed = parseHexColor(normalized)
  const displayHex = parsed ? rgbToHex(parsed) : normalized
  const presetHit = presets.some((swatch) => swatch.value.toLowerCase() === normalized)
  const hexRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (hexRef.current && document.activeElement !== hexRef.current) {
      hexRef.current.value = displayHex
    }
  }, [displayHex])

  const swatchSize = comfortable ? 'size-8 ui-short:size-6' : 'size-7'

  return (
    <div className={comfortable ? 'space-y-3 ui-short:space-y-2' : 'space-y-2.5'}>
      <div className="space-y-1.5">
        <p className="text-[11px] text-[var(--color-text-muted)]">
          {t('instances.iconPreset.color.presets')}
        </p>
        <div
          className={comfortable ? 'flex flex-wrap gap-2 ui-short:gap-1' : 'flex flex-wrap gap-1.5'}
        >
          {presets.map((swatch) => {
            const active = swatch.value.toLowerCase() === normalized
            return (
              <button
                key={swatch.id}
                type="button"
                aria-pressed={active}
                aria-label={swatch.label}
                className={[
                  swatchSize,
                  'grid place-items-center border border-black/20',
                  choiceClass(active),
                ].join(' ')}
                style={{ background: swatch.value }}
                onClick={() => onPick(swatch.value.toLowerCase())}
              >
                {active ? <SelectedMark /> : null}
              </button>
            )
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-[11px] text-[var(--color-text-muted)]">
          {t('instances.iconPreset.color.palette')}
        </p>
        <div
          className="grid gap-0.5 rounded-[var(--radius-sm)] p-0.5"
          style={{
            gridTemplateColumns: `repeat(${ICON_COLOR_HUE_STEPS}, minmax(0, 1fr))`,
            background:
              'linear-gradient(90deg, #ff5a5a, #ffb347, #ffe066, #7dffb3, #66d9ef, #748ffc, #da77f2, #ff5a5a)',
          }}
        >
          {ICON_COLOR_PALETTE_GRID.map((hex, idx) => {
            const active = hex === normalized
            return (
              <button
                key={`${idx}-${hex}`}
                type="button"
                aria-label={hex}
                aria-pressed={active}
                className={[
                  'aspect-square min-h-0 rounded-[1px] border border-black/10 transition hover:brightness-110',
                  'focus-visible:z-10 focus-visible:ring-1 focus-visible:ring-white/80',
                  active ? 'ring-1 ring-white/90 ring-offset-1 ring-offset-black/30' : '',
                ].join(' ')}
                style={{ background: hex }}
                onClick={() => onPick(hex)}
              />
            )
          })}
        </div>
        <div className="flex items-center gap-2 pt-0.5">
          <input
            ref={hexRef}
            type="text"
            defaultValue={displayHex}
            spellCheck={false}
            aria-label={t('instances.iconPreset.color.code')}
            className="w-[6.5rem] rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-input)] px-2 py-1 font-mono text-xs tabular-nums text-[var(--color-text)]"
            onBlur={(e) => {
              const next = parseHexColor(e.currentTarget.value)
              if (next) onPick(rgbToHex(next))
              else e.currentTarget.value = displayHex
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
          <label
            className={[
              'relative grid size-8 shrink-0 cursor-pointer place-items-center overflow-hidden',
              'rounded-[var(--radius-sm)] border border-black/15 shadow-inner transition hover:brightness-110',
              'focus-within:ring-2 focus-within:ring-[var(--color-text)] focus-within:ring-offset-2 focus-within:ring-offset-[var(--color-surface)]',
              choiceClass(!presetHit),
            ].join(' ')}
            style={{ background: displayHex }}
          >
            <IconPalette
              size={16}
              stroke={1.6}
              aria-hidden
              style={{ color: parsed ? contrastTextOnColor(parsed) : '#ffffff' }}
            />
            <input
              type="color"
              value={parsed ? displayHex : '#808080'}
              aria-label={t('instances.iconPreset.color.custom')}
              className="absolute inset-0 cursor-pointer opacity-0"
              onInput={(e) => onPick(e.currentTarget.value.toLowerCase())}
            />
          </label>
        </div>
      </div>
    </div>
  )
}

/** アイコンの色 */
function IconColorSection({ value, onChange, comfortable }: SectionProps) {
  const { t } = useTranslation()
  const presets = INSTANCE_ICON_COLOR_SWATCHES.map((swatch) => ({
    id: swatch.id,
    value: swatch.value,
    label: t(`instances.iconPreset.color.${swatch.id}`),
  }))
  return (
    <fieldset>
      <legend className={legendClass(comfortable)}>{t('instances.iconPreset.color')}</legend>
      <ColorPickerFields
        current={value.color}
        presets={presets}
        onPick={(hex) => onChange({ ...value, color: hex })}
        comfortable={comfortable}
      />
    </fieldset>
  )
}

/** 無地のカード背景の色。イラストを選んでいるあいだは出さない（色は保持して、無地に戻すと戻る） */
function PlainBackdropColorSection({ value, onChange, comfortable }: SectionProps) {
  const { t } = useTranslation()
  if (normalizeInstanceBackdrop(value.backdrop) !== 'plain') return null
  const current = plainBackdropColor(value.backdropColor)
  const presets: ColorSwatch[] = [
    {
      id: 'default',
      value: DEFAULT_PLAIN_BACKDROP_COLOR,
      label: t('instances.iconPreset.backdropColor.default'),
    },
    ...INSTANCE_ICON_COLOR_SWATCHES.map((swatch) => ({
      id: swatch.id,
      value: swatch.value,
      label: t(`instances.iconPreset.color.${swatch.id}`),
    })),
  ]
  return (
    <fieldset>
      <legend className={legendClass(comfortable)}>
        {t('instances.iconPreset.backdropColor')}
      </legend>
      <ColorPickerFields
        current={current}
        presets={presets}
        onPick={(hex) => onChange({ ...value, backdropColor: hex })}
        comfortable={comfortable}
      />
    </fieldset>
  )
}

/** カード背景。広いときは見本を大きく並べる。名前は読み上げだけ */
function IconBackdropSection({ value, onChange, comfortable }: SectionProps) {
  const { t } = useTranslation()
  // 旧 ID で保存されたものも現行デザインとして選択表示する
  const activeBackdrop = normalizeInstanceBackdrop(value.backdrop)
  return (
    <fieldset>
      <legend className={legendClass(comfortable)}>{t('instances.iconPreset.backdrop')}</legend>
      <div
        className={
          comfortable
            ? 'grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2.5 ui-short:grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] ui-short:gap-2'
            : 'flex flex-wrap gap-1.5'
        }
      >
        {INSTANCE_ICON_BACKDROPS.map((backdrop) => {
          const active = activeBackdrop === backdrop
          return (
            <button
              key={backdrop}
              type="button"
              aria-pressed={active}
              aria-label={t(`instances.iconPreset.backdrop.${backdrop}`)}
              className={[comfortable ? 'block min-w-0' : '', choiceClass(active)].join(' ')}
              onClick={() => onChange({ ...value, backdrop })}
            >
              <BackdropThumb
                kind={backdrop}
                color={value.backdropColor}
                comfortable={comfortable}
              />
              {active ? <SelectedMark /> : null}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

/**
 * 編集ダイアログの高さ。既定の 85vh だと最小ウィンドウ（960×540）で中身が入らないので、
 * 画面の高さ近くまで使う。低い画面では本文の上下余白も詰める（WideIconEditor の短い画面向けの縮小と対）。
 */
const ICON_EDITOR_PANEL_CLASS = '!h-[min(calc(100*var(--ui-vh)_-_4rem),46rem)]'
const ICON_EDITOR_BODY_CLASS = '!flex min-h-0 !overflow-hidden ui-short:!py-3'

/**
 * 横長のダイアログ用の 2 列。左は見本と細かい設定、右は広い選択肢や編集領域。
 * アプリのウィンドウ（高さ 720px 程度）ではスクロールせずに全部見える量にしてある。
 * それより低いときは左右それぞれが縦にスクロールする。
 */
function IconEditorColumns({ side, main }: { side: ReactNode; main: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 items-stretch gap-6 ui-short:gap-4">
      {/* スクロール領域は縁で内容を切るので、選択リング（外へ 4px）が欠けないよう四方に 6px の余白を取る（左は外へ出して位置を保つ） */}
      <div className="-ml-1.5 flex w-[18.5rem] shrink-0 flex-col gap-4 overflow-y-auto p-1.5 ui-short:w-[14.5rem] ui-short:gap-2">
        {side}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto border-l border-[var(--color-border)] pl-6 pr-1 ui-short:gap-2">
        {main}
      </div>
    </div>
  )
}

/** デザイン（形・色・カード背景のプリセット）の編集。左に見本と色、右に形とカード背景 */
function WideIconEditor({
  value,
  onChange,
  side,
  mainTop,
}: {
  value: InstanceIconPreset
  onChange: (next: InstanceIconPreset) => void
  /** 左列の上に置くもの（見本など） */
  side?: ReactNode
  /** 右列の上に置くもの（切り替えなど） */
  mainTop?: ReactNode
}) {
  const section = { value, onChange, comfortable: true }
  return (
    <IconEditorColumns
      side={
        <>
          {side}
          <IconColorSection {...section} />
          <PlainBackdropColorSection {...section} />
        </>
      }
      main={
        <>
          {mainTop}
          <IconVariantSection {...section} />
          <IconBackdropSection {...section} />
        </>
      }
    />
  )
}

type DialogProps = {
  open: boolean
  value: InstanceIconPreset
  onChange: (next: InstanceIconPreset) => void
  onClose: () => void
  onApply: () => void
}

export function InstanceIconPresetDialog({ open, value, onChange, onClose, onApply }: DialogProps) {
  const { t } = useTranslation()

  return (
    <Dialog
      open={open}
      title={t('instances.icon')}
      onClose={onClose}
      size="2xl"
      fixedHeight
      scrollable
      overlayClassName="z-[90]"
      panelClassName={ICON_EDITOR_PANEL_CLASS}
      contentClassName={ICON_EDITOR_BODY_CLASS}
      footer={
        <>
          <Button type="button" onClick={onClose}>
            {t('instances.cancel')}
          </Button>
          <Button type="button" variant="primary" onClick={onApply}>
            {t('instances.iconPreset.apply')}
          </Button>
        </>
      }
    >
      <WideIconEditor
        value={value}
        onChange={onChange}
        side={<InstanceCardPreview preset={value} />}
      />
    </Dialog>
  )
}

export type InstanceIconFilePick = {
  previewUrl: string
  bytes: number[]
  originalName: string
}

type CustomizeProps = {
  open: boolean
  preset: InstanceIconPreset
  image: InstanceIconFilePick | null
  onClose: () => void
  onApply: (next: { preset: InstanceIconPreset; image: InstanceIconFilePick | null }) => void
}

const ICON_ACCEPT = INSTANCE_ICON_EXTS.join(',')

type IconMode = 'design' | 'image'

/** 画像モードで編集中の元の画像。bytes は切り出さずにそのまま使うときの中身 */
type ImageSource = {
  url: string
  name: string
  bytes: number[]
  /** 呼び出し側から渡された既存の画像（範囲に触れなければ作り直さない） */
  existing: boolean
}

/** カード背景の種類（デザイン / 画像）の切り替え */
function IconModeSwitch({
  mode,
  onChange,
}: {
  mode: IconMode
  onChange: (next: IconMode) => void
}) {
  const { t } = useTranslation()
  const labelId = useId()
  const options: Array<{ id: IconMode; label: string; Icon: typeof IconPalette }> = [
    { id: 'design', label: t('instances.iconMode.design'), Icon: IconPalette },
    { id: 'image', label: t('instances.iconMode.image'), Icon: IconPhoto },
  ]
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--color-border)] pb-3 ui-short:pb-2">
      <span id={labelId} className="text-sm font-medium text-[var(--color-text-muted)]">
        {t('instances.iconMode')}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="inline-grid grid-cols-2 gap-1 rounded-[var(--radius-md)] bg-[color-mix(in_srgb,var(--color-text)_7%,transparent)] p-1"
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
          e.preventDefault()
          const next: IconMode = mode === 'design' ? 'image' : 'design'
          onChange(next)
          e.currentTarget.querySelector<HTMLButtonElement>(`[data-mode="${next}"]`)?.focus()
        }}
      >
        {options.map(({ id, label, Icon }) => {
          const active = mode === id
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              data-mode={id}
              className={[
                'flex min-w-32 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] px-4 py-1.5 text-sm outline-none transition-colors',
                'focus-visible:ring-2 focus-visible:ring-[var(--color-text)]',
                active
                  ? 'bg-[var(--color-surface)] font-medium text-[var(--color-text)] shadow-[0_1px_2px_rgb(0_0_0/0.14)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]',
              ].join(' ')}
              onClick={() => onChange(id)}
            >
              <Icon size={16} stroke={1.75} aria-hidden className="shrink-0" />
              {label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * アイコンとカード背景の編集。背景の種類で「デザイン」（形・色・背景プリセット）と
 * 「画像」（画像を選び、カードに使う範囲をその場で決める）を切り替える。
 * 画像の範囲は「適用」のときに切り出す（範囲が画像全体なら、元のファイルをそのまま使う）。
 */
export function InstanceIconCustomizeDialog({
  open,
  preset,
  image,
  onClose,
  onApply,
}: CustomizeProps) {
  const { t } = useTranslation()
  const fileRef = useRef<HTMLInputElement>(null)
  const [draftPreset, setDraftPreset] = useState(preset)
  const [mode, setMode] = useState<IconMode>(image ? 'image' : 'design')
  const [source, setSource] = useState<ImageSource | null>(null)
  /** 元の画像の大きさ（読み込みが終わった画像の url と組にして持つ） */
  const [natural, setNatural] = useState<{ url: string; size: ImageSize } | null>(null)
  const [rect, setRect] = useState<CropRect>({ x: 0, y: 0, w: 0 })
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const createdUrls = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!open) return
    setDraftPreset(preset)
    setMode(image ? 'image' : 'design')
    setSource(
      image
        ? { url: image.previewUrl, name: image.originalName, bytes: image.bytes, existing: true }
        : null,
    )
    setTouched(false)
    setBusy(false)
    setError('')
  }, [open, preset, image])

  // 画像の大きさを読み、範囲を最大の大きさで中央に置く
  const sourceUrl = source?.url ?? null
  useEffect(() => {
    if (!open || !sourceUrl) return
    let cancelled = false
    void loadImage(sourceUrl)
      .then((img) => {
        if (cancelled) return
        const size = { w: img.naturalWidth, h: img.naturalHeight }
        setNatural({ url: sourceUrl, size })
        setRect(initialCropRect(size))
      })
      .catch(() => {
        if (!cancelled) setError(t('instances.iconInvalid'))
      })
    return () => {
      cancelled = true
    }
  }, [open, sourceUrl, t])

  const size = source && natural?.url === source.url ? natural.size : null

  const revokeIfOwned = (url: string) => {
    if (!createdUrls.current.has(url)) return
    URL.revokeObjectURL(url)
    createdUrls.current.delete(url)
  }

  const discardOwnedExcept = (keepUrl: string | null) => {
    for (const url of [...createdUrls.current]) {
      if (url === keepUrl) continue
      URL.revokeObjectURL(url)
      createdUrls.current.delete(url)
    }
  }

  const close = () => {
    if (busy) return
    discardOwnedExcept(image?.previewUrl ?? null)
    onClose()
  }

  const pickFile = async (file: File | undefined) => {
    setError('')
    if (!file) return
    const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`
    if (!(INSTANCE_ICON_EXTS as readonly string[]).includes(ext)) {
      setError(t('instances.iconInvalid'))
      return
    }
    if (file.size > MAX_INSTANCE_ICON_BYTES) {
      setError(t('instances.iconTooLarge'))
      return
    }
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()))
    const url = URL.createObjectURL(file)
    createdUrls.current.add(url)
    if (source) revokeIfOwned(source.url)
    setSource({ url, name: file.name, bytes, existing: false })
    setTouched(false)
    setMode('image')
  }

  const apply = async () => {
    if (busy) return
    let nextImage: InstanceIconFilePick | null = null
    if (mode === 'image' && source) {
      const keepOriginal = !size || (source.existing && !touched) || isFullCrop(rect, size)
      if (keepOriginal) {
        nextImage = { previewUrl: source.url, bytes: source.bytes, originalName: source.name }
      } else {
        setBusy(true)
        setError('')
        try {
          const cropped = await cropToCardImage(source.url, rect, source.name)
          createdUrls.current.add(cropped.previewUrl)
          nextImage = {
            previewUrl: cropped.previewUrl,
            bytes: cropped.bytes,
            originalName: cropped.fileName,
          }
        } catch {
          setError(t('instances.iconCrop.failed'))
          return
        } finally {
          setBusy(false)
        }
      }
    }
    const keep = nextImage?.previewUrl ?? null
    discardOwnedExcept(keep)
    if (keep) createdUrls.current.delete(keep)
    onApply({ preset: draftPreset, image: nextImage })
  }

  const previewImage = mode === 'image' && source ? source.url : null
  const preview = (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-[var(--color-text-muted)]">
        {t('instances.iconCrop.preview')}
      </span>
      {mode === 'image' && !source ? (
        // 画像をまだ選んでいない（このままでは適用できない）ので、デザインの見本は出さない
        <div
          aria-hidden
          className={`grid ${CARD_ASPECT_CLASS} w-full place-items-center rounded-[var(--radius-lg)] border-2 border-dashed border-[var(--color-border)] text-[var(--color-text-muted)]`}
        >
          <IconPhoto size={24} stroke={1.5} />
        </div>
      ) : (
        <InstanceCardPreview
          preset={draftPreset}
          imageSrc={previewImage}
          imageCrop={previewImage && size ? { natural: size, rect } : undefined}
        />
      )}
    </div>
  )
  const modeSwitch = (
    <IconModeSwitch
      mode={mode}
      onChange={(next) => {
        setMode(next)
        setError('')
      }}
    />
  )
  const errorText = error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null
  const isGif = source?.name.toLowerCase().endsWith('.gif') ?? false

  return (
    <Dialog
      open={open}
      title={t('instances.iconCustomize')}
      onClose={close}
      size="2xl"
      compact
      fixedHeight
      scrollable
      overlayClassName="z-[90]"
      panelClassName={ICON_EDITOR_PANEL_CLASS}
      contentClassName={ICON_EDITOR_BODY_CLASS}
      footer={
        <>
          <Button type="button" onClick={close} disabled={busy}>
            {t('instances.cancel')}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={busy || (mode === 'image' && !source)}
            onClick={() => void apply()}
          >
            {t('instances.iconPreset.apply')}
          </Button>
        </>
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept={ICON_ACCEPT}
        className="hidden"
        onChange={(e) => {
          void pickFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {mode === 'design' ? (
        <WideIconEditor
          value={draftPreset}
          onChange={setDraftPreset}
          side={
            <>
              {preview}
              {errorText}
            </>
          }
          mainTop={modeSwitch}
        />
      ) : (
        <IconEditorColumns
          side={
            <>
              {preview}
              {source ? (
                <div className="flex min-w-0 flex-col gap-1 text-xs text-[var(--color-text-muted)]">
                  <span
                    className="truncate text-sm font-medium text-[var(--color-text)]"
                    title={source.name}
                  >
                    {source.name}
                  </span>
                  {size ? (
                    <span>
                      {size.w} × {size.h}
                    </span>
                  ) : null}
                  <span className="leading-relaxed">{t('instances.iconImage.formats')}</span>
                  {isGif ? (
                    <span className="leading-relaxed">{t('instances.iconImage.gifNote')}</span>
                  ) : null}
                </div>
              ) : null}
              {errorText}
            </>
          }
          main={
            <>
              {modeSwitch}
              {source ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-medium text-[var(--color-text-muted)]">
                      {t('instances.iconImage.range')}
                    </h3>
                    <Button
                      type="button"
                      className="whitespace-nowrap px-3"
                      disabled={busy}
                      onClick={() => fileRef.current?.click()}
                    >
                      <IconReplace size={16} stroke={1.75} />
                      {t('instances.iconImage.replace')}
                    </Button>
                  </div>
                  {size ? (
                    <ImageCropEditor
                      src={source.url}
                      natural={size}
                      rect={rect}
                      disabled={busy}
                      onChange={(next) => {
                        setRect(next)
                        setTouched(true)
                      }}
                    />
                  ) : (
                    <div className="min-h-40 flex-1 rounded-[var(--radius-md)] bg-[color-mix(in_srgb,var(--color-text)_8%,transparent)]" />
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="flex min-h-48 flex-1 flex-col items-center justify-center gap-3 rounded-[var(--radius-lg)] border-2 border-dashed border-[var(--color-border)] px-6 text-center outline-none transition-colors hover:border-[var(--color-accent)] hover:bg-[color-mix(in_srgb,var(--color-accent)_6%,transparent)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-text)]"
                  onClick={() => fileRef.current?.click()}
                >
                  <span className="grid size-14 place-items-center rounded-full bg-[color-mix(in_srgb,var(--color-accent)_14%,transparent)] text-[var(--color-accent)]">
                    <IconPhoto size={28} stroke={1.75} aria-hidden />
                  </span>
                  <span className="text-sm text-[var(--color-text)]">
                    {t('instances.iconImage.empty')}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-accent)] px-4 py-1.5 text-sm font-medium text-[var(--color-on-accent)]">
                    <IconUpload size={16} stroke={1.9} aria-hidden />
                    {t('instances.iconImage.pick')}
                  </span>
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {t('instances.iconImage.formats')}
                  </span>
                </button>
              )}
            </>
          }
        />
      )}
    </Dialog>
  )
}

export function isDefaultIconPreset(preset: InstanceIconPreset | null | undefined): boolean {
  if (!preset) return true
  return (
    preset.variant === DEFAULT_INSTANCE_ICON_PRESET.variant &&
    preset.color.toLowerCase() === DEFAULT_INSTANCE_ICON_PRESET.color &&
    normalizeInstanceBackdrop(preset.backdrop) === DEFAULT_INSTANCE_ICON_PRESET.backdrop &&
    plainBackdropColor(preset.backdropColor) === DEFAULT_PLAIN_BACKDROP_COLOR
  )
}

export function sameIconPreset(a: InstanceIconPreset, b: InstanceIconPreset): boolean {
  return (
    a.variant === b.variant &&
    a.color.toLowerCase() === b.color.toLowerCase() &&
    normalizeInstanceBackdrop(a.backdrop) === normalizeInstanceBackdrop(b.backdrop) &&
    plainBackdropColor(a.backdropColor) === plainBackdropColor(b.backdropColor)
  )
}
