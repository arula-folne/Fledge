import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IconDownload, IconRefresh } from '@tabler/icons-react'
import {
  APP_VERSION,
  type ProgressEvent,
  type UpdateChannel,
  type UpdateCheckResult,
} from '@fledge/shared'
import { fledgeApi } from '../../api/fledgeApi'
import { createProgressThrottler } from '../../features/launch/progressThrottle'
import { Dialog } from '../ui/Dialog'
import { Button } from '../ui/Button'
import { CircularProgress } from '../ui/CircularProgress'
import { HoverTip } from '../ui/HoverTip'
import { MarkdownBody } from '../../features/content/MarkdownBody'

type PromptState = {
  channel: UpdateChannel
  result: UpdateCheckResult
}

type ApplyPhase = 'idle' | 'downloading' | 'preparing' | 'restarting'
type CheckFeedback = 'up-to-date' | 'failed' | null

/**
 * 1 サイクル（複数回転）の時間。整数サイクルで止めて静止向きと揃える。
 * ease-out なので初速がやや速く、終わりに向けてゆるやかに減速する。
 */
const REFRESH_SPIN_DURATION_MS = 1100
/** 1 サイクルの回転数（反時計回り） */
const REFRESH_SPIN_TURNS = 2
/** 初速やや速め → 後半ゆっくり（眺めやすい減速） */
const REFRESH_SPIN_EASING = 'cubic-bezier(0.08, 0.7, 0.2, 1)'

/**
 * a / b / c / ut / up は GitHub プレリリースのため /releases/latest では見えない。
 * これらのビルドでは prerelease チャネルを見る。
 */
function updateChannelForBuild(): UpdateChannel {
  return /(?:a|b|c|ut|up)$/i.test(APP_VERSION) ? 'prerelease' : 'stable'
}

/**
 * ヘッダー右: 更新確認ボタンと、新しい版があるときの案内。
 */
