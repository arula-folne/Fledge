import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react'
import {
  IconAdjustments,
  IconArrowsMaximize,
  IconBrandMinecraft,
  IconBox,
  IconBug,
  IconCoffee,
  IconFolderSearch,
  IconFolders,
  IconLanguage,
  IconLibrary,
  IconPalette,
  IconPlayerPlay,
  IconSearch,
  IconShieldLock,
  IconUser,
  IconUsers,
  IconWindowMaximize,
  IconWindowMinimize,
  IconX,
} from '@tabler/icons-react'
import { appLocales } from '@fledge/i18n'
import {
  DEFAULT_CONCURRENT_DOWNLOADS,
  DEFAULT_MAX_WRITE_CONCURRENCY,
  GAME_WINDOW_MIN_HEIGHT,
  GAME_WINDOW_MIN_WIDTH,
  GAME_WINDOW_SIZE_PRESETS,
  LAUNCHER_WINDOW_MIN_HEIGHT,
  LAUNCHER_WINDOW_MIN_WIDTH,
  LAUNCHER_WINDOW_SIZE_PRESETS,
  LIBRARY_CARD_SIZE_DEFAULT,
  LIBRARY_CARD_SIZE_MAX,
  LIBRARY_CARD_SIZE_MIN,
  type LibraryCardSize,
  type Settings,
  type UiScale,
  type WindowSizePreset,
} from '@fledge/shared'
import { fledgeApi } from '../api/fledgeApi'
import { useInstallOnboardingStore, useUiStore } from '../stores/appStores'
import { useDebugStore } from '../stores/debugStore'
import { Button } from '../components/ui/Button'
import { Dialog } from '../components/ui/Dialog'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Select } from '../components/ui/Select'
import { TextField } from '../components/ui/TextField'
import { MemorySnapSlider } from '../components/ui/MemorySnapSlider'
import { Switch } from '../components/ui/Switch'
import { InfoHint } from '../components/ui/InfoHint'
import { ThemeColorPicker } from '../components/ui/ThemeColorPicker'
import { ThemeCustomPicker } from '../components/ui/ThemeCustomPicker'
import { ThemeModePicker } from '../components/ui/ThemeModePicker'
import { ThemeSeasonPicker } from '../components/ui/ThemeSeasonPicker'
import { SeasonTonePicker, coerceSeasonTone } from '../components/ui/SeasonTonePicker'
import { seasonSupportsToneSwitch } from '../styles/themeSeasons'
import { OptionsPanel } from '../components/settings/OptionsPanel'
import { JavaRuntimePanel } from '../components/settings/JavaRuntimePanel'
import { MinecraftInitialSettingsPanel } from '../components/settings/MinecraftInitialSettingsPanel'
import { AppCredits } from '../components/brand/AppCredits'
import {
  applyLoggedInAccount,
  loadSessionQuery,
  sessionQueryOptions,
} from '../features/auth/sessionCache'
import { startLogin } from '../features/auth/loginAction'
import { McFaceAvatar } from '../features/auth/McFaceAvatar'
import { mcFaceUrl } from '../features/auth/mcFace'
import { cropSkinFaceDataUrl } from '../features/auth/skinFace'
import { applyTheme, defaultThemeColorsForMode, type ThemeColorPair } from '../styles/theme'
import { ProgressBar } from '../components/ui/ProgressBar'
import { SlidingPillTabs } from '../components/ui/SlidingPillTabs'
import {
  SlidingSelectionPill,
  useSlidingSelectionPill,
} from '../components/ui/SlidingSelectionPill'
import {
  isSettingsItemVisible,
  matchSettingsSearch,
  type SettingsSearchItemId,
} from '../features/settings/settingsSearch'

