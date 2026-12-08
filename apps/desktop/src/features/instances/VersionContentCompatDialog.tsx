import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  loaderToContentFilters,
  pickPreferredContentVersion,
  type InstalledContent,
  type Loader,
} from '@fledge/shared'
import { fledgeApi } from '../../api/fledgeApi'
import { Button } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { asCatalogProvider } from '../content/contentCatalogProviders'
import { mapWithConcurrency } from '../../utils/mapWithConcurrency'

export type CompatUpdatable = {
  item: InstalledContent
  versionId: string
  versionNumber: string
}

export type CompatPlan = {
  updatable: CompatUpdatable[]
  incompatible: InstalledContent[]
  unchanged: number
  skipped: number
}

type Props = {
  open: boolean
  instanceId: string
  minecraftVersion: string
  loader: Loader
  /** 表示用（例: Fabric） */
  loaderLabel: string
  opsLocked: boolean
  pending: boolean
  onClose: () => void
  onApply: (plan: CompatPlan) => void
}

async function scanCompat(input: {
  instanceId: string
  minecraftVersion: string
  loader: Loader
}): Promise<CompatPlan> {
  const loaders = loaderToContentFilters(input.loader)
  const installed = await fledgeApi.content.listInstalled(input.instanceId)
  const updatable: CompatUpdatable[] = []
  const incompatible: InstalledContent[] = []
  let unchanged = 0
  let skipped = 0

  for (const item of installed) {
    if (item.provider === 'local' || item.projectId.startsWith('pack:')) {
      skipped += 1
      continue
    }
    const useLoaders = item.category === 'mod' || item.category === 'modpack'
    try {
      const versions = await fledgeApi.content.listVersions({
        projectId: item.projectId,
        provider: asCatalogProvider(item.provider),
        gameVersion: input.minecraftVersion,
        loaders: useLoaders ? loaders : [],
      })
      const compatible = pickPreferredContentVersion(versions)
      if (!compatible) {
        incompatible.push(item)
        continue
      }
      if (compatible.id === item.versionId) {
        unchanged += 1
        continue
      }
      updatable.push({
        item,
        versionId: compatible.id,
        versionNumber: compatible.versionNumber,
      })
    } catch {
      incompatible.push(item)
    }
  }

  return { updatable, incompatible, unchanged, skipped }
}

export function VersionContentCompatDialog({
  open,
  instanceId,
  minecraftVersion,
  loader,
  loaderLabel,
  opsLocked,
  pending,
  onClose,
  onApply,
}: Props) {
  const { t } = useTranslation()
  const [scanning, setScanning] = useState(false)
  const [plan, setPlan] = useState<CompatPlan | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setPlan(null)
      setScanError(null)
      setScanning(false)
      return
    }
    let cancelled = false
    setScanning(true)
    setPlan(null)
    setScanError(null)
    void scanCompat({ instanceId, minecraftVersion, loader })
      .then((next) => {
        if (cancelled) return
        setPlan(next)
      })
      .catch((err) => {
        if (cancelled) return
        setScanError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setScanning(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, instanceId, minecraftVersion, loader])

  const incompatiblePreview = (plan?.incompatible ?? []).slice(0, 8)
  const moreCount = Math.max(0, (plan?.incompatible.length ?? 0) - incompatiblePreview.length)
  const needsAction = Boolean(
    plan && (plan.updatable.length > 0 || plan.incompatible.some((item) => item.enabled)),
  )

  const confirmLabel = !plan
    ? t('instances.versionChange.updateContent')
    : plan.updatable.length > 0 && plan.incompatible.some((item) => item.enabled)
      ? t('instances.versionChange.updateAndDisable')
      : plan.updatable.length > 0
        ? t('instances.versionChange.updateContent')
        : plan.incompatible.some((item) => item.enabled)
          ? t('instances.versionChange.disableIncompatible')
          : t('common.close')

  return (
    <Dialog
      open={open}
      title={t('instances.versionChange.contentTitle')}
      onClose={() => {
        if (pending || scanning) return
        onClose()
      }}
      dismissible={!pending && !scanning}
      overlayClassName="z-[90]"
      size="md"
      scrollable
      footer={
        <>
          <Button type="button" disabled={pending || scanning} onClick={onClose}>
            {t('instances.versionChange.keepContent')}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={pending || scanning || opsLocked || !plan || Boolean(scanError)}
            onClick={() => {
              if (!plan || opsLocked) return
              if (!needsAction) {
                onClose()
                return
              }
              onApply(plan)
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed text-[var(--color-text)]">
        <p className="whitespace-pre-line">
          {opsLocked
            ? t('content.opsLockedPreparing')
            : t('instances.versionChange.contentBody', {
                game: minecraftVersion,
                loader: loaderLabel,
              })}
        </p>
        {scanning ? (
          <p className="text-[var(--color-text-muted)]">{t('instances.versionChange.scanning')}</p>
        ) : null}
        {scanError ? <p className="text-[var(--color-danger)]">{scanError}</p> : null}
        {plan && !scanning ? (
          <div className="space-y-2 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)]/40 px-3 py-2.5">
            <p>
              {t('instances.versionChange.compatSummary', {
                updatable: plan.updatable.length,
                incompatible: plan.incompatible.length,
                ok: plan.unchanged,
              })}
            </p>
            {plan.incompatible.length > 0 ? (
              <div className="space-y-1">
                <p className="font-medium text-[var(--color-text)]">
                  {t('instances.versionChange.incompatibleList')}
                </p>
                <ul className="list-disc space-y-0.5 pl-4 text-[var(--color-text-muted)]">
                  {incompatiblePreview.map((item) => (
                    <li key={item.id} className="truncate">
                      {item.name}
                    </li>
                  ))}
                </ul>
                {moreCount > 0 ? (
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {t('instances.versionChange.incompatibleMore', { count: moreCount })}
                  </p>
                ) : null}
                <p className="text-xs text-[var(--color-text-muted)]">
                  {t('instances.versionChange.disableHint')}
                </p>
              </div>
            ) : (
              <p className="text-xs text-[var(--color-text-muted)]">
                {t('instances.versionChange.allCompatible')}
              </p>
            )}
          </div>
        ) : null}
      </div>
    </Dialog>
  )
}

/** 互換プランを適用（更新キュー + 非互換の無効化） */
export async function applyCompatPlan(
  instanceId: string,
  minecraftVersion: string,
  loader: Loader,
  plan: CompatPlan,
): Promise<void> {
  const loaders = loaderToContentFilters(loader)
  for (const item of plan.incompatible) {
    if (!item.enabled) continue
    await fledgeApi.content.setEnabled(instanceId, item.id, false)
  }
  const results = await mapWithConcurrency(plan.updatable, 2, (target) => {
    const useLoaders = target.item.category === 'mod' || target.item.category === 'modpack'
    return fledgeApi.content.install({
      instanceId,
      provider: target.item.provider,
      projectId: target.item.projectId,
      category: target.item.category,
      versionId: target.versionId,
      gameVersion: minecraftVersion,
      loaders: useLoaders ? loaders : [],
    })
  })
  if (results.some((r) => r.status === 'rejected')) {
    throw new Error('Some content updates failed to queue')
  }
}
