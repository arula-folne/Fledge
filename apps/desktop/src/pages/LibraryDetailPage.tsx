import {
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import {
  getFledgeUiScaleRoot,
  getLocalRect,
  getLocalViewport,
} from '../components/layout/fledgeUiScaleRoot'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  IconCopy,
  IconFileText,
  IconFolder,
  IconFolderOpen,
  IconMenu2,
  IconPackageExport,
  IconPalette,
  IconPhoto,
  IconPuzzle,
  IconSettings,
  IconSparkles,
  IconTool,
  IconTrash,
  IconWorld,
} from '@tabler/icons-react'
import {
  DEFAULT_INSTANCE_ICON_PRESET,
  requiredJavaMajor,
  type InstanceIconPreset,
  type InstanceSubfolder,
  type Loader,
} from '@fledge/shared'
import { fledgeApi } from '../api/fledgeApi'
import { RouteErrorBoundary } from '../components/RouteErrorBoundary'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Dialog } from '../components/ui/Dialog'
import { TextField } from '../components/ui/TextField'
import { MemorySnapSlider } from '../components/ui/MemorySnapSlider'
import { SlidingPillTabs } from '../components/ui/SlidingPillTabs'
import { InstanceIcon } from '../features/instances/InstanceIcon'
import {
  InstanceIconCustomizeDialog,
  sameIconPreset,
  type InstanceIconFilePick,
} from '../features/instances/instanceIconPresets'
import {
  InstanceHeaderIdentity,
  InstanceHeaderLaunchButton,
} from '../features/instances/InstanceHeaderBanner'
import { InstanceLogConsole } from '../features/instances/InstanceLogConsole'
import { InstanceVersionEditDialog } from '../features/instances/InstanceVersionEditDialog'
import {
  applyCompatPlan,
  VersionContentCompatDialog,
  type CompatPlan,
} from '../features/instances/VersionContentCompatDialog'
import { ScreenshotsTab } from '../features/instances/ScreenshotsTab'
import { ExportMrpackDialog } from '../features/content/ExportMrpackDialog'
import { formatLastPlayed, formatLoaderLabel } from '../features/instances/instanceMeta'
import { HoverTip } from '../components/ui/HoverTip'
import { parseLibraryTab, writeLibraryTab } from '../navigation/libraryDetailSearch'
import { useLaunchStore, useUiStore, type LibraryDetailTab } from '../stores/appStores'
import { isInstanceContentOpsLocked } from '../features/content/instanceContentLock'

/** コンテンツ（Modrinth）周りは詳細ページ本体と分離し、読み込み失敗で全体を落とさない */
const ContentTab = lazy(() =>
  import('../features/content/ContentTab').then((m) => ({ default: m.ContentTab })),
)

type TabId = LibraryDetailTab

const DETAIL_TABS: TabId[] = ['content', 'screenshots', 'files', 'logs']

function isDetailTab(tab: string): tab is TabId {
  return (DETAIL_TABS as string[]).includes(tab)
}

type Draft = {
  name: string
  memoryMaxMb: number
  jvmArgs: string
  iconPreset: InstanceIconPreset
}

const FOLDER_CARD_SKEW = 10