export default function SettingsPage() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const sectionRaw = useUiStore((s) => s.settingsSection)
  const setSection = useUiStore((s) => s.setSettingsSection)
  const section = sectionRaw === 'debug' && !import.meta.env.DEV ? 'appGeneral' : sectionRaw
  const { containerRef, setItemRef, pill, pillReady } = useSlidingSelectionPill(section)
  const [searchQuery, setSearchQuery] = useState('')
  const searchActive = searchQuery.trim().length > 0
  const { matchedIds, matchedSections } = useMemo(
    () =>
      matchSettingsSearch(searchQuery, i18n.language, {
        includeDebug: import.meta.env.DEV,
      }),
    [searchQuery, i18n.language],
  )
  const showItem = useCallback(
    (id: SettingsSearchItemId) => isSettingsItemVisible(matchedIds, id, searchQuery),
    [matchedIds, searchQuery],
  )

  useEffect(() => {
    if (!searchActive) return
    if (matchedSections.size === 0) return
    if (matchedSections.has(section)) return
    const order = [
      'appGeneral',
      'appTheme',
      'appLanguage',
      'minecraftLaunch',
      'minecraftInitial',
      'java',
      'account',
      'resources',
      'privacyCredits',
      ...(import.meta.env.DEV ? (['debug'] as const) : []),
    ] as const
    const first = order.find((id) => matchedSections.has(id))
    if (first) setSection(first)
  }, [searchActive, matchedSections, section, setSection])

  const debugLibraryGrid = useDebugStore((s) => s.libraryGridDebug)
  const debugPlaceholders = useDebugStore((s) => s.libraryPlaceholders)
  const debugCreateSpin = useDebugStore((s) => s.createSpinPreview)
  const debugLaunchProgress = useDebugStore((s) => s.launchProgressPreview)
  const debugLaunchError = useDebugStore((s) => s.launchErrorPreview)
  const setDebugLibraryGrid = useDebugStore((s) => s.setLibraryGridDebug)
  const setDebugPlaceholders = useDebugStore((s) => s.setLibraryPlaceholders)
  const setDebugCreateSpin = useDebugStore((s) => s.setCreateSpinPreview)
  const setDebugLaunchProgress = useDebugStore((s) => s.setLaunchProgressPreview)
  const setDebugLaunchError = useDebugStore((s) => s.setLaunchErrorPreview)

  const [themeFamilyTab, setThemeFamilyTab] = useState<'standard' | 'season' | 'custom'>('standard')
  const [message, setMessage] = useState<string | null>(null)
  const [restartNoticeOpen, setRestartNoticeOpen] = useState(false)
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)
  const [resetDoneOpen, setResetDoneOpen] = useState(false)
  const [factoryResetOpen, setFactoryResetOpen] = useState(false)
  const [factoryResetConfirmReady, setFactoryResetConfirmReady] = useState(false)
  /** IPC 完了〜プロセス再起動までのあいだも進捗 UI を維持する */
  const [factoryResetBusy, setFactoryResetBusy] = useState(false)
  const [factoryResetProgress, setFactoryResetProgress] = useState<{
    percent: number
    messageKey: string
  } | null>(null)

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => fledgeApi.settings.get(),
  })
  const appDirectoryQuery = useQuery({
    queryKey: ['app-directory'],
    queryFn: () => fledgeApi.paths.getAppDirectory(),
  })
  const sessionQuery = useQuery({
    queryKey: ['session'],
    ...sessionQueryOptions,
    queryFn: () => loadSessionQuery(queryClient),
  })
  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => fledgeApi.auth.list(),
    enabled: section === 'account',
  })
  const selectedSkinId = settingsQuery.data?.selectedSkinId
  const sessionAccount = sessionQuery.data?.account
  const sessionStatus = sessionQuery.data?.status
  const showAccountFace =
    Boolean(sessionAccount) && sessionStatus !== 'expired' && sessionStatus !== 'logged_out'
  const accountFaceQuery = useQuery({
    queryKey: ['account-face', selectedSkinId, 64],
    enabled: section === 'account' && showAccountFace && Boolean(selectedSkinId),
    staleTime: 30 * 60_000,
    gcTime: 10 * 60_000,
    queryFn: async () => {
      const dataUrl = await fledgeApi.skins.getDataUrl(selectedSkinId!)
      if (!dataUrl) return null
      return cropSkinFaceDataUrl(dataUrl, 64)
    },
  })

  const saveMutation = useMutation({
    mutationFn: (partial: Partial<Settings>) => fledgeApi.settings.set(partial),
    onMutate: async (partial) => {
      await queryClient.cancelQueries({ queryKey: ['settings'] })
      const previous = queryClient.getQueryData<Settings>(['settings'])
      if (previous) {
        const optimistic: Settings = { ...previous, ...partial }
        queryClient.setQueryData(['settings'], optimistic)
        applyTheme(optimistic)
      }
      // AppShell の effect 待ちだと保存完了時点で旧言語のまま残るため、ここで即切替
      if (partial.locale && i18n.language !== partial.locale) {
        void i18n.changeLanguage(partial.locale)
      }
      return { previous }
    },
    onError: (err, _partial, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(['settings'], ctx.previous)
        applyTheme(ctx.previous)
      }
      setMessage(err instanceof Error ? err.message : String(err))
    },
    onSuccess: async (next) => {
      setMessage(null)
      applyTheme(next)
      queryClient.setQueryData(['settings'], next)
    },
  })

  const saveMutateRef = useRef(saveMutation.mutate)
  saveMutateRef.current = saveMutation.mutate
  const handleThemeColorChange = useCallback((pair: ThemeColorPair) => {
    saveMutateRef.current({
      themeColor: pair.base,
      themeAccentColor: pair.accent,
    })
  }, [])

  const resetMutation = useMutation({
    mutationFn: () => fledgeApi.settings.reset(),
    onSuccess: async (next) => {
      applyTheme(next)
      queryClient.setQueryData(['settings'], next)
      setResetDoneOpen(true)
    },
    onError: (err) => {
      setMessage(err instanceof Error ? err.message : String(err))
    },
  })

  const factoryResetMutation = useMutation({
    mutationFn: async () => {
      try {
        localStorage.clear()
      } catch {
        /* ignore */
      }
      await fledgeApi.app.factoryReset()
    },
    onMutate: () => {
      setFactoryResetBusy(true)
      setFactoryResetProgress({
        percent: 0,
        messageKey: 'settings.factoryReset.progress.stopping',
      })
      queryClient.removeQueries({ queryKey: ['instances'] })
      queryClient.removeQueries({ queryKey: ['settings'] })
      queryClient.removeQueries({ queryKey: ['skins'] })
      queryClient.removeQueries({ queryKey: ['session'] })
      queryClient.removeQueries({ queryKey: ['accounts'] })
    },
    onSuccess: () => {
      setFactoryResetProgress({
        percent: 100,
        messageKey: 'settings.factoryReset.progress.done',
      })
    },
    onError: (err) => {
      setFactoryResetBusy(false)
      setFactoryResetProgress(null)
      setMessage(err instanceof Error ? err.message : String(err))
    },
  })

  useEffect(() => {
    if (!factoryResetOpen || factoryResetBusy) {
      setFactoryResetConfirmReady(false)
      return
    }
    setFactoryResetConfirmReady(false)
    const timer = window.setTimeout(() => setFactoryResetConfirmReady(true), 2000)
    return () => window.clearTimeout(timer)
  }, [factoryResetOpen, factoryResetBusy])

  useEffect(() => {
    return fledgeApi.on.progress((e) => {
      if (e.jobId !== 'factory-reset') return
      const total = Math.max(1, e.total)
      setFactoryResetProgress({
        percent:
          typeof e.percent === 'number' ? e.percent : Math.round(((e.current ?? 0) / total) * 100),
        messageKey: e.messageKey ?? 'settings.factoryReset.progress.data',
      })
    })
  }, [])

  const logoutMutation = useMutation({
    mutationFn: (accountId?: string) => fledgeApi.auth.logout(accountId),
  })

  const switchAccountMutation = useMutation({
    mutationFn: (accountId: string) => fledgeApi.auth.switch(accountId),
    onSuccess: async (account) => {
      applyLoggedInAccount(queryClient, account)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['skins'] }),
        queryClient.invalidateQueries({ queryKey: ['settings'] }),
        queryClient.invalidateQueries({ queryKey: ['account-face'] }),
      ])
    },
  })

  const addAccountMutation = useMutation({
    mutationFn: () => startLogin(queryClient),
  })

  const saveRestartRequiredSetting = (partial: Partial<Settings>) => {
    saveMutation.mutate(partial, {
      onSuccess: () => setRestartNoticeOpen(true),
    })
  }

  const settings = settingsQuery.data
  const appDirectory = appDirectoryQuery.data

  useEffect(() => {
    const family = settings?.themeFamily
    if (family === 'standard' || family === 'season' || family === 'custom') {
      setThemeFamilyTab(family)
    }
  }, [settings?.themeFamily])

  const setAppDirectoryMutation = useMutation({
    mutationFn: (next: string | null) => fledgeApi.paths.setAppDirectory(next),
    onSuccess: (info) => {
      queryClient.setQueryData(['app-directory'], info)
      setMessage(null)
      if (info.restartRequired) setRestartNoticeOpen(true)
    },
    onError: (err) => {
      setMessage(err instanceof Error ? err.message : String(err))
    },
  })

  const browseAppDirectory = async () => {
    const selected = await fledgeApi.paths.selectFolder()
    if (!selected) return
    setAppDirectoryMutation.mutate(selected)
  }

  type SettingsTab = {
    id: typeof section
    label: string
    Icon: ComponentType<{ size?: number; stroke?: number; className?: string }>
    iconClassName: string
    beta?: boolean
  }

  const navGroups: Array<{
    id: 'app' | 'minecraft' | 'other'
    label?: string
    items: SettingsTab[]
    labelClassName: string
  }> = [
    {
      id: 'app',
      label: t('settings.group.app'),
      labelClassName:
        'bg-[color-mix(in_srgb,var(--color-accent)_36%,var(--color-surface))] text-[color-mix(in_srgb,var(--color-accent)_65%,var(--color-text))]',
      items: [
        {
          id: 'appGeneral',
          label: t('settings.section.appGeneral'),
          Icon: IconAdjustments,
          iconClassName: 'text-[var(--color-menu-adjustments)]',
        },
        {
          id: 'appTheme',
          label: t('settings.section.appTheme'),
          Icon: IconPalette,
          iconClassName: 'text-[var(--color-menu-theme)]',
        },
        {
          id: 'appLanguage',
          label: t('settings.section.language'),
          Icon: IconLanguage,
          iconClassName: 'text-[var(--color-menu-language)]',
          beta: true,
        },
      ],
    },
    {
      id: 'minecraft',
      label: t('settings.group.minecraft'),
      labelClassName:
        'bg-[color-mix(in_srgb,#16a34a_28%,var(--color-surface))] text-[color-mix(in_srgb,#16a34a_55%,var(--color-text))]',
      items: [
        {
          id: 'minecraftLaunch',
          label: t('settings.section.minecraftLaunch'),
          Icon: IconPlayerPlay,
          iconClassName: 'text-[var(--color-menu-launch)]',
        },
        {
          id: 'minecraftInitial',
          label: t('settings.section.minecraftInitial'),
          Icon: IconBrandMinecraft,
          iconClassName: 'text-[var(--color-menu-minecraft)]',
        },
        {
          id: 'java',
          label: t('settings.section.java'),
          Icon: IconCoffee,
          iconClassName: 'text-[var(--color-menu-java)]',
        },
      ],
    },
    {
      id: 'other',
      label: t('settings.group.other'),
      labelClassName:
        'bg-[color-mix(in_srgb,var(--color-text)_14%,var(--color-surface))] text-[color-mix(in_srgb,var(--color-text)_72%,var(--color-text-muted))]',
      items: [
        {
          id: 'account',
          label: t('settings.section.account'),
          Icon: IconUsers,
          iconClassName: 'text-[var(--color-menu-account)]',
        },
        {
          id: 'resources',
          label: t('settings.section.resources'),
          Icon: IconFolders,
          iconClassName: 'text-[var(--color-menu-resources)]',
        },
        {
          id: 'privacyCredits',
          label: t('settings.section.privacyCredits'),
          Icon: IconLibrary,
          iconClassName: 'text-[var(--color-menu-privacy)]',
        },
        ...(import.meta.env.DEV
          ? [
              {
                id: 'debug' as const,
                label: t('settings.section.debug'),
                Icon: IconBug,
                iconClassName: 'text-[var(--color-danger)]',
              },
            ]
          : []),
      ],
    },
  ]

  const tabs = navGroups.flatMap((group) => group.items)

  if (!settings) {
    return <p className="text-[var(--color-text-muted)]">{t('common.loading')}</p>
  }

  const currentTab = tabs.find((tab) => tab.id === section)
  const sectionHasHits = !searchActive || matchedSections.has(section)
  const navWheelAccRef = useRef(0)

  const onSettingsNavWheel = (event: ReactWheelEvent<HTMLElement>) => {
    const ids = tabs.map((tab) => tab.id).filter((id) => !searchActive || matchedSections.has(id))
    if (ids.length < 2) return

    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX
    if (delta === 0) return

    // メニュー上ではパネル内スクロールより項目切替を優先
    event.preventDefault()
    event.stopPropagation()

    navWheelAccRef.current += delta
    const threshold = 36
    if (Math.abs(navWheelAccRef.current) < threshold) return
    const dir = navWheelAccRef.current > 0 ? 1 : -1
    navWheelAccRef.current = 0

    const idx = ids.indexOf(section)
    const current = idx < 0 ? 0 : idx
    const next = Math.max(0, Math.min(ids.length - 1, current + dir))
    const nextId = ids[next]
    if (!nextId || nextId === section) return
    const navEl = event.currentTarget
    setSection(nextId)
    requestAnimationFrame(() => {
      const el = navEl.querySelector<HTMLElement>(`[data-settings-nav="${nextId}"]`)
      el?.scrollIntoView({ block: 'nearest' })
    })
  }

  return (
    <div
      className="mx-auto flex h-full min-h-0 max-w-6xl flex-col overflow-hidden text-[var(--color-text)]"
      data-fledge-tutorial="tutorial-settings-page"
    >
      <h1 className="mb-3 shrink-0 text-lg font-medium text-[var(--color-text)]">
        {t('settings.title')}
      </h1>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(15.5rem,max-content)_minmax(0,1fr)] gap-5 overflow-hidden">
        <nav
          className="season-readable-panel flex h-fit max-h-full w-max max-w-[17.5rem] min-w-[15.5rem] flex-col self-start overflow-x-hidden overflow-y-auto px-2.5 py-2.5"
          aria-label={t('settings.title')}
          onWheel={onSettingsNavWheel}
        >
          <div
            ref={(el) => {
              containerRef.current = el
            }}
            className="relative flex w-full min-w-0 flex-col gap-1"
          >
            <SlidingSelectionPill pill={pill} ready={pillReady} />
            {navGroups.map((group, groupIndex) => (
              <div
                key={group.id}
                className={groupIndex > 0 ? 'mt-4 w-full min-w-0' : 'w-full min-w-0'}
              >
                {group.label ? (
                  <p
                    className={[
                      'mb-1.5 w-fit max-w-full whitespace-normal break-words rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium leading-snug tracking-wide',
                      group.labelClassName,
                    ].join(' ')}
                  >
                    {group.label}
                  </p>
                ) : null}
                <div className="flex w-full min-w-0 flex-col gap-1">
                  {group.items.map((tab) => {
                    const TabIcon = tab.Icon
                    const active = section === tab.id
                    const dimmed = searchActive && !matchedSections.has(tab.id)
                    return (
                      <button
                        key={tab.id}
                        ref={(el) => setItemRef(tab.id, el)}
                        type="button"
                        data-settings-nav={tab.id}
                        className={[
                          'relative z-[1] flex w-full min-w-0 items-start gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm transition-colors duration-100',
                          active
                            ? 'font-medium text-[var(--color-selection)]'
                            : dimmed
                              ? 'text-[var(--color-text-muted)]/45 hover:bg-[var(--color-hover)] hover:text-[var(--color-text-muted)]'
                              : 'text-[var(--color-text-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]',
                        ].join(' ')}
                        onClick={() => setSection(tab.id)}
                      >
                        <TabIcon
                          size={18}
                          stroke={1.7}
                          className={[
                            'mt-0.5 shrink-0',
                            dimmed ? 'opacity-45' : '',
                            tab.iconClassName,
                          ].join(' ')}
                        />
                        <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug">
                          {tab.label}
                          {tab.beta ? (
                            <span className="locale-chrome-badge ml-1.5 inline-block align-middle rounded-full bg-[var(--color-version-snapshot)]/15 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-[var(--color-version-snapshot)]">
                              {t('settings.language.beta')}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </nav>

        <div
          className={[
            'route-page flex min-h-0 min-w-0 flex-col overflow-hidden',
            'gap-4',
          ].join(' ')}
          data-fledge-tutorial="tutorial-settings-content"
        >
          <div className="relative w-full shrink-0">
            <IconSearch
              size={16}
              stroke={1.75}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]"
              aria-hidden
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('settings.searchPlaceholder')}
              aria-label={t('settings.searchPlaceholder')}
              className="w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-input)] py-2 pl-9 pr-9 text-sm text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-accent)]"
            />
            {searchQuery ? (
              <button
                type="button"
                className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-[var(--color-text-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]"
                aria-label={t('common.close')}
                onClick={() => setSearchQuery('')}
              >
                <IconX size={14} stroke={2} aria-hidden />
              </button>
            ) : null}
          </div>

          <div
            key={section}
            className={[
              'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
              'gap-4',
            ].join(' ')}
          >
            {currentTab ? (
              <h2 className="flex min-w-0 shrink-0 items-center gap-2 text-lg font-medium tracking-tight text-[var(--color-text)]">
                <currentTab.Icon
                  size={22}
                  stroke={1.7}
                  className={['shrink-0', currentTab.iconClassName].join(' ')}
                />
                <span className="min-w-0 leading-snug">{currentTab.label}</span>
                {currentTab.beta ? (
                  <span className="locale-chrome-badge shrink-0 rounded-full bg-[var(--color-version-snapshot)]/15 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-[var(--color-version-snapshot)]">
                    {t('settings.language.beta')}
                  </span>
                ) : null}
              </h2>
            ) : null}

            {message ? (
              <div className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--color-accent-soft)] px-3 py-2 text-sm">
                {message}
              </div>
            ) : null}

            {searchActive && !sectionHasHits ? (
              <p className="text-sm text-[var(--color-text-muted)]">{t('settings.searchEmpty')}</p>
            ) : null}

            {section === 'minecraftLaunch' && sectionHasHits ? (
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-hidden pr-1 overscroll-contain">
                {showItem('fullscreen') ||
                showItem('gameWindowSize') ||
                showItem('minimizeOnLaunch') ||
                showItem('focusOnGameExit') ||
                showItem('sandboxEnabled') ||
                showItem('memory') ||
                showItem('defaultJvmArgs') ? (
                  <Section title={t('settings.block.behavior')}>
                    <div className="space-y-2">
                      {showItem('minimizeOnLaunch') ? (
                        <BehaviorToggle
                          icon={IconWindowMinimize}
                          iconClassName="text-[var(--color-menu-launch)]"
                          label={t('settings.minimizeOnLaunch')}
                          hint={t('settings.minimizeOnLaunchHint')}
                          checked={settings.minimizeOnLaunch}
                          onChange={(minimizeOnLaunch) => saveMutation.mutate({ minimizeOnLaunch })}
                        />
                      ) : null}
                      {showItem('focusOnGameExit') ? (
                        <BehaviorToggle
                          icon={IconWindowMaximize}
                          iconClassName="text-[var(--color-nav-home)]"
                          label={t('settings.focusOnGameExit')}
                          hint={t('settings.focusOnGameExitHint')}
                          checked={settings.focusOnGameExit}
                          onChange={(focusOnGameExit) => saveMutation.mutate({ focusOnGameExit })}
                        />
                      ) : null}
                      {showItem('fullscreen') ? (
                        <BehaviorToggle
                          icon={IconArrowsMaximize}
                          iconClassName="text-[var(--color-menu-minecraft)]"
                          label={t('settings.fullscreen')}
                          hint={t('settings.fullscreenHint')}
                          checked={settings.gameFullscreen}
                          onChange={(gameFullscreen) => saveMutation.mutate({ gameFullscreen })}
                        />
                      ) : null}
                      {showItem('sandboxEnabled') ? (
                        <BehaviorToggle
                          icon={IconShieldLock}
                          iconClassName="text-[var(--color-menu-minecraft)]"
                          label={t('settings.sandboxEnabled')}
                          hint={t('settings.sandboxEnabledHint')}
                          checked={settings.sandboxEnabled ?? false}
                          onChange={(sandboxEnabled) => saveMutation.mutate({ sandboxEnabled })}
                        />
                      ) : null}
                    </div>
                    {showItem('gameWindowSize') ? (
                      <WindowSizeFields
                        title={t('settings.windowSize')}
                        hint={t('settings.windowSizeHint')}
                        width={settings.gameWindowWidth}
                        height={settings.gameWindowHeight}
                        minWidth={GAME_WINDOW_MIN_WIDTH}
                        maxWidth={7680}
                        minHeight={GAME_WINDOW_MIN_HEIGHT}
                        maxHeight={4320}
                        presets={GAME_WINDOW_SIZE_PRESETS}
                        disabled={settings.gameFullscreen}
                        onCommitWidth={(gameWindowWidth) =>
                          saveMutation.mutate({ gameWindowWidth })
                        }
                        onCommitHeight={(gameWindowHeight) =>
                          saveMutation.mutate({ gameWindowHeight })
                        }
                        onCommitSize={(gameWindowWidth, gameWindowHeight) =>
                          saveMutation.mutate({ gameWindowWidth, gameWindowHeight })
                        }
                      />
                    ) : null}
                    {showItem('memory') ? (
                      <MemorySnapSlider
                        label={t('settings.memory')}
                        hint={t('settings.memoryHint')}
                        value={settings.defaultMemoryMaxMb}
                        onChange={(defaultMemoryMaxMb) =>
                          saveMutation.mutate({ defaultMemoryMaxMb })
                        }
                      />
                    ) : null}
                    {showItem('defaultJvmArgs') ? (
                      <TextField
                        label={t('settings.defaultJvmArgs')}
                        hint={t('settings.defaultJvmArgsHint')}
                        value={settings.defaultJvmArgs.join(' ')}
                        onChange={(e) =>
                          saveMutation.mutate({
                            defaultJvmArgs: e.target.value
                              .split(/\s+/)
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                      />
                    ) : null}
                  </Section>
                ) : null}
              </div>
            ) : null}

            {section === 'minecraftInitial' && sectionHasHits ? (
              <MinecraftInitialSettingsPanel
                value={settings.minecraftInitialSettings}
                onChange={(minecraftInitialSettings) =>
                  saveMutation.mutate({ minecraftInitialSettings })
                }
                searchQuery={searchQuery}
                isItemVisible={showItem}
                labels={{
                  hint: t('settings.minecraftInitial.hint'),
                  reset: t('settings.minecraftInitial.reset'),
                  mcDefault: t('settings.minecraftInitial.mcDefault'),
                  game: t('settings.minecraftInitial.group.game'),
                  audio: t('settings.minecraftInitial.group.audio'),
                  video: t('settings.minecraftInitial.group.video'),
                  controls: t('settings.minecraftInitial.group.controls'),
                  lang: t('settings.minecraftInitial.lang'),
                  langSearch: t('settings.minecraftInitial.langSearch'),
                  langEmpty: t('settings.minecraftInitial.langEmpty'),
                  subtitles: t('settings.minecraftInitial.subtitles'),
                  autoJump: t('settings.minecraftInitial.autoJump'),
                  fov: t('settings.minecraftInitial.fov'),
                  masterVolume: t('settings.minecraftInitial.masterVolume'),
                  music: t('settings.minecraftInitial.music'),
                  maxFps: t('settings.minecraftInitial.maxFps'),
                  vsync: t('settings.minecraftInitial.vsync'),
                  fpsCondition: t('settings.minecraftInitial.fpsCondition'),
                  fpsConditionAfk: t('settings.minecraftInitial.fpsConditionAfk'),
                  fpsConditionMinimized: t('settings.minecraftInitial.fpsConditionMinimized'),
                  guiScale: t('settings.minecraftInitial.guiScale'),
                  guiScaleAuto: t('settings.minecraftInitial.guiScaleAuto'),
                  brightness: t('settings.minecraftInitial.brightness'),
                  renderDistance: t('settings.minecraftInitial.renderDistance'),
                  simulationDistance: t('settings.minecraftInitial.simulationDistance'),
                  mouseSensitivity: t('settings.minecraftInitial.mouseSensitivity'),
                  on: t('common.on'),
                  off: t('common.off'),
                  unlimited: t('settings.minecraftInitial.unlimited'),
                  chunks: t('settings.minecraftInitial.chunks'),
                  degrees: t('settings.minecraftInitial.degrees'),
                  normal: t('settings.minecraftInitial.normal'),
                  quakePro: t('settings.minecraftInitial.quakePro'),
                  moody: t('settings.minecraftInitial.moody'),
                  bright: t('settings.minecraftInitial.bright'),
                }}
              />
            ) : null}

            {section !== 'minecraftInitial' && section !== 'minecraftLaunch' && sectionHasHits ? (
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-hidden pr-1 overscroll-contain">
                {section === 'account' && showItem('account') ? (
                  <Section>
                    {(() => {
                      const account = sessionQuery.data?.account
                      const status = sessionQuery.data?.status
                      const accounts = accountsQuery.data ?? []
                      const showUserFace =
                        Boolean(account) && status !== 'expired' && status !== 'logged_out'
                      const faceUrl = showUserFace
                        ? (accountFaceQuery.data ?? mcFaceUrl(account, 64))
                        : null

                      return (
                        <div className="space-y-5">
                          {account ? (
                            <div className="space-y-4">
                              <div className="flex flex-wrap items-center gap-4">
                                {faceUrl ? (
                                  <McFaceAvatar src={faceUrl} size={64} radius="md" />
                                ) : status === 'expired' ? (
                                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-accent-soft)] text-[var(--color-text-muted)]">
                                    <IconUser size={36} stroke={1.75} aria-hidden />
                                  </div>
                                ) : (
                                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-accent-soft)] text-lg font-medium text-[var(--color-text)]">
                                    {account.displayName.slice(0, 1)}
                                  </div>
                                )}
                                <div className="min-w-0 space-y-1">
                                  <p className="text-xs text-[var(--color-text-muted)]">
                                    {t('settings.account.current')}
                                  </p>
                                  <p className="truncate text-lg font-medium text-[var(--color-text)]">
                                    {account.displayName}
                                  </p>
                                  <p className="text-xs text-[var(--color-text-muted)]">
                                    {status === 'expired'
                                      ? t('auth.status.expired')
                                      : status === 'refreshing'
                                        ? t('auth.status.refreshing')
                                        : t('auth.status.loggedIn')}
                                  </p>
                                </div>
                              </div>

                              <dl className="space-y-3 text-sm">
                                <div>
                                  <dt className="text-xs text-[var(--color-text-muted)]">
                                    {t('settings.account.uuid')}
                                  </dt>
                                  <dd className="mt-0.5 break-all font-mono text-xs text-[var(--color-text)]">
                                    {account.uuid}
                                  </dd>
                                </div>
                              </dl>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-start gap-4">
                              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-accent-soft)] text-[var(--color-text-muted)]">
                                <IconUser size={36} stroke={1.75} aria-hidden />
                              </div>
                              <div className="min-w-0 space-y-2">
                                <p className="text-sm text-[var(--color-text-muted)]">
                                  {t('auth.status.loggedOut')}
                                </p>
                                <p className="text-sm leading-relaxed text-[var(--color-text-muted)]">
                                  {t('settings.account.notLoggedInHint')}
                                </p>
                              </div>
                            </div>
                          )}

                          {accounts.length > 0 ? (
                            <div className="space-y-2 border-t border-[var(--color-border)] pt-4">
                              <h3 className="text-sm font-medium text-[var(--color-text)]">
                                {t('auth.savedAccounts')}
                              </h3>
                              <ul className="space-y-2">
                                {accounts.map((a) => {
                                  const active = a.id === account?.id
                                  const aFace =
                                    active && showUserFace
                                      ? (accountFaceQuery.data ?? mcFaceUrl(a, 40))
                                      : mcFaceUrl(a, 40)
                                  return (
                                    <li
                                      key={a.id}
                                      className="flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2"
                                    >
                                      {aFace ? (
                                        <McFaceAvatar
                                          src={aFace}
                                          size={40}
                                          radius="md"
                                          className="bg-[var(--color-bg)]"
                                        />
                                      ) : (
                                        <span className="h-10 w-10 shrink-0 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)]" />
                                      )}
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium text-[var(--color-text)]">
                                          {a.displayName}
                                          {active ? (
                                            <span className="ml-2 text-[10px] font-medium text-[var(--color-selection)]">
                                              {t('auth.active')}
                                            </span>
                                          ) : null}
                                        </p>
                                        <p className="truncate font-mono text-[10px] text-[var(--color-text-muted)]">
                                          {a.uuid}
                                        </p>
                                      </div>
                                      {!active ? (
                                        <Button
                                          disabled={switchAccountMutation.isPending}
                                          onClick={() => switchAccountMutation.mutate(a.id)}
                                        >
                                          {t('auth.useAccount')}
                                        </Button>
                                      ) : null}
                                      <Button
                                        variant="danger"
                                        disabled={logoutMutation.isPending}
                                        onClick={() => logoutMutation.mutate(a.id)}
                                      >
                                        {t('auth.removeAccount')}
                                      </Button>
                                    </li>
                                  )
                                })}
                              </ul>
                            </div>
                          ) : null}

                          <div className="flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-4">
                            <Button
                              variant="primary"
                              disabled={addAccountMutation.isPending}
                              onClick={() => addAccountMutation.mutate()}
                            >
                              {t('auth.addAccount')}
                            </Button>
                          </div>

                          <p className="text-sm leading-relaxed text-[var(--color-text-muted)]">
                            {t('settings.account.multiHint')}
                          </p>
                        </div>
                      )
                    })()}
                  </Section>
                ) : null}

                {section === 'appGeneral' ? (
                  <>
                    <Section title={t('settings.block.windowGeneral')}>
                      {!searchActive ? (
                        <p className="text-sm leading-relaxed text-[var(--color-text-muted)]">
                          {t('settings.windowGeneralHint')}
                        </p>
                      ) : null}
                      {showItem('launcherWindowSize') ? (
                        <WindowSizeFields
                          title={t('settings.launcherWindowSize')}
                          hint={t('settings.launcherWindowSizeHint')}
                          width={settings.launcherWindowWidth}
                          height={settings.launcherWindowHeight}
                          minWidth={LAUNCHER_WINDOW_MIN_WIDTH}
                          maxWidth={7680}
                          minHeight={LAUNCHER_WINDOW_MIN_HEIGHT}
                          maxHeight={4320}
                          presets={LAUNCHER_WINDOW_SIZE_PRESETS}
                          onCommitWidth={(launcherWindowWidth) =>
                            saveMutation.mutate(
                              launcherWindowPatch(
                                launcherWindowWidth,
                                settings.launcherWindowHeight,
                              ),
                            )
                          }
                          onCommitHeight={(launcherWindowHeight) =>
                            saveMutation.mutate(
                              launcherWindowPatch(
                                settings.launcherWindowWidth,
                                launcherWindowHeight,
                              ),
                            )
                          }
                          onCommitSize={(launcherWindowWidth, launcherWindowHeight) =>
                            saveMutation.mutate(
                              launcherWindowPatch(launcherWindowWidth, launcherWindowHeight),
                            )
                          }
                        />
                      ) : null}
                      {showItem('uiScale') ? (
                        <UiScalePicker
                          value={settings.uiScale}
                          onChange={(uiScale) => saveMutation.mutate({ uiScale })}
                        />
                      ) : null}
                      {showItem('libraryCardSize') ? (
                        <LibraryCardSizeSlider
                          value={settings.libraryCardSize ?? LIBRARY_CARD_SIZE_DEFAULT}
                          onChange={(libraryCardSize) => saveMutation.mutate({ libraryCardSize })}
                        />
                      ) : null}
                      {showItem('homeNewsVisible') ? (
                        <Toggle
                          label={t('settings.homeNewsVisible')}
                          hint={t('settings.homeNewsVisibleHint')}
                          checked={settings.homeNewsVisible}
                          onChange={(homeNewsVisible) => saveMutation.mutate({ homeNewsVisible })}
                        />
                      ) : null}
                      {showItem('discordRichPresence') ? (
                        <Toggle
                          label={t('settings.discordRichPresence')}
                          hint={t('settings.discordRichPresenceHint')}
                          checked={settings.discordRichPresence}
                          onChange={(discordRichPresence) =>
                            saveMutation.mutate({ discordRichPresence })
                          }
                        />
                      ) : null}
                      {showItem('hardwareAcceleration') ? (
                        <Toggle
                          label={t('settings.hardwareAcceleration')}
                          hint={t('settings.hardwareAccelerationHint')}
                          checked={settings.hardwareAcceleration}
                          onChange={(hardwareAcceleration) =>
                            saveRestartRequiredSetting({ hardwareAcceleration })
                          }
                        />
                      ) : null}
                    </Section>
                  </>
                ) : null}

                {section === 'appLanguage' && showItem('language') ? (
                  <Section title={t('settings.block.language')}>
                    <p className="text-sm leading-relaxed text-[var(--color-text-muted)]">
                      {t('settings.language.hint')}
                    </p>
                    <p className="rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--color-text-muted)]">
                      {t('settings.language.aiNotice')}
                    </p>
                    <div
                      role="radiogroup"
                      aria-label={t('settings.section.language')}
                      className="space-y-1.5"
                    >
                      {appLocales.map((locale) => {
                        const selected = settings.locale === locale.id
                        return (
                          <button
                            key={locale.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            className={[
                              'flex w-full items-center justify-between rounded-[var(--radius-sm)] border px-3.5 py-2.5 text-left text-sm transition',
                              selected
                                ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-text)]'
                                : 'border-[var(--color-border)] hover:bg-[var(--color-hover)]',
                            ].join(' ')}
                            onClick={() => {
                              if (selected) return
                              saveMutation.mutate({ locale: locale.id })
                            }}
                          >
                            <span className="font-medium">
                              {i18n.getFixedT(locale.id)(locale.labelKey)}
                            </span>
                            {selected ? (
                              <span className="text-xs text-[var(--color-accent)]">
                                {t('settings.language.selected')}
                              </span>
                            ) : null}
                          </button>
                        )
                      })}
                    </div>
                  </Section>
                ) : null}

                {section === 'appTheme'
                  ? (() => {
                      const themeTabs = (
                        [
                          {
                            id: 'standard' as const,
                            label: t('settings.block.standardTheme'),
                            visible: showItem('themeStandard'),
                          },
                          {
                            id: 'season' as const,
                            label: t('settings.block.seasonTheme'),
                            visible: showItem('themeSeason'),
                          },
                          {
                            id: 'custom' as const,
                            label: t('settings.block.customTheme'),
                            visible: showItem('themeCustom'),
                          },
                        ] as const
                      ).filter((tab) => tab.visible)
                      const activeThemeTab =
                        themeTabs.find((tab) => tab.id === themeFamilyTab)?.id ??
                        themeTabs[0]?.id ??
                        'standard'

                      if (themeTabs.length === 0) return null

                      return (
                        <div
                          className="flex flex-col gap-3"
                          data-fledge-tutorial="tutorial-settings-theme"
                        >
                          <SlidingPillTabs
                            aria-label={t('settings.section.appTheme')}
                            size="md"
                            activeId={activeThemeTab}
                            onChange={(id) =>
                              setThemeFamilyTab(id as 'standard' | 'season' | 'custom')
                            }
                            className="w-fit max-w-full"
                            items={themeTabs.map((tab) => ({
                              id: tab.id,
                              label: tab.label,
                            }))}
                          />
                          <section className="space-y-4 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                            {activeThemeTab === 'standard' ? (
                              <div className="flex flex-col gap-3">
                                <ThemeModePicker
                                  value={
                                    settings.themeFamily === 'standard' ||
                                    (settings.themeFamily === 'custom' &&
                                      !settings.customThemeImageId)
                                      ? settings.themeMode
                                      : null
                                  }
                                  labels={{
                                    light: t('settings.theme.light'),
                                    dark: t('settings.theme.dark'),
                                    color: t('settings.theme.color'),
                                    oled: t('settings.theme.oled'),
                                    system: t('settings.theme.system'),
                                  }}
                                  onChange={(mode) => {
                                    if (mode === 'color' && settings.themeMode !== 'color') {
                                      const colors = defaultThemeColorsForMode(settings.themeMode)
                                      saveMutation.mutate({
                                        themeFamily: 'standard',
                                        themeMode: mode,
                                        seasonThemeId: null,
                                        themeColor: colors.base,
                                        themeAccentColor: colors.accent,
                                      })
                                      return
                                    }
                                    saveMutation.mutate({
                                      themeFamily: 'standard',
                                      themeMode: mode,
                                      seasonThemeId: null,
                                    })
                                  }}
                                />
                                <ThemeColorPicker
                                  value={{
                                    base: settings.themeColor ?? { r: 247, g: 250, b: 252 },
                                    accent: settings.themeAccentColor ?? { r: 107, g: 197, b: 217 },
                                  }}
                                  disabled={
                                    !(
                                      settings.themeFamily === 'standard' ||
                                      (settings.themeFamily === 'custom' &&
                                        !settings.customThemeImageId)
                                    ) || settings.themeMode !== 'color'
                                  }
                                  onChange={handleThemeColorChange}
                                />
                              </div>
                            ) : null}

                            {activeThemeTab === 'season' ? (
                              <div className="flex flex-col gap-3">
                                <SeasonTonePicker
                                  value={coerceSeasonTone(settings.themeMode)}
                                  disabled={
                                    settings.themeFamily !== 'season' ||
                                    !settings.seasonThemeId ||
                                    !seasonSupportsToneSwitch(settings.seasonThemeId)
                                  }
                                  onChange={(tone) => {
                                    if (
                                      settings.themeFamily !== 'season' ||
                                      !settings.seasonThemeId
                                    )
                                      return
                                    if (!seasonSupportsToneSwitch(settings.seasonThemeId)) return
                                    saveMutation.mutate({
                                      themeFamily: 'season',
                                      seasonThemeId: settings.seasonThemeId,
                                      themeMode: tone,
                                    })
                                  }}
                                />
                                <ThemeSeasonPicker
                                  value={
                                    settings.themeFamily === 'season'
                                      ? settings.seasonThemeId
                                      : null
                                  }
                                  onChange={(id) => {
                                    saveMutation.mutate({
                                      themeFamily: 'season',
                                      seasonThemeId: id,
                                      themeMode: coerceSeasonTone(settings.themeMode),
                                    })
                                  }}
                                />
                              </div>
                            ) : null}

                            {activeThemeTab === 'custom' ? (
                              <div className="flex flex-col gap-3">
                                <ThemeCustomPicker
                                  value={
                                    settings.themeFamily === 'custom'
                                      ? settings.customThemeImageId
                                      : null
                                  }
                                  history={settings.customThemeHistory ?? []}
                                  onSelect={(id) => {
                                    saveMutation.mutate({
                                      themeFamily: 'custom',
                                      customThemeImageId: id,
                                      seasonThemeId: null,
                                    })
                                  }}
                                  onSettings={(next) => {
                                    queryClient.setQueryData(['settings'], next)
                                  }}
                                />
                              </div>
                            ) : null}
                          </section>
                        </div>
                      )
                    })()
                  : null}

                {section === 'privacyCredits' ? (
                  <>
                    {showItem('privacy') ? (
                      <Section title={t('settings.block.privacy')}>
                        <p className="whitespace-pre-line text-sm text-[var(--color-text-muted)]">
                          {t('settings.privacyNote')}
                        </p>
                      </Section>
                    ) : null}
                    {showItem('credits') ? (
                      <Section title={t('settings.block.credits')}>
                        <AppCredits />
                      </Section>
                    ) : null}
                    {showItem('about') ? (
                      <Section title={t('settings.block.about')}>
                        <p className="whitespace-pre-line text-sm text-[var(--color-text-muted)]">
                          {t('settings.aboutNote')}
                        </p>
                      </Section>
                    ) : null}
                  </>
                ) : null}

                {import.meta.env.DEV && section === 'debug' ? (
                  <>
                    {showItem('debug.libraryGrid') ||
                    showItem('debug.libraryPlaceholders') ||
                    showItem('debug.createSpin') ? (
                      <Section title={t('settings.debug.block.library')}>
                        {showItem('debug.libraryGrid') ? (
                          <Toggle
                            label={t('settings.debug.libraryGrid')}
                            hint={t('settings.debug.libraryGridHint')}
                            checked={debugLibraryGrid}
                            onChange={setDebugLibraryGrid}
                          />
                        ) : null}
                        {showItem('debug.libraryPlaceholders') ? (
                          <Toggle
                            label={t('settings.debug.libraryPlaceholders')}
                            hint={t('settings.debug.libraryPlaceholdersHint')}
                            checked={debugPlaceholders}
                            onChange={setDebugPlaceholders}
                          />
                        ) : null}
                        {showItem('debug.createSpin') ? (
                          <Toggle
                            label={t('settings.debug.createSpin')}
                            hint={t('settings.debug.createSpinHint')}
                            checked={debugCreateSpin}
                            onChange={setDebugCreateSpin}
                          />
                        ) : null}
                      </Section>
                    ) : null}
                    {showItem('debug.launchProgress') || showItem('debug.launchError') ? (
                      <Section title={t('settings.debug.block.launch')}>
                        {showItem('debug.launchProgress') ? (
                          <Toggle
                            label={t('settings.debug.launchProgress')}
                            hint={t('settings.debug.launchProgressHint')}
                            checked={debugLaunchProgress}
                            onChange={setDebugLaunchProgress}
                          />
                        ) : null}
                        {showItem('debug.launchError') ? (
                          <Toggle
                            label={t('settings.debug.launchError')}
                            hint={t('settings.debug.launchErrorHint')}
                            checked={debugLaunchError}
                            onChange={setDebugLaunchError}
                          />
                        ) : null}
                      </Section>
                    ) : null}
                  </>
                ) : null}

                {section === 'java' && showItem('java') ? (
                  <Section>
                    <JavaRuntimePanel onMessage={setMessage} />
                  </Section>
                ) : null}

                {section === 'resources' ? (
                  <>
                    {showItem('appDirectory') ? (
                      <Section title={t('settings.appDirectory')}>
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center gap-2">
                            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-input)] px-3 py-2.5">
                              <IconBox
                                size={18}
                                stroke={1.6}
                                className="shrink-0 text-[var(--color-text-muted)]"
                                aria-hidden
                              />
                              <span className="min-w-0 flex-1 truncate text-sm text-[var(--color-text)]">
                                {appDirectory?.configured ?? '…'}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="grid size-10 shrink-0 place-items-center rounded-full border border-[var(--color-border)] bg-[var(--color-input)] text-[var(--color-text)] transition hover:bg-[var(--color-hover)] disabled:opacity-50"
                              aria-label={t('settings.appDirectoryBrowse')}
                              disabled={setAppDirectoryMutation.isPending}
                              onClick={() => void browseAppDirectory()}
                            >
                              <IconFolderSearch size={18} stroke={1.6} />
                            </button>
                          </div>
                          <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-muted)]">
                            {t('settings.appDirectoryHint')}
                          </p>
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            <Button
                              variant="secondary"
                              disabled={!appDirectory}
                              onClick={() =>
                                appDirectory && void fledgeApi.paths.open(appDirectory.configured)
                              }
                            >
                              {t('settings.openAppDirectory')}
                            </Button>
                            {appDirectory?.isCustom ? (
                              <Button
                                variant="ghost"
                                disabled={setAppDirectoryMutation.isPending}
                                onClick={() => setAppDirectoryMutation.mutate(null)}
                              >
                                {t('settings.appDirectoryReset')}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </Section>
                    ) : null}
                    {showItem('downloads') ? (
                      <Section title={t('settings.block.downloads')}>
                        <label className="flex flex-col gap-1.5 text-sm">
                          <span className="font-medium leading-snug text-[var(--color-text)]">
                            {t('settings.concurrentDownloads')}
                          </span>
                          <span className="text-sm leading-relaxed text-[var(--color-text-muted)]">
                            {t('settings.concurrentDownloadsHint')}
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={32}
                            value={settings.concurrentDownloads}
                            onChange={(e) =>
                              saveMutation.mutate({
                                concurrentDownloads:
                                  Number(e.target.value) || DEFAULT_CONCURRENT_DOWNLOADS,
                              })
                            }
                            className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-input)] px-3 py-2 text-[var(--color-text)]"
                          />
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                          <span className="font-medium leading-snug text-[var(--color-text)]">
                            {t('settings.maxWriteConcurrency')}
                          </span>
                          <span className="text-sm leading-relaxed text-[var(--color-text-muted)]">
                            {t('settings.maxWriteConcurrencyHint')}
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={32}
                            value={settings.maxWriteConcurrency}
                            onChange={(e) =>
                              saveMutation.mutate({
                                maxWriteConcurrency:
                                  Number(e.target.value) || DEFAULT_MAX_WRITE_CONCURRENCY,
                              })
                            }
                            className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-input)] px-3 py-2 text-[var(--color-text)]"
                          />
                        </label>
                      </Section>
                    ) : null}
                    {showItem('options') ? (
                      <Section title={t('settings.block.options')}>
                        <OptionsPanel onMessage={setMessage} />
                      </Section>
                    ) : null}
                    {showItem('tutorial') ? (
                      <Section title={t('settings.block.tutorial')}>
                        <div>
                          <h3 className="text-sm font-medium leading-snug text-[var(--color-text)]">
                            {t('settings.installTutorial')}
                          </h3>
                          <p className="mt-1.5 mb-3 text-sm leading-relaxed text-[var(--color-text-muted)]">
                            {t('settings.installTutorialHint')}
                          </p>
                          <Button
                            variant="secondary"
                            onClick={() => useInstallOnboardingStore.getState().openManual()}
                          >
                            {t('settings.startInstallTutorial')}
                          </Button>
                        </div>
                      </Section>
                    ) : null}
                    {showItem('clearCache') || showItem('resetAll') || showItem('factoryReset') ? (
                      <Section title={t('settings.block.maintenance')} tone="danger">
                        {showItem('clearCache') ? (
                          <div>
                            <h3 className="text-sm font-medium leading-snug text-[var(--color-text)]">
                              {t('settings.clearCache')}
                            </h3>
                            <p className="mt-1.5 mb-3 text-sm leading-relaxed text-[var(--color-text-muted)]">
                              {t('settings.clearCacheHint')}
                            </p>
                            <Button
                              onClick={async () => {
                                await fledgeApi.cache.clear()
                                setMessage(t('settings.cacheCleared'))
                              }}
                            >
                              {t('settings.clearCache')}
                            </Button>
                          </div>
                        ) : null}
                        {showItem('resetAll') ? (
                          <div>
                            <h3 className="text-sm font-medium leading-snug text-[var(--color-text)]">
                              {t('settings.resetAll')}
                            </h3>
                            <p className="mt-1.5 mb-3 text-sm leading-relaxed text-[var(--color-text-muted)]">
                              {t('settings.resetAllHint')}
                            </p>
                            <Button
                              variant="warning"
                              disabled={resetMutation.isPending}
                              onClick={() => setResetConfirmOpen(true)}
                            >
                              {t('settings.resetAll')}
                            </Button>
                          </div>
                        ) : null}
                        {showItem('factoryReset') ? (
                          <div>
                            <h3 className="text-sm font-medium leading-snug text-[var(--color-text)]">
                              {t('settings.factoryReset')}
                            </h3>
                            <p className="mt-1.5 mb-3 text-sm leading-relaxed text-[var(--color-text-muted)]">
                              {t('settings.factoryResetHint')}
                            </p>
                            <Button
                              variant="danger"
                              disabled={factoryResetBusy}
                              onClick={() => setFactoryResetOpen(true)}
                            >
                              {factoryResetBusy
                                ? t('settings.factoryResetPending')
                                : t('settings.factoryReset')}
                            </Button>
                          </div>
                        ) : null}
                      </Section>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <Dialog
        open={restartNoticeOpen}
        title={t('settings.restartNoticeTitle')}
        onClose={() => setRestartNoticeOpen(false)}
        footer={
          <>
            <Button type="button" onClick={() => setRestartNoticeOpen(false)}>
              {t('settings.restartNoticeOk')}
            </Button>
            <Button
              variant="primary"
              type="button"
              onClick={() => {
                void fledgeApi.app.relaunch()
              }}
            >
              {t('settings.restartNoticeRestart')}
            </Button>
          </>
        }
      >
        <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--color-text)]">
          {t('settings.restartNoticeBody')}
        </p>
      </Dialog>
      <ConfirmDialog
        open={resetConfirmOpen}
        title={t('settings.resetAll')}
        body={t('settings.resetAllConfirm')}
        confirmLabel={t('settings.resetAll')}
        confirmVariant="warning"
        pending={resetMutation.isPending}
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          resetMutation.mutate(undefined, {
            onSettled: () => setResetConfirmOpen(false),
          })
        }}
      />
      <Dialog
        open={resetDoneOpen}
        title={t('settings.resetAllDoneTitle')}
        onClose={() => setResetDoneOpen(false)}
        compact
        footer={
          <Button type="button" variant="primary" onClick={() => setResetDoneOpen(false)}>
            {t('common.close')}
          </Button>
        }
      >
        <p className="text-sm leading-relaxed text-[var(--color-text)]">
          {t('settings.resetAllDone')}
        </p>
      </Dialog>
      <Dialog
        open={factoryResetOpen}
        title={
          factoryResetBusy ? t('settings.factoryResetPending') : t('settings.factoryResetConfirm')
        }
        onClose={() => {
          if (!factoryResetBusy) {
            setFactoryResetOpen(false)
            setFactoryResetProgress(null)
          }
        }}
        dismissible={!factoryResetBusy}
        compact
        footer={
          factoryResetBusy ? null : (
            <>
              <Button type="button" onClick={() => setFactoryResetOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={!factoryResetConfirmReady}
                className={[
                  'transition-opacity duration-500',
                  factoryResetConfirmReady ? 'opacity-100' : '!opacity-35',
                ].join(' ')}
                onClick={() => factoryResetMutation.mutate()}
              >
                {t('settings.factoryReset')}
              </Button>
            </>
          )
        }
      >
        {factoryResetBusy ? (
          <div className="space-y-2 py-1">
            <p className="text-center text-xs text-[var(--color-text-muted)]">
              {t(factoryResetProgress?.messageKey ?? 'settings.factoryReset.progress.data')}
            </p>
            <ProgressBar percent={factoryResetProgress?.percent ?? 0} />
            <p className="text-center text-[10px] leading-snug text-[var(--color-text-muted)]">
              {t('settings.factoryReset.progressHint')}
            </p>
          </div>
        ) : (
          <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--color-text)]">
            {t('settings.factoryResetConfirmBody')}
          </p>
        )}
      </Dialog>
    </div>
  )
}

