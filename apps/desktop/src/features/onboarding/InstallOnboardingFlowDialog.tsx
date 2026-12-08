import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getFledgeUiScaleRoot } from '../../components/layout/fledgeUiScaleRoot'
import { useTranslation } from 'react-i18next'
import { fledgeApi } from '../../api/fledgeApi'
import { Button } from '../../components/ui/Button'
import { useInstallOnboardingStore } from '../../stores/appStores'
import { type InstallOnboardingFlowStep } from './installOnboardingSteps'

const SCENE_FADE_MS = 220

type Props = {
  open: boolean
  onClose: () => void
  /** 初回インストール時のみ true — 完了時に settings へ保存 */
  persistOnComplete?: boolean
  dismissible?: boolean
}

/**
 * 初回ようこそ／利用規約／チュートリアル確認。
 * ダイアログ枠は使わず、背景ぼかし＋テキスト中心のオーバーレイにする。
 */
export function InstallOnboardingFlowDialog({
  open,
  onClose,
  persistOnComplete = false,
  dismissible = false,
}: Props) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const startInteractive = useInstallOnboardingStore((s) => s.startInteractive)
  const [displayStep, setDisplayStep] = useState<InstallOnboardingFlowStep>({ kind: 'welcome' })
  const [sceneVisible, setSceneVisible] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const titleId = useId()
  const fadeTimerRef = useRef<number | null>(null)

  const goStep = (next: InstallOnboardingFlowStep) => {
    setSceneVisible(false)
    if (fadeTimerRef.current != null) window.clearTimeout(fadeTimerRef.current)
    fadeTimerRef.current = window.setTimeout(() => {
      setDisplayStep(next)
      requestAnimationFrame(() => {
        requestAnimationFrame(() => setSceneVisible(true))
      })
      fadeTimerRef.current = null
    }, SCENE_FADE_MS)
  }

  useEffect(() => {
    if (!open) return
    setDisplayStep({ kind: 'welcome' })
    setSceneVisible(true)
    setError(null)
  }, [open])

  useEffect(
    () => () => {
      if (fadeTimerRef.current != null) window.clearTimeout(fadeTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  useEffect(() => {
    if (!open || !dismissible) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, dismissible, onClose])

  const completeMutation = useMutation({
    mutationFn: async () => {
      if (persistOnComplete) {
        return fledgeApi.settings.set({
          installOnboardingCompleted: true,
          termsAcceptedInApp: true,
          privacyNoticeAcknowledged: true,
        })
      }
      return null
    },
    onMutate: () => setError(null),
    onSuccess: (next) => {
      if (persistOnComplete) {
        if (!next || next.installOnboardingCompleted !== true) {
          setError(t('onboarding.saveError'))
          return
        }
        queryClient.setQueryData(['settings'], next)
      }
      onClose()
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : String(err))
    },
  })

  if (!open) return null

  const finish = () => {
    if (completeMutation.isPending) return
    if (persistOnComplete) {
      completeMutation.mutate()
      return
    }
    onClose()
  }

  const beginInteractive = () => {
    startInteractive({ persistOnComplete })
  }

  const actions = (() => {
    switch (displayStep.kind) {
      case 'welcome':
        return (
          <Button
            variant="primary"
            type="button"
            disabled={!sceneVisible}
            onClick={() => goStep({ kind: 'terms' })}
          >
            {t('onboarding.next')}
          </Button>
        )
      case 'terms':
        return (
          <Button
            variant="primary"
            type="button"
            disabled={!sceneVisible}
            onClick={() => goStep({ kind: 'tutorial-offer' })}
          >
            {t('onboarding.termsAgree')}
          </Button>
        )
      case 'tutorial-offer':
        return (
          <div className="flex flex-wrap justify-center gap-3">
            <Button
              variant="secondary"
              type="button"
              disabled={completeMutation.isPending || !sceneVisible}
              onClick={finish}
            >
              {t('onboarding.tutorialNo')}
            </Button>
            <Button
              variant="primary"
              type="button"
              disabled={completeMutation.isPending || !sceneVisible}
              onClick={beginInteractive}
            >
              {t('onboarding.tutorialYes')}
            </Button>
          </div>
        )
      default:
        return null
    }
  })()

  const body = (() => {
    switch (displayStep.kind) {
      case 'welcome':
        // 言語設定に関わらず英語固定（ブランドメッセージ）
        return (
          <div className="flex flex-col items-center gap-3 text-center">
            <h2
              id={titleId}
              className="text-3xl font-medium tracking-tight text-[var(--color-text)] drop-shadow-sm sm:text-4xl"
            >
              Welcome to Fledge !
            </h2>
            <p className="max-w-md text-base text-[var(--color-text-muted)] sm:text-lg">
              Thanks for installing!
            </p>
          </div>
        )
      case 'terms':
        return (
          <div className="mx-auto max-h-[min(calc(60*var(--ui-vh)),28rem)] max-w-2xl space-y-3 overflow-y-auto text-left text-sm leading-relaxed text-[var(--color-text)]">
            <h2 id={titleId} className="text-center text-xl font-medium text-[var(--color-text)]">
              {t('onboarding.termsTitle')}
            </h2>
            {t('onboarding.termsBody')
              .split('\n\n')
              .map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            <p className="text-xs text-[var(--color-text-muted)]">
              {t('onboarding.termsFullLink')}{' '}
              <a
                href="https://github.com/arula-folne/Fledge/blob/main/TERMS.md"
                className="underline underline-offset-2 hover:opacity-90"
                target="_blank"
                rel="noreferrer"
              >
                TERMS.md
              </a>
            </p>
          </div>
        )
      case 'tutorial-offer':
        return (
          <div className="flex max-w-md flex-col items-center gap-3 text-center">
            <h2 id={titleId} className="text-2xl font-medium text-[var(--color-text)]">
              {t('onboarding.tutorialOfferTitle')}
            </h2>
            <p className="text-sm leading-relaxed text-[var(--color-text-muted)]">
              {t('onboarding.tutorialOfferBody')}
            </p>
          </div>
        )
      default:
        return null
    }
  })()

  return createPortal(
    <div
      className="absolute inset-0 z-[95] flex items-center justify-center p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <button
        type="button"
        aria-label={dismissible ? t('common.close') : undefined}
        tabIndex={dismissible ? 0 : -1}
        className="absolute inset-0 backdrop-blur-md backdrop-saturate-150"
        onClick={dismissible ? onClose : undefined}
      />
      <div
        className="relative z-[1] flex w-full max-w-3xl flex-col items-center gap-8 transition-opacity ease"
        style={{
          opacity: sceneVisible ? 1 : 0,
          transitionDuration: `${SCENE_FADE_MS}ms`,
        }}
      >
        {body}
        <div className="flex w-full flex-col items-center gap-2">
          {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}
          {actions}
        </div>
      </div>
    </div>,
    getFledgeUiScaleRoot(),
  )
}
