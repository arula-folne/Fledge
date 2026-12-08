import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { IconChevronLeft, IconChevronDown, IconChevronUp, IconPlus } from '@tabler/icons-react'
import {
  LIBRARY_CARD_GAP_REM,
  LIBRARY_CARD_SIZE_DEFAULT,
  LibrarySortModeSchema,
  libraryCardFillWidthRem,
  libraryCardWidthRem,
  moveLibraryInstanceOrder,
  reconcileLibraryInstanceOrder,
  type InstanceProfile,
  type LibrarySortMode,
  type Settings,
} from '@fledge/shared'
import { fledgeApi } from '../../api/fledgeApi'
import { getLocalRect } from '../../components/layout/fledgeUiScaleRoot'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { HoverTip } from '../../components/ui/HoverTip'
import { Select } from '../../components/ui/Select'
import { ExportMrpackDialog } from '../content/ExportMrpackDialog'
import { InstanceCreationFlow } from './InstanceCreationFlow'
import { InstanceCard, type InstanceMenuPoint } from './InstanceCard'
import { InstanceContextMenu, type InstanceContextMenuState } from './InstanceContextMenu'
import { sortLibraryInstances } from './sortLibraryInstances'
import { useInstanceCreateStore, useUiStore } from '../../stores/appStores'
import { useDebugStore } from '../../stores/debugStore'

const SORT_MODES: LibrarySortMode[] = ['lastPlayed', 'name', 'nameDesc', 'created', 'manual']

const IS_DEV = import.meta.env.DEV

/** 開発デバッグ用の仮インスタンス */
const DEV_LIBRARY_PLACEHOLDERS: InstanceProfile[] = Array.from({ length: 9 }, (_, i) => {
  const n = i + 1
  return {
    id: `__dev_placeholder_${n}`,
    name: `仮インスタンス ${n}`,
    createdAt: new Date(2026, 0, n).toISOString(),
    lastPlayedAt: n % 3 === 0 ? new Date(2026, 8, n).toISOString() : undefined,
    minecraftVersion: n % 2 === 0 ? '1.21.1' : '1.20.1',
    loader: n % 3 === 0 ? 'fabric' : n % 3 === 1 ? 'neoforge' : 'vanilla',
    java: { strategy: 'auto' },
    memory: { maxMb: 4096 },
    jvmArgs: [],
    iconPreset: { variant: 'cube', color: '#f4f7fa', backdrop: 'forest' },
  }
})

function useLibraryGridDebug(enabled: boolean) {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const [info, setInfo] = useState({ cols: 1, width: 0, bp: 'base' })

  const setGridRef = useCallback((el: HTMLDivElement | null) => {
    setNode(el)
  }, [])

  useEffect(() => {
    if (!enabled || !node) return
    const read = () => {
      const styles = getComputedStyle(node)
      const template = styles.gridTemplateColumns
      const cols = template && template !== 'none' ? template.split(' ').filter(Boolean).length : 1
      const width = Math.round(window.innerWidth)
      const bp = width >= 1024 ? 'lg' : width >= 640 ? 'sm' : 'base'
      setInfo({ cols, width, bp })
    }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(node)
    window.addEventListener('resize', read)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', read)
    }
  }, [enabled, node])

  return { gridRef: setGridRef, info }
}

type Props = {
  instances: InstanceProfile[]
}