function Section({
  title,
  children,
  tone = 'default',
}: {
  title?: string
  children: React.ReactNode
  tone?: 'default' | 'danger'
}) {
  return (
    <section
      className={[
        'space-y-4 rounded-[var(--radius-md)] border p-4',
        tone === 'danger'
          ? 'border-[color-mix(in_srgb,var(--color-danger)_32%,var(--color-border))] bg-[color-mix(in_srgb,var(--color-danger)_6%,var(--color-surface))]'
          : 'border-[var(--color-border)] bg-[var(--color-surface)]',
      ].join(' ')}
    >
      {title ? <BlockHeading>{title}</BlockHeading> : null}
      {children}
    </section>
  )
}

function BlockHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-base font-medium leading-snug tracking-tight text-[var(--color-text)]">
      {children}
    </h2>
  )
}

const UI_SCALE_OPTIONS: UiScale[] = ['compact', 'normal', 'large', 'wide']

function UiScalePicker({
  value,
  onChange,
}: {
  value: UiScale
  onChange: (value: UiScale) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center justify-between gap-4 py-0.5 text-sm">
      <span className="min-w-0">
        <span className="font-medium leading-snug text-[var(--color-text)]">
          {t('settings.uiScale')}
        </span>
        <span className="mt-1.5 block text-sm leading-relaxed text-[var(--color-text-muted)]">
          {t('settings.uiScaleHint')}
        </span>
      </span>
      <Select
        className="w-36 shrink-0"
        value={value}
        options={UI_SCALE_OPTIONS.map((option) => ({
          value: option,
          label: t(`settings.uiScale.${option}`),
        }))}
        onChange={(e) => {
          const next = e.currentTarget.value
          if (next === 'compact' || next === 'normal' || next === 'large' || next === 'wide') {
            onChange(next)
          }
        }}
      />
    </div>
  )
}

