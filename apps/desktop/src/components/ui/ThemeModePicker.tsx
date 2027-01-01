import { useEffect, useState, type CSSProperties } from 'react'
import {
  IconCircleLetterD,
  IconDeviceDesktop,
  IconMoon,
  IconPalette,
  IconSun,
} from '@tabler/icons-react'
import type { ThemeMode } from '@fledge/shared'
import { STANDARD_THEME_COLORS } from '../../styles/theme'

type Props = {
  /** null のとき未選択（シーズンテーマ使用中など） */
  value: ThemeMode | null
  labels: Record<ThemeMode, string>
  onChange: (mode: ThemeMode) => void
}

const ORDER: ThemeMode[] = ['light', 'dark', 'oled', 'color', 'system']

const MODE_ICON = {
  dark: IconMoon,
  light: IconSun,
  color: IconPalette,
  oled: IconCircleLetterD,
  system: IconDeviceDesktop,
} as const

const SKEW = 12

const COLOR_RAINBOW =
  'linear-gradient(135deg, #ff4d6d 0%, #ff9f1c 22%, #ffd60a 40%, #2ec4b6 58%, #4cc9f0 76%, #7b2cbf 100%)'

function rgbCss(c: { r: number; g: number; b: number }): string {
  return `rgb(${c.r}, ${c.g}, ${c.b})`
}

function previewBg(mode: ThemeMode): string {
  const light = rgbCss(STANDARD_THEME_COLORS.light.pageBg)
  const dark = rgbCss(STANDARD_THEME_COLORS.dark.pageBg)
  switch (mode) {
    case 'light':
      return light
    case 'dark':
      return dark
    case 'oled':
      return rgbCss(STANDARD_THEME_COLORS.oled.pageBg)
    case 'system':
      return `linear-gradient(90deg, ${dark} 0 50%, ${light} 50% 100%)`
    case 'color':
      return COLOR_RAINBOW
  }
}

export function ThemeModePicker({ value, labels, onChange }: Props) {
  const [pending, setPending] = useState<ThemeMode | null>(null)
  const current = pending ?? value

  useEffect(() => {
    // シーズン側へ切り替わった／確定したら pending を捨てて排他表示を保つ
    if (value === null || (pending !== null && value === pending)) {
      setPending(null)
    }
  }, [value, pending])

  return (
    <div className="w-full overflow-x-clip px-2" role="radiogroup" aria-label="theme">
      <div className="flex w-full gap-2.5">
        {ORDER.map((mode) => {
          const selected = current === mode
          const Icon = MODE_ICON[mode]
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={labels[mode]}
              onClick={() => {
                setPending(mode)
                onChange(mode)
              }}
              className={[
                'relative h-[108px] min-w-0 flex-1',
                'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-selection)]',
              ].join(' ')}
            >
              <div
                className={[
                  'pointer-events-none absolute inset-y-0 inset-x-[4%] flex overflow-hidden rounded-[18px]',
                  'transition-[box-shadow,filter]',
                  selected
                    ? 'z-[1] shadow-[0_0_0_2px_var(--color-selection)]'
                    : mode === 'oled'
                      ? 'shadow-[inset_0_0_0_1px_rgba(255,255,255,0.25)]'
                      : 'shadow-[inset_0_0_0_1px_rgba(0,0,0,0.2)]',
                ].join(' ')}
                style={
                  {
                    transform: `skewX(-${SKEW}deg)`,
                    background: previewBg(mode),
                    backfaceVisibility: 'hidden',
                  } satisfies CSSProperties
                }
              >
                <div
                  className="flex h-full w-[130%] flex-col justify-end"
                  style={{
                    transform: `skewX(${SKEW}deg)`,
                    marginLeft: '-15%',
                  }}
                >
                  <div className="flex items-center justify-center gap-1 bg-black/55 px-1 py-2 backdrop-blur-[1px]">
                    <span
                      className={[
                        'grid size-3.5 shrink-0 place-items-center rounded-full border-2',
                        selected ? 'border-[var(--color-selection)]' : 'border-white/85',
                      ].join(' ')}
                      aria-hidden
                    >
                      {selected ? (
                        <span className="size-1.5 rounded-full bg-[var(--color-selection)]" />
                      ) : null}
                    </span>
                    <span className="truncate text-[11px] font-medium leading-none text-white">
                      {labels[mode]}
                    </span>
                    <Icon size={13} stroke={1.75} className="shrink-0 text-white/95" aria-hidden />
                  </div>
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
