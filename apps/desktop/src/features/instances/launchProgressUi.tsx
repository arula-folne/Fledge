/** 起動プログレス — ウィンドウ幅に応じて clamp で統一スケール */
export const LAUNCH_PROGRESS_WIDTH = 'w-[clamp(22rem,calc(32*var(--ui-vw)),30rem)]'
export const LAUNCH_PROGRESS_SLOT =
  'flex min-h-[1.375rem] flex-col justify-center ' + LAUNCH_PROGRESS_WIDTH

const MESSAGE =
  'text-[clamp(10px,calc(9px_+_0.2*var(--ui-vw)),12px)] leading-snug text-[var(--color-text-muted)]'
const TRACK =
  'h-[clamp(3px,calc(2px_+_0.25*var(--ui-vw)),5px)] overflow-hidden rounded-full bg-[var(--color-accent-soft)]'
const FILL =
  'h-full rounded-full bg-[var(--color-accent)] transition-[width] duration-300 ease-out motion-reduce:transition-none'

type IndicatorProps = {
  message: string
  percent: number
  compact?: boolean
}

export function LaunchProgressIndicator({ message, percent, compact = false }: IndicatorProps) {
  const rounded = Number.isFinite(percent) ? Math.round(Math.min(100, Math.max(0, percent))) : 0
  const width = Math.max(4, rounded)
  return (
    <div className="space-y-1">
      <div className={[MESSAGE, compact ? 'break-words' : ''].filter(Boolean).join(' ')}>
        {message}
      </div>
      <div className={TRACK}>
        <div className={FILL} style={{ width: `${width}%` }} />
      </div>
    </div>
  )
}