/** メモリ設定などと同じ spring。離すとつまみが刻みへ追いつく */
const CARD_SIZE_SLIDER_SPRING =
  'left 420ms cubic-bezier(0.22, 1, 0.36, 1), width 420ms cubic-bezier(0.22, 1, 0.36, 1)'

function clampCardSize(n: number): LibraryCardSize {
  return Math.min(
    LIBRARY_CARD_SIZE_MAX,
    Math.max(LIBRARY_CARD_SIZE_MIN, Math.round(n)),
  ) as LibraryCardSize
}

function cardSizeRatio(size: number): number {
  return (
    (size - LIBRARY_CARD_SIZE_MIN) /
    (LIBRARY_CARD_SIZE_MAX - LIBRARY_CARD_SIZE_MIN || 1)
  )
}

function cardSizeFromRatio(ratio: number): LibraryCardSize {
  const raw =
    LIBRARY_CARD_SIZE_MIN +
    Math.min(1, Math.max(0, ratio)) * (LIBRARY_CARD_SIZE_MAX - LIBRARY_CARD_SIZE_MIN)
  return clampCardSize(raw)
}

function cardSizeRatioAtClientX(track: HTMLDivElement, clientX: number): number {
  const rect = track.getBoundingClientRect()
  if (rect.width <= 0) return 0
  return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
}