function FolderButton({
  label,
  Icon,
  accentVar,
  onClick,
}: {
  label: string
  Icon: ComponentType<{ size?: number; stroke?: number; className?: string }>
  /** CSS 変数名（例: --color-category-mod） */
  accentVar: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={[
        'group relative h-[5.5rem] min-w-0 w-full',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-selection)]',
      ].join(' ')}
    >
      <div
        className={[
          'pointer-events-none absolute inset-[0_0.4rem] overflow-hidden rounded-[16px]',
          'shadow-[inset_0_0_0_1px_rgba(0,0,0,0.14)] transition-[box-shadow,filter]',
          'group-hover:shadow-[inset_0_0_0_1px_rgba(0,0,0,0.22),0_6px_16px_rgba(0,0,0,0.08)]',
          'group-hover:brightness-[1.03]',
        ].join(' ')}
        style={
          {
            transform: `skewX(-${FOLDER_CARD_SKEW}deg)`,
            background: `linear-gradient(
              145deg,
              color-mix(in srgb, var(${accentVar}) 34%, var(--color-surface)) 0%,
              color-mix(in srgb, var(${accentVar}) 14%, var(--color-surface)) 55%,
              var(--color-surface) 100%
            )`,
            backfaceVisibility: 'hidden',
          } satisfies CSSProperties
        }
      >
        <div
          className="box-border flex h-full w-full flex-col items-start justify-center gap-1.5 px-4 py-2"
          style={{ transform: `skewX(${FOLDER_CARD_SKEW}deg)` }}
        >
          <span
            className="grid size-10 shrink-0 place-items-center rounded-full"
            style={{
              background: `color-mix(in srgb, var(${accentVar}) 22%, transparent)`,
              color: `var(${accentVar})`,
            }}
          >
            <Icon size={22} stroke={1.6} aria-hidden />
          </span>
          <span className="w-full truncate text-left text-sm font-medium leading-none text-[var(--color-text)]">
            {label}
          </span>
        </div>
      </div>
    </button>
  )
}