export function HomeLibrarySection({ instances }: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const wizardOpen = useUiStore((s) => s.instanceWizardOpen)
  const setWizardOpen = useUiStore((s) => s.setInstanceWizardOpen)
  const setLibraryFocus = useUiStore((s) => s.setLibraryFocus)
  const setEditingInstanceId = useUiStore((s) => s.setEditingInstanceId)
  const createError = useInstanceCreateStore((s) => s.lastError)
  const setCreateError = useInstanceCreateStore((s) => s.setLastError)
  const [menu, setMenu] = useState<InstanceContextMenuState>(null)
  const [pendingDelete, setPendingDelete] = useState<InstanceProfile | null>(null)
  const [exportTarget, setExportTarget] = useState<InstanceProfile | null>(null)

  const libraryGridDebug = useDebugStore((s) => s.libraryGridDebug)
  const libraryPlaceholders = useDebugStore((s) => s.libraryPlaceholders)
  const createSpinPreview = useDebugStore((s) => s.createSpinPreview)
  const showGridDebug = IS_DEV && libraryGridDebug
  const usePlaceholders = IS_DEV && libraryPlaceholders
  const { gridRef, info: gridDebug } = useLibraryGridDebug(showGridDebug)

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => fledgeApi.settings.get(),
  })

  const sortMode = settingsQuery.data?.librarySortMode ?? 'name'
  const savedOrder = settingsQuery.data?.libraryInstanceOrder ?? []
  const homeNewsVisible = settingsQuery.data?.homeNewsVisible ?? true
  const preferredCardWidthRem = libraryCardWidthRem(
    settingsQuery.data?.libraryCardSize ?? LIBRARY_CARD_SIZE_DEFAULT,
  )
  const [gridHost, setGridHost] = useState<HTMLDivElement | null>(null)
  const [gridWidthPx, setGridWidthPx] = useState(0)
  const remPx =
    typeof document !== 'undefined'
      ? Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      : 16

  useEffect(() => {
    if (!gridHost) {
      setGridWidthPx(0)
      return
    }
    const apply = (width: number) => {
      setGridWidthPx((prev) => (Math.abs(prev - width) < 0.5 ? prev : width))
    }
    apply(getLocalRect(gridHost).width)
    const ro = new ResizeObserver(() => apply(getLocalRect(gridHost).width))
    ro.observe(gridHost)
    return () => ro.disconnect()
  }, [gridHost, homeNewsVisible])

  // お知らせ表示中は行の余りをカードに配分して右端の空きを埋める。非表示時は基準幅のまま（列 +1 優先）
  const cardWidthRem = useMemo(() => {
    if (!homeNewsVisible || !(gridWidthPx > 0)) return preferredCardWidthRem
    return libraryCardFillWidthRem({
      preferredRem: preferredCardWidthRem,
      containerWidthPx: gridWidthPx,
      remPx,
      gapRem: LIBRARY_CARD_GAP_REM,
    })
  }, [homeNewsVisible, gridWidthPx, preferredCardWidthRem, remPx])

  const saveSettings = useMutation({
    mutationFn: (partial: Partial<Settings>) => fledgeApi.settings.set(partial),
    onMutate: async (partial) => {
      await queryClient.cancelQueries({ queryKey: ['settings'] })
      const previous = queryClient.getQueryData<Settings>(['settings'])
      if (previous) {
        queryClient.setQueryData<Settings>(['settings'], { ...previous, ...partial })
      }
      return { previous }
    },
    onError: (_err, _partial, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['settings'], ctx.previous)
    },
    onSuccess: (next) => {
      queryClient.setQueryData(['settings'], next)
    },
  })

  const removeMutation = useMutation({
    mutationFn: (id: string) => fledgeApi.instances.remove(id),
    onSuccess: async (_data, id) => {
      queryClient.removeQueries({ queryKey: ['content-installed', id] })
      await queryClient.invalidateQueries({ queryKey: ['instances'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
  })

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => fledgeApi.instances.duplicate(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['instances'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
  })

  const items = useMemo(() => {
    if (usePlaceholders) return DEV_LIBRARY_PLACEHOLDERS
    return sortLibraryInstances(instances, sortMode, savedOrder)
  }, [instances, sortMode, savedOrder, usePlaceholders])
  const empty = items.length === 0
  const menuInstance = items.find((item) => item.id === menu?.instanceId) ?? null
  const manual = sortMode === 'manual' && !usePlaceholders

  const spinPreviewIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (!IS_DEV) return
    const store = useInstanceCreateStore.getState()
    if (createSpinPreview) {
      const id = (usePlaceholders ? DEV_LIBRARY_PLACEHOLDERS[0]?.id : items[0]?.id) ?? null
      if (!id) return
      if (spinPreviewIdRef.current && spinPreviewIdRef.current !== id) {
        store.unmarkCreating(spinPreviewIdRef.current)
      }
      spinPreviewIdRef.current = id
      store.markCreating(id)
      return () => {
        store.unmarkCreating(id)
        if (spinPreviewIdRef.current === id) spinPreviewIdRef.current = null
      }
    }
    if (spinPreviewIdRef.current) {
      store.unmarkCreating(spinPreviewIdRef.current)
      spinPreviewIdRef.current = null
    }
  }, [createSpinPreview, usePlaceholders, items])

  const closeMenu = useCallback(() => setMenu(null), [])

  const openMenu = (point: InstanceMenuPoint, instance: InstanceProfile) => {
    setMenu({ x: point.x, y: point.y, instanceId: instance.id })
  }

  const onSortModeChange = (raw: string) => {
    const mode = LibrarySortModeSchema.parse(raw)
    if (mode === 'manual') {
      const ids = instances.map((i) => i.id)
      const order =
        savedOrder.length > 0
          ? reconcileLibraryInstanceOrder(savedOrder, ids)
          : items.map((i) => i.id)
      saveSettings.mutate({ librarySortMode: mode, libraryInstanceOrder: order })
      return
    }
    saveSettings.mutate({ librarySortMode: mode })
  }

  const moveInstance = (id: string, delta: -1 | 1) => {
    const base = reconcileLibraryInstanceOrder(
      savedOrder.length > 0 ? savedOrder : items.map((i) => i.id),
      items.map((i) => i.id),
    )
    const next = moveLibraryInstanceOrder(base, id, delta)
    if (next === base) return
    saveSettings.mutate({ librarySortMode: 'manual', libraryInstanceOrder: next })
  }

  return (
    <section
      data-fledge-tutorial="tutorial-home-library"
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-2">
        <h2 className="text-sm font-medium text-[var(--color-text-muted)]">{t('library.title')}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
            <span className="hidden sm:inline">{t('library.sort.label')}</span>
            <Select
              value={sortMode}
              onChange={(e) => onSortModeChange(e.currentTarget.value)}
              className="min-w-[8.5rem]"
              options={SORT_MODES.map((mode) => ({
                value: mode,
                label: t(`library.sort.${mode}`),
              }))}
            />
          </label>
          <Button
            data-fledge-tutorial={empty ? undefined : 'tutorial-home-create'}
            variant="secondary"
            onClick={() => setWizardOpen(true)}
          >
            <IconPlus size={16} stroke={1.75} className="text-[var(--color-menu-create)]" />
            {t('library.create')}
          </Button>
          {homeNewsVisible ? null : (
            <HoverTip label={t('news.show')}>
              <button
                type="button"
                className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-sm)] text-[var(--color-accent)]/70 transition hover:bg-[var(--color-accent)]/12 hover:text-[var(--color-accent)]"
                aria-label={t('news.show')}
                disabled={saveSettings.isPending}
                onClick={() => saveSettings.mutate({ homeNewsVisible: true })}
              >
                <IconChevronLeft size={20} stroke={1.75} aria-hidden />
              </button>
            </HoverTip>
          )}
        </div>
      </div>

      {showGridDebug ? (
        <div className="sticky top-0 z-20 w-fit shrink-0 rounded bg-black/80 px-2 py-1 font-mono text-[11px] text-lime-300 shadow">
          debug · {gridDebug.cols} cols/row · bp={gridDebug.bp} · vw={gridDebug.width}px · items=
          {items.length}
          {usePlaceholders ? ' · placeholders' : ''}
        </div>
      ) : null}

      {createError ? (
        <p className="mx-2 shrink-0 rounded-[var(--radius-sm)] bg-[var(--color-danger)]/15 px-3 py-2 text-sm text-[var(--color-danger)]">
          <span>{createError}</span>
          <button type="button" className="ml-2 underline" onClick={() => setCreateError(null)}>
            {t('common.close')}
          </button>
        </p>
      ) : null}

      {empty ? (
        <div className="mx-2 rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] bg-[var(--color-surface)]/60 px-4 py-8 text-center">
          <p className="font-medium">{t('library.empty')}</p>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">{t('library.emptyHint')}</p>
          <Button
            data-fledge-tutorial="tutorial-home-create"
            className="mt-4"
            variant="primary"
            onClick={() => setWizardOpen(true)}
          >
            <IconPlus size={16} stroke={1.75} className="text-[var(--color-menu-create)]" />
            {t('library.emptyCreate')}
          </Button>
        </div>
      ) : (
        // 周りに余白を持たせる。ホバー時にカードが手前へ拡大した分・縁のにじみ・下側の影が overflow で切れないようにする。
        // 上は -mt と pt を同じ量にして縦位置を保つ。左右は見出し行も同じだけ内側に寄せてそろえる
        <div className="-mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-5 pt-2">
          <div
            ref={(el) => {
              setGridHost(el)
              if (showGridDebug) gridRef(el)
            }}
            role="list"
            aria-label={t('library.title')}
            className="library-instance-grid w-full"
            style={{ '--library-card-w': `${cardWidthRem}rem` } as CSSProperties}
          >
            {items.map((item, index) => (
              <div
                key={item.id}
                role="listitem"
                className="flex h-full min-w-0 items-stretch gap-1"
              >
                {manual ? (
                  <div className="flex shrink-0 flex-col justify-center gap-0.5">
                    <button
                      type="button"
                      className="grid size-7 place-items-center rounded-[var(--radius-sm)] text-[var(--color-text-muted)] outline-none hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] focus-visible:ring-2 focus-visible:ring-[var(--color-text)] disabled:opacity-30"
                      aria-label={t('library.sort.moveUp')}
                      disabled={index === 0 || saveSettings.isPending}
                      onClick={(e) => {
                        e.stopPropagation()
                        moveInstance(item.id, -1)
                      }}
                    >
                      <IconChevronUp size={16} stroke={1.75} />
                    </button>
                    <button
                      type="button"
                      className="grid size-7 place-items-center rounded-[var(--radius-sm)] text-[var(--color-text-muted)] outline-none hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] focus-visible:ring-2 focus-visible:ring-[var(--color-text)] disabled:opacity-30"
                      aria-label={t('library.sort.moveDown')}
                      disabled={index === items.length - 1 || saveSettings.isPending}
                      onClick={(e) => {
                        e.stopPropagation()
                        moveInstance(item.id, 1)
                      }}
                    >
                      <IconChevronDown size={16} stroke={1.75} />
                    </button>
                  </div>
                ) : null}
                <InstanceCard
                  instance={item}
                  density="compact"
                  className="min-w-0 flex-1"
                  onContextMenu={usePlaceholders ? undefined : openMenu}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      <InstanceContextMenu
        menu={menuInstance ? menu : null}
        onClose={closeMenu}
        onOpen={() => {
          if (!menuInstance) return
          setLibraryFocus({ instanceId: menuInstance.id, tab: 'content' })
          navigate(`/library/${menuInstance.id}`)
          closeMenu()
        }}
        onAddContent={() => {
          if (!menuInstance) return
          navigate(`/library/${menuInstance.id}/browse`)
          closeMenu()
        }}
        onSettings={() => {
          if (!menuInstance) return
          // 設定ダイアログは詳細ページが持っている。開く指示を先に出してから移動する
          setEditingInstanceId(menuInstance.id)
          navigate(`/library/${menuInstance.id}`)
          closeMenu()
        }}
        onDuplicate={() => {
          if (!menuInstance) return
          duplicateMutation.mutate(menuInstance.id)
          closeMenu()
        }}
        onOpenFolder={() => {
          if (!menuInstance) return
          void fledgeApi.instances.openFolder(menuInstance.id)
          closeMenu()
        }}
        onExport={() => {
          if (!menuInstance) return
          setExportTarget(menuInstance)
          closeMenu()
        }}
        onDelete={() => {
          if (!menuInstance) return
          setPendingDelete(menuInstance)
          closeMenu()
        }}
      />

      <ConfirmDialog
        open={pendingDelete != null}
        title={t('instances.delete')}
        body={t('instances.deleteConfirm')}
        confirmLabel={t('instances.delete')}
        pending={removeMutation.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return
          removeMutation.mutate(pendingDelete.id, {
            onSettled: () => setPendingDelete(null),
          })
        }}
      />

      <ExportMrpackDialog
        open={exportTarget != null}
        instanceId={exportTarget?.id ?? ''}
        instanceName={exportTarget?.name ?? ''}
        onClose={() => setExportTarget(null)}
        onExported={() => setExportTarget(null)}
        onError={(message) => {
          setExportTarget(null)
          setCreateError(message)
        }}
      />

      <InstanceCreationFlow open={wizardOpen} onClose={() => setWizardOpen(false)} />
    </section>
  )
}