function LibraryCardSizeSlider({
  value,
  onChange,
}: {
  value: LibraryCardSize
  onChange: (value: LibraryCardSize) => void
}) {
  const { t } = useTranslation()
  const trackRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  /** ドラッグ中の連続位置（0〜1）。離すと必ず 1〜5 のどれかへスナップする */
  const [dragRatio, setDragRatio] = useState<number | null>(null)
  const [optimistic, setOptimistic] = useState<LibraryCardSize | null>(null)

  const committed = clampCardSize(value)
  useEffect(() => {
    if (optimistic !== null && committed === optimistic) setOptimistic(null)
  }, [committed, optimistic])

  const display = optimistic ?? committed
  const dragging = dragRatio !== null
  const visualRatio = dragRatio ?? cardSizeRatio(display)
  const nearestWhileDrag = cardSizeFromRatio(visualRatio)
  const percent = visualRatio * 100
  const levelForLabel = dragging ? nearestWhileDrag : display
  const levelLabel = t(`settings.libraryCardSize.level${levelForLabel}`)

  const commit = (next: LibraryCardSize) => {
    setOptimistic(next)
    setDragRatio(null)
    if (next !== committed) onChange(next)
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const track = trackRef.current
    if (!track) return
    draggingRef.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    setOptimistic(null)
    setDragRatio(cardSizeRatioAtClientX(track, e.clientX))
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !trackRef.current) return
    setDragRatio(cardSizeRatioAtClientX(trackRef.current, e.clientX))
  }

  const finishPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    const track = trackRef.current
    const ratio = track
      ? cardSizeRatioAtClientX(track, e.clientX)
      : (dragRatio ?? cardSizeRatio(committed))
    // 中途半端な位置でも必ず最寄りの段階へスナップする
    commit(cardSizeFromRatio(ratio))
  }

  return (
    <div className="flex items-center justify-between gap-4 py-0.5 text-sm">
      <span className="min-w-0 flex-1">
        <span className="font-medium leading-snug text-[var(--color-text)]">
          {t('settings.libraryCardSize')}
        </span>
        <span className="mt-1.5 block text-sm leading-relaxed text-[var(--color-text-muted)]">
          {t('settings.libraryCardSizeHint')}
        </span>
      </span>
      <div className="w-80 shrink-0">
        <div className="mb-0.5 text-right text-xs font-medium tabular-nums text-[var(--color-text)]">
          {levelLabel}
        </div>
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label={t('settings.libraryCardSize')}
          aria-valuemin={LIBRARY_CARD_SIZE_MIN}
          aria-valuemax={LIBRARY_CARD_SIZE_MAX}
          aria-valuenow={levelForLabel}
          aria-valuetext={levelLabel}
          className="relative flex h-7 w-full cursor-grab items-center touch-none select-none active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={finishPointer}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault()
              commit(clampCardSize(committed - 1))
            }
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault()
              commit(clampCardSize(committed + 1))
            }
            if (e.key === 'Home') {
              e.preventDefault()
              commit(LIBRARY_CARD_SIZE_MIN)
            }
            if (e.key === 'End') {
              e.preventDefault()
              commit(LIBRARY_CARD_SIZE_MAX)
            }
          }}
        >
          <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-[var(--color-border)]">
            <div
              className="h-full rounded-full bg-[var(--color-accent)] will-change-[width]"
              style={{
                width: `${percent}%`,
                transition: dragging ? 'none' : CARD_SIZE_SLIDER_SPRING,
              }}
            />
          </div>
          {Array.from({ length: LIBRARY_CARD_SIZE_MAX - LIBRARY_CARD_SIZE_MIN + 1 }, (_, i) => {
            const step = (LIBRARY_CARD_SIZE_MIN + i) as LibraryCardSize
            const active = levelForLabel === step
            return (
              <button
                key={step}
                type="button"
                tabIndex={-1}
                aria-label={t(`settings.libraryCardSize.level${step}`)}
                className={[
                  'absolute z-[5] size-2 -translate-x-1/2 rounded-full border transition-[transform,background-color,border-color] duration-200',
                  active
                    ? 'pointer-events-none scale-125 border-[var(--color-accent)] bg-[var(--color-accent)]'
                    : '',
                  !active && step === LIBRARY_CARD_SIZE_DEFAULT
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent)]'
                    : '',
                  !active && step !== LIBRARY_CARD_SIZE_DEFAULT
                    ? 'border-[var(--color-accent)]/55 bg-[var(--color-surface)]'
                    : '',
                ].join(' ')}
                style={{ left: `${cardSizeRatio(step) * 100}%` }}
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={(ev) => {
                  ev.stopPropagation()
                  commit(step)
                }}
              />
            )
          })}
          <div
            className="pointer-events-auto absolute z-20 flex size-7 -translate-x-1/2 items-center justify-center will-change-[left]"
            style={{
              left: `${percent}%`,
              transition: dragging ? 'none' : CARD_SIZE_SLIDER_SPRING,
            }}
            aria-hidden
          >
            <div className="size-3.5 rounded-full border-2 border-[var(--color-accent)] bg-[var(--color-surface)] shadow-sm" />
          </div>
        </div>
        <div className="mt-0.5 flex justify-between text-[10px] leading-none text-[var(--color-text-muted)]">
          <span>{t('settings.libraryCardSize.small')}</span>
          <span>{t('settings.libraryCardSize.large')}</span>
        </div>
      </div>
    </div>
  )
}