export default function LibraryDetailPage() {
  const { instanceId = '' } = useParams()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const libraryFocus = useUiStore((s) => s.libraryFocus)
  const setLibraryFocus = useUiStore((s) => s.setLibraryFocus)
  const editingInstanceId = useUiStore((s) => s.editingInstanceId)
  const setEditingInstanceId = useUiStore((s) => s.setEditingInstanceId)
  const tab = parseLibraryTab(searchParams.get('tab'))
  const [draft, setDraft] = useState<Draft | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false)
  const headerMenuRef = useRef<HTMLButtonElement>(null)
  const headerMenuPanelRef = useRef<HTMLDivElement>(null)
  const [headerMenuPos, setHeaderMenuPos] = useState({ x: 0, y: 0 })
  const [headerIconOpen, setHeaderIconOpen] = useState(false)
  const [headerIconPreset, setHeaderIconPreset] = useState<InstanceIconPreset>(
    DEFAULT_INSTANCE_ICON_PRESET,
  )
  const [headerIconImage, setHeaderIconImage] = useState<InstanceIconFilePick | null>(null)
  const [versionEditOpen, setVersionEditOpen] = useState(false)
  const [contentCompatOpen, setContentCompatOpen] = useState(false)
  const [pendingContentTarget, setPendingContentTarget] = useState<{
    minecraftVersion: string
    loader: Loader
  } | null>(null)
  const settingsOpen = editingInstanceId === instanceId
  const contentOpsLocked = useLaunchStore((s) => isInstanceContentOpsLocked(s.stateFor(instanceId)))

  const instanceQuery = useQuery({
    queryKey: ['instances', instanceId],
    queryFn: () => fledgeApi.instances.get(instanceId),
    enabled: Boolean(instanceId),
  })

  const logsQuery = useQuery({
    queryKey: ['content-media', instanceId, 'logs'],
    queryFn: () => fledgeApi.content.listMedia(instanceId, 'logs'),
    enabled: Boolean(instanceId) && tab === 'logs',
  })

  const instance = instanceQuery.data ?? null

  useEffect(() => {
    if (libraryFocus?.instanceId !== instanceId) return
    if (!isDetailTab(libraryFocus.tab)) return
    const focusedTab = libraryFocus.tab
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (parseLibraryTab(next.get('tab')) === focusedTab) return prev
        writeLibraryTab(next, focusedTab)
        return next
      },
      { replace: true },
    )
  }, [libraryFocus?.instanceId, libraryFocus?.tab, instanceId, setSearchParams])

  useEffect(() => {
    if (!instanceId) return
    setLibraryFocus({ instanceId, tab })
  }, [instanceId, tab, setLibraryFocus])

  useEffect(() => {
    if (!settingsOpen) {
      setHeaderIconOpen(false)
      setVersionEditOpen(false)
      setContentCompatOpen(false)
      setPendingContentTarget(null)
    }
  }, [settingsOpen])

  useEffect(() => {
    return () => {
      const current = useUiStore.getState().libraryFocus
      if (current?.instanceId === instanceId) useUiStore.getState().setLibraryFocus(null)
      if (useUiStore.getState().editingInstanceId === instanceId) {
        useUiStore.getState().setEditingInstanceId(null)
      }
    }
  }, [instanceId])

  useEffect(() => {
    if (!instance) return
    setDraft({
      name: instance.name,
      memoryMaxMb: instance.memory.maxMb,
      jvmArgs: instance.jvmArgs.join(' '),
      iconPreset: instance.iconPreset ?? DEFAULT_INSTANCE_ICON_PRESET,
    })
  }, [instance?.id, instance?.updatedAt, instance?.name, instance?.memory.maxMb, instance?.jvmArgs])

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!instance || !draft) throw new Error('no draft')
      return fledgeApi.instances.update(instance.id, {
        name: draft.name.trim(),
        memory: { ...instance.memory, maxMb: draft.memoryMaxMb },
        jvmArgs: draft.jvmArgs
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean),
        iconPreset: instance.iconFile ? instance.iconPreset : draft.iconPreset,
      })
    },
    onSuccess: async () => {
      setMessage(t('instances.saved'))
      await queryClient.invalidateQueries({ queryKey: ['instances'] })
    },
    onError: (err) => {
      setMessage(err instanceof Error ? err.message : String(err))
    },
  })

  const renameMutation = useMutation({
    mutationFn: async (name: string) => {
      if (!instance) throw new Error('no instance')
      return fledgeApi.instances.update(instance.id, { name })
    },
    onMutate: async (name) => {
      if (!instance) return
      await queryClient.cancelQueries({ queryKey: ['instances'] })
      const previousList = queryClient.getQueryData(['instances'])
      const previousOne = queryClient.getQueryData(['instances', instance.id])
      queryClient.setQueryData(['instances'], (old: unknown) => {
        if (!Array.isArray(old)) return old
        return old.map((item) =>
          item && typeof item === 'object' && 'id' in item && item.id === instance.id
            ? { ...item, name }
            : item,
        )
      })
      queryClient.setQueryData(['instances', instance.id], (old: unknown) =>
        old && typeof old === 'object' ? { ...old, name } : old,
      )
      setDraft((d) => (d ? { ...d, name } : d))
      return { previousList, previousOne }
    },
    onError: (err, _name, ctx) => {
      if (ctx?.previousList !== undefined) {
        queryClient.setQueryData(['instances'], ctx.previousList)
      }
      if (instance && ctx?.previousOne !== undefined) {
        queryClient.setQueryData(['instances', instance.id], ctx.previousOne)
      }
      setMessage(err instanceof Error ? err.message : String(err))
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['instances'] })
    },
  })

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => fledgeApi.instances.duplicate(id),
    onSuccess: async () => {
      setEditingInstanceId(null)
      await queryClient.invalidateQueries({ queryKey: ['instances'] })
    },
  })

  const removeMutation = useMutation({
    mutationFn: (id: string) => fledgeApi.instances.remove(id),
    onSuccess: async (_data, id) => {
      setEditingInstanceId(null)
      queryClient.removeQueries({ queryKey: ['content-installed', id] })
      await queryClient.invalidateQueries({ queryKey: ['instances'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
      navigate('/')
    },
  })

  const versionChangeMutation = useMutation({
    mutationFn: async (next: {
      minecraftVersion: string
      loader: Loader
      loaderVersion?: string
    }) => {
      if (!instance) throw new Error('no instance')
      return fledgeApi.instances.update(instance.id, {
        minecraftVersion: next.minecraftVersion,
        loader: next.loader,
        loaderVersion: next.loader === 'vanilla' ? undefined : next.loaderVersion,
      })
    },
    onSuccess: async (updated) => {
      setVersionEditOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['instances'] })
      const installed = await fledgeApi.content.listInstalled(updated.id)
      if (installed.length === 0) {
        setPendingContentTarget(null)
        setContentCompatOpen(false)
        setEditingInstanceId(null)
        return
      }
      setPendingContentTarget({
        minecraftVersion: updated.minecraftVersion,
        loader: updated.loader,
      })
      setContentCompatOpen(true)
    },
    onError: (err) => {
      setMessage(err instanceof Error ? err.message : String(err))
    },
  })

  const contentCompatMutation = useMutation({
    mutationFn: async (plan: CompatPlan) => {
      if (!instance || !pendingContentTarget) throw new Error('no target')
      if (isInstanceContentOpsLocked(useLaunchStore.getState().stateFor(instance.id))) {
        throw new Error('content.error.instancePreparing')
      }
      await applyCompatPlan(
        instance.id,
        pendingContentTarget.minecraftVersion,
        pendingContentTarget.loader,
        plan,
      )
    },
    onSuccess: async () => {
      setContentCompatOpen(false)
      setPendingContentTarget(null)
      setEditingInstanceId(null)
      setMessage(t('instances.versionChange.contentUpdated'))
      await queryClient.invalidateQueries({ queryKey: ['content-installed', instanceId] })
    },
    onError: (err) => {
      const key = err instanceof Error ? err.message : String(err)
      setMessage(key.startsWith('content.error.') ? t(key) : key)
    },
  })

  const iconMutation = useMutation({
    mutationFn: async (next: {
      preset: InstanceIconPreset
      image: InstanceIconFilePick | null
    }) => {
      if (!instance) throw new Error('no instance')
      if (next.image) {
        return fledgeApi.instances.update(instance.id, {
          icon: { bytes: next.image.bytes, originalName: next.image.originalName },
          iconPreset: next.preset,
        })
      }
      return fledgeApi.instances.update(instance.id, {
        icon: null,
        iconPreset: next.preset,
      })
    },
    onSuccess: async () => {
      setHeaderIconOpen(false)
      setHeaderIconImage((prev) => {
        if (prev?.previewUrl.startsWith('blob:')) URL.revokeObjectURL(prev.previewUrl)
        return null
      })
      await queryClient.invalidateQueries({ queryKey: ['instances'] })
      if (instance) {
        await queryClient.invalidateQueries({ queryKey: ['instance-icon', instance.id] })
      }
    },
  })

  const openHeaderIconEditor = async () => {
    if (!instance) return
    setHeaderIconPreset(instance.iconPreset ?? DEFAULT_INSTANCE_ICON_PRESET)
    if (instance.iconFile) {
      try {
        const dataUrl = await fledgeApi.instances.getIcon(instance.id)
        if (dataUrl) {
          const res = await fetch(dataUrl)
          const buf = new Uint8Array(await res.arrayBuffer())
          setHeaderIconImage({
            previewUrl: dataUrl,
            bytes: Array.from(buf),
            originalName: instance.iconFile,
          })
        } else {
          setHeaderIconImage(null)
        }
      } catch {
        setHeaderIconImage(null)
      }
    } else {
      setHeaderIconImage(null)
    }
    setHeaderIconOpen(true)
  }

  const openSub = (sub: InstanceSubfolder) => {
    if (!instance) return
    void fledgeApi.instances.openSubfolder(instance.id, sub)
  }

  const closeSettings = () => {
    if (!instance) {
      setEditingInstanceId(null)
      return
    }
    setDraft({
      name: instance.name,
      memoryMaxMb: instance.memory.maxMb,
      jvmArgs: instance.jvmArgs.join(' '),
      iconPreset: instance.iconPreset ?? DEFAULT_INSTANCE_ICON_PRESET,
    })
    setMessage(null)
    setEditingInstanceId(null)
  }

  const changeTab = (next: TabId) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      writeLibraryTab(params, next)
      return params
    })
  }

  useLayoutEffect(() => {
    if (!headerMenuOpen || !headerMenuRef.current) return
    const rect = getLocalRect(headerMenuRef.current)
    const viewport = getLocalViewport()
    const pad = 8
    const menuWidth = headerMenuPanelRef.current?.offsetWidth ?? 176
    const menuHeight = headerMenuPanelRef.current?.offsetHeight ?? 96
    setHeaderMenuPos({
      x: Math.max(pad, Math.min(rect.right - menuWidth, viewport.width - menuWidth - pad)),
      y: Math.max(pad, Math.min(rect.bottom + 4, viewport.height - menuHeight - pad)),
    })
  }, [headerMenuOpen])

  useEffect(() => {
    if (!headerMenuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHeaderMenuOpen(false)
    }
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node
      if (headerMenuRef.current?.contains(target) || headerMenuPanelRef.current?.contains(target)) {
        return
      }
      setHeaderMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [headerMenuOpen])

  if (instanceQuery.isLoading) {
    return <div className="text-[var(--color-text-muted)]">{t('common.loading')}</div>
  }

  if (instanceQuery.isError) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <h2 className="text-lg font-medium">{t('common.loadErrorTitle')}</h2>
        <p className="text-[var(--color-text-muted)]">{t('common.loadErrorBody')}</p>
        <Button type="button" onClick={() => void instanceQuery.refetch()}>
          {t('common.retry')}
        </Button>
      </div>
    )
  }

  if (!instance || !draft) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <p className="text-[var(--color-text-muted)]">{t('library.notFound')}</p>
        <Link to="/" className="text-[var(--color-accent)] hover:underline">
          {t('library.backToList')}
        </Link>
      </div>
    )
  }

  const dirty =
    draft.name.trim() !== instance.name ||
    draft.memoryMaxMb !== instance.memory.maxMb ||
    draft.jvmArgs.trim() !== instance.jvmArgs.join(' ') ||
    (!instance.iconFile &&
      !sameIconPreset(draft.iconPreset, instance.iconPreset ?? DEFAULT_INSTANCE_ICON_PRESET))

  const tabs: {
    id: TabId
    label: string
    Icon: ComponentType<{ size?: number; stroke?: number; className?: string }>
    iconClassName: string
  }[] = [
    {
      id: 'content',
      label: t('library.tab.content'),
      Icon: IconPuzzle,
      iconClassName: 'text-[var(--color-menu-content)]',
    },
    {
      id: 'screenshots',
      label: t('library.tab.screenshots'),
      Icon: IconPhoto,
      iconClassName: 'text-[var(--color-menu-screenshots)]',
    },
    {
      id: 'files',
      label: t('library.tab.files'),
      Icon: IconFolderOpen,
      iconClassName: 'text-[var(--color-menu-files)]',
    },
    {
      id: 'logs',
      label: t('library.tab.logs'),
      Icon: IconFileText,
      iconClassName: 'text-[var(--color-menu-logs)]',
    },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* 高さは --detail-header-h（窓幅に少し追従）。フェード帯は高さの 1.2 倍で縦横比を保つ */}
      <header
        className="relative shrink-0 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]"
        style={{
          height: 'var(--detail-header-h)',
          paddingInline: 'var(--detail-header-px)',
        }}
      >
        <div
          className="relative flex h-full items-center"
          style={{ gap: 'var(--detail-header-gap)' }}
        >
          <InstanceHeaderIdentity
            instance={instance}
            preset={settingsOpen ? draft.iconPreset : undefined}
            name={instance.name}
            meta={`${instance.minecraftVersion} · ${formatLoaderLabel(instance.loader, t)} · ${formatLastPlayed(instance.lastPlayedAt, t)}`}
            backLabel={t('library.backToList')}
            onBack={() => navigate('/')}
            editIconLabel={t('instances.iconCustomize')}
            onEditIcon={() => void openHeaderIconEditor()}
            editNameLabel={t('instances.editName')}
            onRename={(name) => renameMutation.mutate(name)}
            renameDisabled={renameMutation.isPending}
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <InstanceHeaderLaunchButton instance={instance} />
            <Button
              variant="ghost"
              className="shrink-0 rounded-full p-0"
              style={{
                width: 'var(--detail-header-control)',
                height: 'var(--detail-header-control)',
              }}
              aria-label={t('library.tab.settings')}
              onClick={() => {
                setHeaderMenuOpen(false)
                setEditingInstanceId(instance.id)
              }}
            >
              <IconSettings size={32} stroke={1.5} className="text-[var(--color-nav-settings)]" />
            </Button>
            <button
              ref={headerMenuRef}
              type="button"
              className="inline-flex shrink-0 items-center justify-center rounded-full p-0 text-[var(--color-text-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]"
              style={{
                width: 'var(--detail-header-control)',
                height: 'var(--detail-header-control)',
              }}
              aria-label={t('library.instanceMenu')}
              aria-expanded={headerMenuOpen}
              aria-haspopup="menu"
              onClick={() => setHeaderMenuOpen((open) => !open)}
            >
              <IconMenu2 size={22} stroke={1.75} />
            </button>
          </div>
        </div>
      </header>

      {headerMenuOpen
        ? createPortal(
            <div
              ref={headerMenuPanelRef}
              role="menu"
              className="fixed z-[70] min-w-44 overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 text-[var(--color-text)] shadow-sm"
              style={{ left: headerMenuPos.x, top: headerMenuPos.y }}
            >
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition hover:bg-[var(--color-hover)] disabled:opacity-50"
                disabled={duplicateMutation.isPending}
                onClick={() => {
                  setHeaderMenuOpen(false)
                  duplicateMutation.mutate(instance.id)
                }}
              >
                <IconCopy
                  size={16}
                  stroke={1.75}
                  className="shrink-0 text-[var(--color-menu-duplicate)]"
                />
                {t('instances.duplicate')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition hover:bg-[var(--color-hover)]"
                onClick={() => {
                  setHeaderMenuOpen(false)
                  setExportOpen(true)
                }}
              >
                <IconPackageExport
                  size={16}
                  stroke={1.75}
                  className="shrink-0 text-[var(--color-menu-export)]"
                />
                {t('instances.export')}
              </button>
            </div>,
            getFledgeUiScaleRoot(),
          )
        : null}

      <nav className="flex shrink-0" data-fledge-tutorial="tutorial-content-tabs">
        <SlidingPillTabs
          activeId={tab}
          onChange={(id) => changeTab(id as TabId)}
          items={tabs.map((item) => {
            const selected = tab === item.id
            const TabIcon = item.Icon
            return {
              id: item.id,
              label: (
                <span className="inline-flex items-center gap-1 leading-none">
                  <TabIcon
                    size={15}
                    stroke={1.75}
                    className={[
                      'block shrink-0',
                      selected ? 'text-[var(--color-on-selection)]' : item.iconClassName,
                    ].join(' ')}
                    aria-hidden
                  />
                  <span className="leading-none">{item.label}</span>
                </span>
              ),
            }
          })}
        />
      </nav>

      <div
        className={[
          'flex min-h-0 flex-1 flex-col',
          tab === 'content' || tab === 'screenshots' || tab === 'logs'
            ? 'overflow-hidden'
            : 'overflow-auto',
        ].join(' ')}
      >
        {tab === 'content' ? (
          <Suspense
            fallback={
              <p className="text-sm text-[var(--color-text-muted)]">{t('common.loading')}</p>
            }
          >
            <RouteErrorBoundary
              key={instance.id}
              title={t('content.panelErrorTitle')}
              description={t('content.panelErrorBody')}
              retryLabel={t('common.retry')}
            >
              <div className="h-full min-h-0">
                <ContentTab instance={instance} />
              </div>
            </RouteErrorBoundary>
          </Suspense>
        ) : null}

        {tab === 'screenshots' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <ScreenshotsTab instanceId={instance.id} />
          </div>
        ) : null}

        {tab === 'files' ? (
          <div className="overflow-x-clip px-3">
            <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-3 xl:grid-cols-4">
              <FolderButton
                label={t('instances.openFolder')}
                Icon={IconFolderOpen}
                accentVar="--color-menu-files"
                onClick={() => void fledgeApi.instances.openFolder(instance.id)}
              />
              {instance.loader !== 'vanilla' ? (
                <FolderButton
                  label={t('instances.openMods')}
                  Icon={IconPuzzle}
                  accentVar="--color-category-mod"
                  onClick={() => openSub('mods')}
                />
              ) : null}
              <FolderButton
                label={t('instances.openResourcepacks')}
                Icon={IconPalette}
                accentVar="--color-category-resourcepack"
                onClick={() => openSub('resourcepacks')}
              />
              {instance.loader !== 'vanilla' ? (
                <FolderButton
                  label={t('instances.openShaderpacks')}
                  Icon={IconSparkles}
                  accentVar="--color-category-shader"
                  onClick={() => openSub('shaderpacks')}
                />
              ) : null}
              <FolderButton
                label={t('instances.openSaves')}
                Icon={IconWorld}
                accentVar="--color-menu-world"
                onClick={() => openSub('saves')}
              />
              <FolderButton
                label={t('instances.openLogs')}
                Icon={IconFolder}
                accentVar="--color-menu-logs"
                onClick={() => openSub('logs')}
              />
              <FolderButton
                label={t('instances.openScreenshots')}
                Icon={IconPhoto}
                accentVar="--color-menu-screenshots"
                onClick={() => openSub('screenshots')}
              />
            </div>
          </div>
        ) : null}

        {tab === 'logs' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <InstanceLogConsole
              instanceId={instanceId}
              files={logsQuery.data ?? []}
              onOpenFolder={() => openSub('logs')}
              onRefreshList={() => {
                void logsQuery.refetch()
              }}
            />
          </div>
        ) : null}
      </div>

      <Dialog
        open={settingsOpen}
        title={t('library.tab.settings')}
        onClose={() => {
          if (headerIconOpen || deleteOpen) return
          closeSettings()
        }}
        size="lg"
        scrollable
        footer={
          <>
            <Button type="button" onClick={closeSettings}>
              {t('instances.cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!dirty || !draft.name.trim() || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {t('instances.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-4">
            <div className="flex shrink-0 flex-col items-center gap-2">
              <span className="text-sm font-medium">{t('instances.icon')}</span>
              <button
                type="button"
                className="rounded-[var(--radius-md)] outline-none ring-[var(--color-accent)] hover:ring-2 focus-visible:ring-2"
                aria-label={t('instances.iconCustomize')}
                onClick={() => {
                  void openHeaderIconEditor()
                }}
              >
                <InstanceIcon instance={instance} preset={draft.iconPreset} size="lg" />
              </button>
              <span className="text-xs text-[var(--color-text-muted)]">
                {t('instances.iconChangePreset')}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <TextField
                label={t('instances.name')}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)]/40 px-3 py-2 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <div className="text-xs text-[var(--color-text-muted)]">
                    {t('instances.version')}
                  </div>
                  <div className="mt-0.5">{instance.minecraftVersion}</div>
                </div>
                <div>
                  <div className="text-xs text-[var(--color-text-muted)]">
                    {t('instances.loader')}
                  </div>
                  <div className="mt-0.5">
                    {formatLoaderLabel(instance.loader, t)}
                    {instance.loader !== 'vanilla' && instance.loaderVersion
                      ? ` · ${instance.loaderVersion}`
                      : ''}
                  </div>
                </div>
              </div>
              <HoverTip label={t('instances.versionChange.editAria')}>
                <button
                  type="button"
                  className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[color-mix(in_srgb,var(--color-version-snapshot)_75%,transparent)] text-white hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-selection)]"
                  aria-label={t('instances.versionChange.editAria')}
                  disabled={versionChangeMutation.isPending}
                  onClick={() => setVersionEditOpen(true)}
                >
                  <IconTool size={18} stroke={1.75} />
                </button>
              </HoverTip>
            </div>
          </div>
          <div className="text-sm">
            <div className="text-xs text-[var(--color-text-muted)]">{t('instances.java')}</div>
            <div className="mt-0.5">
              {instance.java.strategy === 'path' && instance.java.path
                ? instance.java.path
                : t('instances.javaUsed', {
                    version: requiredJavaMajor(instance.minecraftVersion),
                  })}
            </div>
          </div>
          <MemorySnapSlider
            label={t('instances.memory')}
            value={draft.memoryMaxMb}
            onChange={(memoryMaxMb) => setDraft({ ...draft, memoryMaxMb })}
          />
          <TextField
            label={t('instances.jvmArgs')}
            value={draft.jvmArgs}
            onChange={(e) => setDraft({ ...draft, jvmArgs: e.target.value })}
          />
          <div className="flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-4">
            <Button
              variant="danger"
              disabled={removeMutation.isPending}
              onClick={() => setDeleteOpen(true)}
            >
              <IconTrash size={16} stroke={1.75} />
              {t('instances.delete')}
            </Button>
          </div>
          {message ? <p className="text-sm text-[var(--color-text-muted)]">{message}</p> : null}
        </div>
      </Dialog>
      <InstanceIconCustomizeDialog
        open={headerIconOpen}
        preset={headerIconPreset}
        image={headerIconImage}
        onClose={() => {
          setHeaderIconOpen(false)
          setHeaderIconImage((prev) => {
            if (prev?.previewUrl.startsWith('blob:')) URL.revokeObjectURL(prev.previewUrl)
            return null
          })
        }}
        onApply={(next) => {
          setHeaderIconPreset(next.preset)
          setHeaderIconImage(next.image)
          iconMutation.mutate(next)
        }}
      />
      <ExportMrpackDialog
        open={exportOpen}
        instanceId={instance.id}
        instanceName={instance.name}
        onClose={() => setExportOpen(false)}
        onExported={() => setMessage(t('instances.exported'))}
        onError={(err) => setMessage(err)}
      />
      <ConfirmDialog
        open={deleteOpen}
        title={t('instances.delete')}
        body={t('instances.deleteConfirm')}
        confirmLabel={t('instances.delete')}
        pending={removeMutation.isPending}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => {
          removeMutation.mutate(instance.id, {
            onSettled: () => setDeleteOpen(false),
          })
        }}
      />
      <InstanceVersionEditDialog
        open={versionEditOpen}
        instance={instance}
        pending={versionChangeMutation.isPending}
        onClose={() => setVersionEditOpen(false)}
        onApply={(next) => versionChangeMutation.mutate(next)}
      />
      {pendingContentTarget ? (
        <VersionContentCompatDialog
          open={contentCompatOpen}
          instanceId={instance.id}
          minecraftVersion={pendingContentTarget.minecraftVersion}
          loader={pendingContentTarget.loader}
          loaderLabel={formatLoaderLabel(pendingContentTarget.loader, t)}
          opsLocked={contentOpsLocked}
          pending={contentCompatMutation.isPending}
          onClose={() => {
            if (contentCompatMutation.isPending) return
            setContentCompatOpen(false)
            setPendingContentTarget(null)
            setEditingInstanceId(null)
            setMessage(t('instances.versionChange.savedKeepContent'))
          }}
          onApply={(plan) => {
            if (contentOpsLocked) return
            contentCompatMutation.mutate(plan)
          }}
        />
      ) : null}
    </div>
  )
}