export function UpdateAvailableBanner() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const channel = updateChannelForBuild()
  const [prompt, setPrompt] = useState<PromptState | null>(null)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [phase, setPhase] = useState<ApplyPhase>('idle')
  const [percent, setPercent] = useState(0)
  const [checkFeedback, setCheckFeedback] = useState<CheckFeedback>(null)
  const [checking, setChecking] = useState(false)
  const refreshIconRef = useRef<SVGSVGElement | null>(null)
  const refreshSpinRef = useRef<Animation | null>(null)
  const bootRetryDoneRef = useRef(false)
  const failedNoticeShownRef = useRef(false)

  const updateQuery = useQuery({
    queryKey: ['updater', 'check', channel],
    queryFn: () => fledgeApi.updater.check(channel),
    staleTime: 12 * 1000,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
  })

  const startupQuery = useQuery({
    queryKey: ['app-startup-info'],
    queryFn: () => fledgeApi.app.getStartupInfo(),
    staleTime: Infinity,
  })

  // 起動直後の一瞬失敗 / 古い up-to-date を拾ったとき、1 回だけ force で取り直す
  useEffect(() => {
    if (bootRetryDoneRef.current) return
    if (updateQuery.isLoading || updateQuery.isFetching || !updateQuery.isFetched) return

    const alreadyAvailable =
      updateQuery.data?.status === 'available' && Boolean(updateQuery.data.nextVersion)
    bootRetryDoneRef.current = true
    if (alreadyAvailable) return

    const timer = window.setTimeout(() => {
      void fledgeApi.updater.check(channel, { force: true }).then(
        (result) => queryClient.setQueryData(['updater', 'check', channel], result),
        () => undefined,
      )
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [
    channel,
    queryClient,
    updateQuery.data,
    updateQuery.isFetched,
    updateQuery.isFetching,
    updateQuery.isLoading,
  ])

  useEffect(() => {
    const deliver = createProgressThrottler((e: ProgressEvent) => {
      if (e.scope !== 'updater' || e.jobId !== 'app-updater') return
      if (e.messageKey === 'updater.downloading') {
        setPhase('downloading')
        const next =
          typeof e.percent === 'number' ? e.percent : e.total > 0 ? (e.current / e.total) * 100 : 0
        setPercent((prev) => {
          const rounded = Math.round(next)
          return Math.round(prev) === rounded ? prev : rounded
        })
      } else if (e.messageKey === 'updater.preparing') {
        setPhase('preparing')
        setPercent(100)
      } else if (e.messageKey === 'updater.restarting') {
        setPhase('restarting')
        setPercent(100)
      }
    }, 280)
    return fledgeApi.on.progress(deliver)
  }, [])

  useEffect(() => {
    if (!checkFeedback) return
    const timer = window.setTimeout(() => setCheckFeedback(null), 3200)
    return () => window.clearTimeout(timer)
  }, [checkFeedback])

  const applyMutation = useMutation({
    mutationFn: () => fledgeApi.updater.apply(channel),
    onMutate: () => {
      setApplyError(null)
      setPhase('downloading')
      setPercent(0)
    },
    onSuccess: () => {
      // ダウンロード完了後に本体が終了する。ダイアログは再起動案内のまま残す
      setPhase('restarting')
      setPercent(100)
    },
    onError: (err) => {
      const key = err instanceof Error ? err.message : String(err)
      setApplyError(key.startsWith('updater.') ? t(key) : t('updater.applyFailed'))
      setPhase('idle')
      setPercent(0)
    },
  })

  const update = updateQuery.data
  const showUpdate = update?.status === 'available' && Boolean(update.nextVersion)
  const applying = applyMutation.isPending || phase === 'restarting'

  const openDialog = (result: UpdateCheckResult) => {
    if (applying) return
    setApplyError(null)
    setPhase('idle')
    setPercent(0)
    setPrompt({ channel, result })
  }

  // 前回の更新が適用されず旧版のまま起動した: 黙って放置せず、その場で再試行を促す
  const updateFailed = startupQuery.data?.updateFailed
  useEffect(() => {
    if (failedNoticeShownRef.current || !updateFailed || !showUpdate || !update) return
    if (applying || prompt) return
    failedNoticeShownRef.current = true
    setPhase('idle')
    setPercent(0)
    setPrompt({ channel, result: update })
    setApplyError(t('updater.previousAttemptFailed'))
  }, [applying, channel, prompt, showUpdate, t, update, updateFailed])
  const closeDialog = () => {
    if (applying) return
    setPrompt(null)
  }

  const stopRefreshSpin = async () => {
    const anim = refreshSpinRef.current
    refreshSpinRef.current = null
    if (!anim) return
    const current =
      typeof anim.currentTime === 'number' && Number.isFinite(anim.currentTime)
        ? anim.currentTime
        : 0
    const cycles = Math.max(1, Math.ceil(current / REFRESH_SPIN_DURATION_MS))
    const effect = anim.effect
    if (effect && 'updateTiming' in effect) {
      effect.updateTiming({ iterations: cycles })
    }
    try {
      await anim.finished
    } catch {
      /* cancel 時は無視 */
    }
    anim.cancel()
  }

  const handleManualCheck = async () => {
    if (checking || applying) return
    setCheckFeedback(null)
    setChecking(true)

    refreshSpinRef.current?.cancel()
    const icon = refreshIconRef.current
    if (icon) {
      refreshSpinRef.current = icon.animate(
        [{ transform: 'rotate(0deg)' }, { transform: `rotate(${-360 * REFRESH_SPIN_TURNS}deg)` }],
        {
          duration: REFRESH_SPIN_DURATION_MS,
          iterations: Infinity,
          easing: REFRESH_SPIN_EASING,
        },
      )
    }

    try {
      const [result] = await Promise.all([
        fledgeApi.updater.check(channel, { force: true }),
        fledgeApi.news.list({ force: true }).then(
          (items) => {
            queryClient.setQueryData(['news'], items)
          },
          () => {
            /* お知らせ取得失敗は更新確認結果を阻害しない */
          },
        ),
      ])
      queryClient.setQueryData(['updater', 'check', channel], result)
      // 更新ありのときはダイアログを開かずバッジ表示のみ（クリックで開く）
      if (result.status === 'up-to-date') {
        setCheckFeedback('up-to-date')
      } else if (result.status !== 'available' || !result.nextVersion) {
        setCheckFeedback('failed')
      }
    } catch {
      setCheckFeedback('failed')
    } finally {
      await stopRefreshSpin()
      setChecking(false)
    }
  }

  const nextVersion = prompt?.result.nextVersion ?? update?.nextVersion ?? ''

  const phaseLabel =
    phase === 'downloading'
      ? t('updater.downloading')
      : phase === 'preparing'
        ? t('updater.preparing')
        : phase === 'restarting'
          ? t('updater.restarting')
          : null

  const checkTitle = checking
    ? t('header.checkForUpdatesChecking')
    : checkFeedback === 'up-to-date'
      ? t('header.updateUpToDate')
      : checkFeedback === 'failed'
        ? t('header.updateCheckFailed')
        : t('header.checkForUpdates')

  return (
    <>
      <div className="flex min-w-0 shrink-0 items-center gap-1.5">
        {showUpdate && update?.nextVersion && !applying ? (
          <HoverTip label={t('header.updateAvailable')} delayMs={280}>
            <button
              type="button"
              className="flex min-w-0 items-center gap-1.5 rounded-full border border-[var(--color-accent)]/35 bg-[var(--color-accent)]/10 px-3 py-1 text-[11px] font-medium leading-none text-[var(--color-accent)] transition hover:bg-[var(--color-accent)]/18"
              aria-label={t('header.updateAvailable')}
              onClick={() => openDialog(update)}
            >
              <IconDownload size={13} stroke={1.75} className="shrink-0" aria-hidden />
              <span className="truncate">{t('header.updateAvailable')}</span>
            </button>
          </HoverTip>
        ) : null}

        {!applying ? (
          <HoverTip label={checkTitle} delayMs={280}>
            <button
              type="button"
              className={[
                'flex size-8 shrink-0 items-center justify-center rounded-full border transition-[color,background-color,border-color] duration-300',
                checking
                  ? 'border-[var(--color-accent)]/45 bg-[var(--color-accent)]/12 text-[var(--color-accent)]'
                  : checkFeedback === 'failed'
                    ? 'border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 text-[var(--color-danger)]'
                    : checkFeedback === 'up-to-date'
                      ? 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]',
              ].join(' ')}
              aria-label={checkTitle}
              disabled={checking}
              onClick={() => void handleManualCheck()}
            >
              <IconRefresh
                ref={refreshIconRef}
                size={16}
                stroke={1.75}
                className="transition-colors duration-300"
                aria-hidden
              />
            </button>
          </HoverTip>
        ) : null}
      </div>

      <Dialog
        open={Boolean(prompt) || applying}
        title={t('header.updatePromptTitle')}
        onClose={closeDialog}
        size="xl"
        scrollable
        backdrop="soft"
        dismissible={!applying}
        footer={
          applying ? null : (
            <>
              <Button type="button" onClick={closeDialog}>
                {t('header.updateNo')}
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={!prompt}
                onClick={() => applyMutation.mutate()}
              >
                {t('header.updateYes')}
              </Button>
            </>
          )
        }
      >
        <div className="space-y-4 text-left text-[15px] leading-relaxed text-[var(--color-text)]">
          <p className="font-medium">
            {t('header.updatePromptVersion', { from: APP_VERSION, to: nextVersion })}
          </p>

          {applying ? (
            <div className="flex flex-col items-center gap-4 py-4">
              <CircularProgress
                percent={percent > 0 ? percent : 0}
                size={88}
                strokeWidth={5}
                labelClassName="text-sm font-medium"
              />
              <div className="space-y-1.5 text-center">
                <p className="font-medium">{phaseLabel}</p>
                <p className="text-sm text-[var(--color-text-muted)]">
                  {phase === 'restarting' ? t('updater.restartingHint') : t('updater.progressHint')}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-sm font-medium text-[var(--color-text-muted)]">
                  {t('header.updateChangelog')}
                </p>
                {prompt?.result.releaseNotes?.trim() ? (
                  <div className="max-h-[min(calc(55*var(--ui-vh)),28rem)] overflow-auto pr-1">
                    <MarkdownBody
                      text={prompt.result.releaseNotes.trim()}
                      className="changelog-plain text-[15px] leading-relaxed"
                    />
                  </div>
                ) : (
                  <p className="text-[var(--color-text-muted)]">
                    {t('header.updateChangelogEmpty')}
                  </p>
                )}
              </div>
              <p className="text-sm text-[var(--color-text-muted)]">
                {t('header.updatePromptConfirm')}
              </p>
            </>
          )}

          {applyError ? <p className="text-[var(--color-danger)]">{applyError}</p> : null}
        </div>
      </Dialog>
    </>
  )
}