/** 540p 付近では UI が窮屈なのでコンパクトに寄せる */
function launcherWindowPatch(
  launcherWindowWidth: number,
  launcherWindowHeight: number,
): Partial<Settings> {
  const patch: Partial<Settings> = { launcherWindowWidth, launcherWindowHeight }
  if (launcherWindowHeight <= 560 || launcherWindowWidth <= 1000) {
    patch.uiScale = 'compact'
  }
  return patch
}

function matchWindowPreset(width: number, height: number, presets: readonly WindowSizePreset[]) {
  return presets.find((p) => p.width === width && p.height === height) ?? null
}

function WindowPresetPicker({
  presets,
  selectedId,
  disabled,
  onSelect,
}: {
  presets: readonly WindowSizePreset[]
  selectedId: string | null
  disabled?: boolean
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  const aspectColumns = (['16:9', '16:10'] as const)
    .map((aspect) => ({
      aspect,
      items: presets.filter((p) => 'aspect' in p && p.aspect === aspect),
    }))
    .filter((col) => col.items.length > 0)

  const showColumns = aspectColumns.length >= 2
  const columns = showColumns
    ? aspectColumns
    : [{ aspect: null as string | null, items: [...presets] }]

  const triggerLabel = selectedId ?? t('settings.windowPresetCustom')

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative flex flex-col gap-1 text-sm text-[var(--color-text)]">
      <span className="font-medium text-[var(--color-text)]">{t('settings.windowPreset')}</span>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={[
          'flex w-full items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-input)] px-3 py-1.5 text-left text-[var(--color-text)] outline-none',
          'focus:border-[var(--color-accent)] disabled:opacity-50',
        ].join(' ')}
        onClick={() => {
          if (!disabled) setOpen((v) => !v)
        }}
      >
        <span className="min-w-0 truncate">{triggerLabel}</span>
        <span className="shrink-0 text-[var(--color-text-muted)]" aria-hidden>
          ▾
        </span>
      </button>
      {open ? (
        <div
          role="listbox"
          aria-label={t('settings.windowPreset')}
          className={[
            'absolute top-[calc(100%+0.35rem)] right-0 z-50 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-sm',
            showColumns ? 'w-[min(14rem,calc(100*var(--ui-vw)_-_2rem))]' : 'min-w-full left-0',
          ].join(' ')}
        >
          <div className={showColumns ? 'grid grid-cols-2 gap-0' : 'grid grid-cols-1 gap-1'}>
            {columns.map((col, index) => (
              <div
                key={col.aspect ?? 'all'}
                className={[
                  'min-w-0',
                  showColumns && index > 0 ? 'border-l border-[var(--color-border)] pl-2' : '',
                  showColumns && index === 0 ? 'pr-2' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                role="group"
                aria-label={col.aspect ?? undefined}
              >
                {col.aspect ? (
                  <p
                    className={[
                      'mb-1.5 px-0.5 text-sm font-medium',
                      col.aspect === '16:9'
                        ? 'text-[color-mix(in_srgb,var(--color-accent)_70%,var(--color-text))]'
                        : 'text-[color-mix(in_srgb,#16a34a_55%,var(--color-text))]',
                    ].join(' ')}
                  >
                    {col.aspect}
                  </p>
                ) : null}
                <div className="flex flex-col gap-0.5">
                  {col.items.map((preset) => {
                    const selected = preset.id === selectedId
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={[
                          'flex w-full items-center rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-left text-sm transition',
                          selected
                            ? 'border-[var(--color-accent)] bg-[var(--color-selection-soft)] font-medium text-[var(--color-selection)]'
                            : 'border-transparent font-medium text-[var(--color-text)] hover:bg-[var(--color-hover)]',
                        ].join(' ')}
                        onClick={() => {
                          onSelect(preset.id)
                          setOpen(false)
                        }}
                      >
                        {preset.id}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function WindowSizeFields({
  title,
  hint,
  width,
  height,
  minWidth,
  maxWidth,
  minHeight,
  maxHeight,
  presets = GAME_WINDOW_SIZE_PRESETS,
  disabled,
  onCommitWidth,
  onCommitHeight,
  onCommitSize,
}: {
  title: string
  hint: string
  width: number
  height: number
  minWidth: number
  maxWidth: number
  minHeight: number
  maxHeight: number
  presets?: readonly WindowSizePreset[]
  disabled?: boolean
  onCommitWidth: (width: number) => void
  onCommitHeight: (height: number) => void
  onCommitSize: (width: number, height: number) => void
}) {
  const { t } = useTranslation()
  const [widthText, setWidthText] = useState(String(width))
  const [heightText, setHeightText] = useState(String(height))
  const matched = matchWindowPreset(width, height, presets)

  useEffect(() => {
    setWidthText(String(width))
  }, [width])
  useEffect(() => {
    setHeightText(String(height))
  }, [height])

  const commitWidth = () => {
    const n = Number(widthText.replace(/[^\d]/g, ''))
    if (!Number.isFinite(n) || n <= 0) {
      setWidthText(String(width))
      return
    }
    const next = Math.min(maxWidth, Math.max(minWidth, Math.trunc(n)))
    setWidthText(String(next))
    if (next !== width) onCommitWidth(next)
  }

  const commitHeight = () => {
    const n = Number(heightText.replace(/[^\d]/g, ''))
    if (!Number.isFinite(n) || n <= 0) {
      setHeightText(String(height))
      return
    }
    const next = Math.min(maxHeight, Math.max(minHeight, Math.trunc(n)))
    setHeightText(String(next))
    if (next !== height) onCommitHeight(next)
  }

  const applyPreset = (id: string) => {
    const preset = presets.find((p) => p.id === id)
    if (!preset) return
    const nextW = Math.min(maxWidth, Math.max(minWidth, preset.width))
    const nextH = Math.min(maxHeight, Math.max(minHeight, preset.height))
    setWidthText(String(nextW))
    setHeightText(String(nextH))
    if (nextW !== width || nextH !== height) onCommitSize(nextW, nextH)
  }

  return (
    <div>
      <h3 className="mb-1.5 text-sm font-medium leading-snug text-[var(--color-text)]">{title}</h3>
      <p className="mb-3.5 text-sm leading-relaxed text-[var(--color-text-muted)]">{hint}</p>
      <div className="grid gap-3.5 sm:grid-cols-[4fr_4fr_2fr]">
        <TextField
          label={t('settings.windowWidth')}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={widthText}
          disabled={disabled}
          onChange={(e) => setWidthText(e.target.value.replace(/[^\d]/g, ''))}
          onBlur={commitWidth}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        <TextField
          label={t('settings.windowHeight')}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={heightText}
          disabled={disabled}
          onChange={(e) => setHeightText(e.target.value.replace(/[^\d]/g, ''))}
          onBlur={commitHeight}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        <WindowPresetPicker
          presets={presets}
          selectedId={matched?.id ?? null}
          disabled={disabled}
          onSelect={applyPreset}
        />
      </div>
    </div>
  )
}

function Toggle({
  label,
  hint,
  warning,
  checked,
  onChange,
}: {
  label: string
  hint?: string
  warning?: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-0.5 text-sm">
      <span className="min-w-0 flex-1">
        <span className="font-medium leading-snug text-[var(--color-text)]">{label}</span>
        {hint ? (
          <span className="mt-1.5 block text-sm leading-relaxed text-[var(--color-text-muted)]">
            {hint}
          </span>
        ) : null}
        {warning ? (
          <span
            className="mt-2 inline-block rounded-[var(--radius-sm)] px-2.5 py-1 text-xs font-medium"
            style={{ backgroundColor: '#ffcece', color: '#ea553a' }}
          >
            {warning}
          </span>
        ) : null}
      </span>
      <span className="flex w-[45px] shrink-0 justify-end self-center">
        <Switch checked={checked} onChange={onChange} aria-label={label} />
      </span>
    </div>
  )
}

/** 動作設定向け: 角丸アイコン枠＋見出し＋i 説明＋トグル */
function BehaviorToggle({
  icon: Icon,
  iconClassName,
  label,
  hint,
  checked,
  onChange,
}: {
  icon: ComponentType<{ size?: number; stroke?: number; className?: string }>
  iconClassName?: string
  label: string
  hint: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className="flex items-center gap-3 rounded-[var(--radius-sm)] px-1 py-2.5">
      <span
        className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-sm)] bg-[var(--color-hover)]"
        aria-hidden
      >
        <Icon size={18} stroke={1.75} className={iconClassName} />
      </span>
      <span className="inline-flex min-w-0 flex-1 items-center gap-1.5">
        <span className="min-w-0 truncate text-sm font-medium leading-none text-[var(--color-text)]">
          {label}
        </span>
        <InfoHint label={hint} aria-label={`${label}: ${hint}`} />
      </span>
      <span className="flex w-[45px] shrink-0 justify-end">
        <Switch checked={checked} onChange={onChange} aria-label={label} />
      </span>
    </div>
  )
}
