import {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { IconX } from '@tabler/icons-react'
import {
  type ContentCatalogProviderId,
  type ContentCategory,
  type ContentEnvironmentFilter,
  type ContentLoaderFilter,
  type ContentProject,
  type ContentSearchQuery,
  type InstanceProfile,
  contentCategoriesForLoader,
  loaderToContentFilters,
} from '@fledge/shared'
import { fledgeApi } from '../../api/fledgeApi'
import { PageNav } from '../../components/ui/PageNav'
import { Select } from '../../components/ui/Select'
import { mapWithConcurrency } from '../../utils/mapWithConcurrency'
import { useLaunchStore, useTransferStore } from '../../stores/appStores'
import { contentInstallingProjectIdsKey, parseProjectIdsKey } from '../transfers/transferSelectors'
import { isInstanceContentOpsLocked } from './instanceContentLock'
import { ContentBrowseFilters } from './ContentBrowseFilters'
import { resolveBackendProvider } from './contentCatalogProviders'
import { ContentProviderSourceTabs } from './ContentProviderSourceTabs'
import { ContentSearchBar } from './ContentSearchBar'
import {
  countFavoriteCategories,
  favoriteFilterTabs,
  filterFavoriteProjects,
  formatGameVersionList,
  listFavoriteProjects,
  projectSupportsGameVersion,
  CONTENT_SEARCH_SORTS,
  FAVORITE_SORTS,
  isFavoriteNameSort,
  toContentSearchSort,
  type FavoriteCategoryFilter,
  type FavoriteSort,
} from './contentFavoritesList'
import { ContentSearchCategoryTabs } from './ContentSearchCategoryTabs'
import { ContentSearchHitList } from './ContentSearchHitList'
import { ContentSearchHitRow } from './ContentSearchHitRow'
import { FavoriteCategoryFilters } from './FavoriteCategoryFilters'
import {
  defaultBrowseTabForProvider,
  defaultInstanceBrowseTab,
  instanceBrowseSearchTabs,
  contentTabsAsCategories,
  isFavoritesTab,
  type ContentSearchTab,
} from './contentSearchTabs'
import { useContentFavorites } from './useContentFavorites'
import { useOptimisticContentInstalls } from './useOptimisticContentInstalls'
import { useModrinthTagIcons } from './useModrinthTagIcons'

const ContentProjectView = lazy(() =>
  import('./ContentProjectView').then((m) => ({ default: m.ContentProjectView })),
)

const PAGE_SIZES = [10, 20, 30, 40, 50] as const
const DEFAULT_PAGE_SIZE: (typeof PAGE_SIZES)[number] = 20
const SORTS = CONTENT_SEARCH_SORTS

function buildContentSearchInput(input: {
  category: ContentCategory
  provider: ContentCatalogProviderId
  debouncedQuery: string
  gameVersion: string
  loaders: ContentLoaderFilter[]
  tags: string[]
  environments: ContentEnvironmentFilter[]
  sort: FavoriteSort
  page: number
  pageSize: number
}): ContentSearchQuery {
  return {
    query: input.debouncedQuery,
    category: input.category,
    gameVersion: input.gameVersion.trim() || undefined,
    loaders:
      input.provider === 'all' || !(input.category === 'mod' || input.category === 'modpack')
        ? []
        : input.loaders,
    tags: input.tags,
    environments: input.environments,
    provider: input.provider,
    sort: toContentSearchSort(input.sort),
    offset: (input.page - 1) * input.pageSize,
    limit: input.pageSize,
  }
}

function keepSearchDataForSameCategory<T>(
  previousData: T | undefined,
  previousQuery: { queryKey: readonly unknown[] } | undefined,
  tab: ContentSearchTab,
): T | undefined {
  if (isFavoritesTab(tab)) return undefined
  const prev = previousQuery?.queryKey[1] as ContentSearchQuery | undefined
  return prev?.category === tab ? previousData : undefined
}

function keepInstalledDataForInstance<T>(
  previousData: T | undefined,
  previousQuery: { queryKey: readonly unknown[] } | undefined,
  instanceId: string,
): T | undefined {
  const [key, id] = previousQuery?.queryKey ?? []
  return key === 'content-installed' && id === instanceId ? previousData : undefined
}

type Props = {
  open: boolean
  /** 検索 UI を表示するモード。false のときはインストール済み詳細のみ */
  browseMode?: boolean
  onClose: () => void
  instance: InstanceProfile
  projectId: string | null
  onSelectProject: (hit: ContentProject) => void
  onBackFromProject: () => void
  onInstalled: () => void
}

export function AddContentModal({
  open,
  browseMode = true,
  onClose,
  instance,
  projectId,
  onSelectProject,
  onBackFromProject,
  onInstalled,
}: Props) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const launchState = useLaunchStore((s) => s.stateFor(instance.id))
  const contentOpsLocked = isInstanceContentOpsLocked(launchState)
  const wasBrowseOpenRef = useRef(false)
  const prevInstanceIdRef = useRef(instance.id)
  const [catalogProvider, setCatalogProvider] = useState<ContentCatalogProviderId>('all')
  const [searchTab, setSearchTab] = useState<ContentSearchTab>(() =>
    defaultInstanceBrowseTab(instance.loader),
  )
  const [favoriteCategory, setFavoriteCategory] = useState<FavoriteCategoryFilter>('all')
  const [query, setQuery] = useState('')
  const [gameVersion, setGameVersion] = useState(instance.minecraftVersion)
  const [loaders, setLoaders] = useState<ContentLoaderFilter[]>(() =>
    loaderToContentFilters(instance.loader),
  )
  const [tags, setTags] = useState<string[]>([])
  const [environments, setEnvironments] = useState<ContentEnvironmentFilter[]>([])
  const [sort, setSort] = useState<FavoriteSort>('relevance')
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(DEFAULT_PAGE_SIZE)
  const [page, setPage] = useState(1)
  const listScrollRef = useRef<HTMLDivElement>(null)
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [bulkInstalling, setBulkInstalling] = useState(false)
  const installingIdsKey = useTransferStore((s) =>
    contentInstallingProjectIdsKey(s.jobs, instance.id, true),
  )
  const { mark, unmark, reset, showsInstalled, pendingVersionId, pendingProjectIds } =
    useOptimisticContentInstalls()
  const installingIds = useMemo(() => parseProjectIdsKey(installingIdsKey), [installingIdsKey])
  const { favorites, isFavorite, toggleFavorite } = useContentFavorites()
  const allowedCategories = useMemo(
    () => new Set(contentCategoriesForLoader(instance.loader)),
    [instance.loader],
  )
  const instanceFavorites = useMemo(
    () =>
      favorites.filter(
        (entry) =>
          entry.project.projectType === 'modpack' ||
          allowedCategories.has(entry.project.projectType),
      ),
    [favorites, allowedCategories],
  )
  const favoriteScope: FavoriteCategoryFilter = isFavoritesTab(searchTab)
    ? favoriteCategory
    : searchTab
  const tagCategory = favoriteScope === 'all' ? 'all' : favoriteScope
  const tagIcons = useModrinthTagIcons(tagCategory)
  const filterCategory = tagCategory === 'all' ? 'mod' : tagCategory

  const versionsQuery = useQuery({
    queryKey: ['versions-minecraft', false],
    queryFn: () => fledgeApi.versions.listMinecraft({ includeSnapshots: false }),
    enabled: open && browseMode,
    staleTime: 10 * 60_000,
  })

  useEffect(() => {
    if (prevInstanceIdRef.current !== instance.id) {
      reset()
      prevInstanceIdRef.current = instance.id
    }
    if (open && browseMode && !wasBrowseOpenRef.current) {
      setCatalogProvider('modrinth')
      setSearchTab(defaultInstanceBrowseTab(instance.loader))
      setFavoriteCategory('all')
      setBulkInstalling(false)
      setGameVersion(instance.minecraftVersion)
      setLoaders(loaderToContentFilters(instance.loader))
      setTags([])
      setSort('relevance')
      setPageSize(DEFAULT_PAGE_SIZE)
      setPage(1)
      setQuery('')
      setDebouncedQuery('')
      setError(null)
    }
    wasBrowseOpenRef.current = open && browseMode
  }, [open, browseMode, instance.id, instance.minecraftVersion, instance.loader, reset])

  useEffect(() => {
    const tabs = instanceBrowseSearchTabs(instance.loader, catalogProvider)
    if (tabs.includes(searchTab)) return
    setSearchTab(defaultBrowseTabForProvider(catalogProvider, tabs))
  }, [instance.loader, catalogProvider, searchTab])

  useEffect(() => {
    if (!open) return
    void queryClient.refetchQueries({ queryKey: ['content-installed', instance.id] })
  }, [open, instance.id, queryClient])

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(query.trim()), 400)
    return () => window.clearTimeout(id)
  }, [query])

  useEffect(() => {
    setPage(1)
  }, [
    debouncedQuery,
    searchTab,
    favoriteCategory,
    gameVersion,
    loaders,
    tags,
    environments,
    sort,
    pageSize,
  ])

  useEffect(() => {
    listScrollRef.current?.scrollTo({ top: 0 })
  }, [page])

  useEffect(() => {
    setTags([])
    setEnvironments([])
    setQuery('')
    setDebouncedQuery('')
  }, [searchTab, favoriteCategory])

  useEffect(() => {
    if (!isFavoritesTab(searchTab) && isFavoriteNameSort(sort)) {
      setSort('relevance')
    }
  }, [searchTab, sort])

  const searchTabs = useMemo(
    () => instanceBrowseSearchTabs(instance.loader, catalogProvider),
    [instance.loader, catalogProvider],
  )

  const prefetchCategorySearch = useCallback(
    (cat: ContentCategory, searchTags: string[] = []) => {
      const input = buildContentSearchInput({
        category: cat,
        provider: catalogProvider,
        debouncedQuery,
        gameVersion,
        loaders,
        tags: searchTags,
        environments,
        sort,
        page: 1,
        pageSize,
      })
      return queryClient.prefetchQuery({
        queryKey: ['content-search', input],
        queryFn: () => fledgeApi.content.search(input),
        staleTime: 90_000,
        gcTime: 90_000,
      })
    },
    [
      catalogProvider,
      debouncedQuery,
      gameVersion,
      loaders,
      environments,
      sort,
      pageSize,
      queryClient,
    ],
  )

  useEffect(() => {
    if (!open) return
    void queryClient.prefetchQuery({
      queryKey: ['content-installed', instance.id, 'all'],
      queryFn: () => fledgeApi.content.listInstalled(instance.id),
      staleTime: 0,
    })
  }, [open, instance.id, queryClient])

  // 全カテゴリ一括 prefetch はメモリを食いやすいので、ホバー／フォーカス時のみにする

  const versionOptions = useMemo(() => {
    const ids = (versionsQuery.data?.versions ?? []).map((v) => v.id)
    return [instance.minecraftVersion, ...ids.filter((id) => id !== instance.minecraftVersion)]
  }, [versionsQuery.data?.versions, instance.minecraftVersion])

  const searchInput: ContentSearchQuery = useMemo(
    () =>
      buildContentSearchInput({
        category: filterCategory,
        provider: catalogProvider,
        debouncedQuery,
        gameVersion,
        loaders,
        tags,
        environments,
        sort,
        page,
        pageSize,
      }),
    [
      catalogProvider,
      debouncedQuery,
      filterCategory,
      environments,
      gameVersion,
      loaders,
      tags,
      sort,
      page,
      pageSize,
    ],
  )

  const searchQuery = useQuery({
    queryKey: ['content-search', searchInput],
    queryFn: () => fledgeApi.content.search(searchInput),
    enabled: open && browseMode && !projectId && !isFavoritesTab(searchTab),
    placeholderData: (previousData, previousQuery) =>
      keepSearchDataForSameCategory(previousData, previousQuery, searchTab),
    staleTime: 90_000,
    gcTime: 5 * 60_000,
    retry: 2,
    retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 5_000),
  })

  const installedQuery = useQuery({
    queryKey: ['content-installed', instance.id, 'all'],
    queryFn: () => fledgeApi.content.listInstalled(instance.id),
    enabled: open,
    refetchOnMount: 'always',
    placeholderData: browseMode
      ? undefined
      : (previousData, previousQuery) =>
          keepInstalledDataForInstance(previousData, previousQuery, instance.id),
  })

  const installedProjectIds = useMemo(
    () => new Set((installedQuery.data ?? []).map((item) => item.projectId)),
    [installedQuery.data],
  )

  const refreshInstalled = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: ['content-installed', instance.id] })
  }, [instance.id, queryClient])

  const failedInstallIdsKey = useTransferStore((s) => {
    const ids: string[] = []
    for (const entry of s.history) {
      if (
        entry.kind === 'content' &&
        entry.status === 'failed' &&
        entry.meta.instanceId === instance.id &&
        typeof entry.meta.projectId === 'string'
      ) {
        ids.push(entry.meta.projectId)
      }
    }
    ids.sort()
    return ids.join('\0')
  })

  useEffect(() => {
    for (const projectId of parseProjectIdsKey(failedInstallIdsKey)) {
      unmark(projectId)
    }
  }, [failedInstallIdsKey, unmark])

  useEffect(() => {
    for (const item of installedQuery.data ?? []) {
      if (pendingProjectIds.has(item.projectId)) {
        unmark(item.projectId)
      }
    }
  }, [installedQuery.data, pendingProjectIds, unmark])

  const searchErrorMessage = (() => {
    if (!searchQuery.isError) return null
    const err = searchQuery.error
    const key =
      err && typeof err === 'object' && 'messageKey' in err && typeof err.messageKey === 'string'
        ? err.messageKey
        : null
    if (key === 'content.searchTimeout') return t('content.searchTimeout')
    if (key === 'content.searchRateLimited') return t('content.searchRateLimited')
    if (key === 'content.searchFailed') return t('content.searchFailed')
    if (err instanceof Error && /timed?\s*out/i.test(err.message)) return t('content.searchTimeout')
    if (err instanceof Error && /429|rate.?limit/i.test(err.message))
      return t('content.searchRateLimited')
    return err instanceof Error && err.message ? err.message : t('content.searchFailed')
  })()

  const installMutation = useMutation({
    mutationFn: (input: {
      id: string
      provider: ContentProject['provider']
      versionId?: string
      category: ContentCategory
    }) =>
      fledgeApi.content.install({
        instanceId: instance.id,
        provider: input.provider,
        projectId: input.id,
        category: input.category,
        versionId: input.versionId,
        gameVersion: gameVersion.trim() || undefined,
        loaders: input.category === 'mod' || input.category === 'modpack' ? loaders : [],
      }),
    onError: (err, input) => {
      unmark(input.id)
      const key =
        err && typeof err === 'object' && 'messageKey' in err && typeof err.messageKey === 'string'
          ? err.messageKey
          : null
      const detail =
        err &&
        typeof err === 'object' &&
        'detail' in err &&
        err.detail &&
        typeof err.detail === 'object'
          ? (err.detail as Record<string, string>)
          : undefined
      if (key && key.startsWith('content.error.')) {
        setError(t(key, detail))
        return
      }
      setError(err instanceof Error ? err.message : String(err))
    },
    onSuccess: async () => {
      await refreshInstalled()
      onInstalled()
    },
  })

  const requestInstall = useCallback(
    (input: {
      id: string
      provider: ContentProject['provider']
      versionId?: string
      category: ContentCategory
    }) => {
      if (contentOpsLocked) {
        setError(t('content.opsLockedPreparing'))
        return
      }
      setError(null)
      mark(input.id, input.versionId)
      installMutation.mutate(input)
    },
    [contentOpsLocked, mark, installMutation, t],
  )

  const resolveInstalled = useCallback(
    (projectId: string) => showsInstalled(projectId, installedProjectIds, installingIds),
    [showsInstalled, installedProjectIds, installingIds],
  )

  const resolveInstalledVersionId = useCallback(
    (projectId: string) =>
      installedQuery.data?.find((item) => item.projectId === projectId)?.versionId ??
      pendingVersionId(projectId),
    [installedQuery.data, pendingVersionId],
  )

  const favoriteResults = useMemo(
    () =>
      listFavoriteProjects(instanceFavorites, {
        query: debouncedQuery,
        sort,
        page,
        pageSize,
        category: favoriteCategory,
        loaders,
        tags,
      }),
    [instanceFavorites, debouncedQuery, sort, page, pageSize, favoriteCategory, loaders, tags],
  )
  const favoritePool = useMemo(
    () =>
      filterFavoriteProjects(instanceFavorites, {
        query: debouncedQuery,
        sort,
        category: 'all',
      }),
    [instanceFavorites, debouncedQuery, sort],
  )
  const favoriteCategoryCounts = useMemo(
    () => countFavoriteCategories(favoritePool),
    [favoritePool],
  )
  const favoriteCategoryTabs = useMemo(
    () =>
      favoriteFilterTabs(
        contentTabsAsCategories(instanceBrowseSearchTabs(instance.loader)),
        favoritePool.map((p) => p.projectType),
      ),
    [favoritePool],
  )

  useEffect(() => {
    if (!isFavoritesTab(searchTab)) return
    if (favoriteCategory !== 'all' && !favoriteCategoryTabs.includes(favoriteCategory)) {
      setFavoriteCategory('all')
    }
  }, [searchTab, favoriteCategory, favoriteCategoryTabs])

  const instanceGameVersion = instance.minecraftVersion
  const pendingFavoriteInstalls = useMemo(() => {
    if (!isFavoritesTab(searchTab)) return []
    return favoriteResults.hits.filter(
      (project) =>
        project.projectType !== 'modpack' &&
        allowedCategories.has(project.projectType) &&
        !resolveInstalled(project.id) &&
        projectSupportsGameVersion(project, instanceGameVersion),
    )
  }, [searchTab, favoriteResults.hits, resolveInstalled, instanceGameVersion, allowedCategories])

  const favoriteCompatSummary = useMemo(() => {
    let ok = 0
    let ng = 0
    for (const project of favoriteResults.all) {
      if (projectSupportsGameVersion(project, instanceGameVersion)) ok += 1
      else ng += 1
    }
    return { ok, ng }
  }, [favoriteResults.all, instanceGameVersion])

  const requestInstallFavorites = useCallback(async () => {
    if (contentOpsLocked) {
      setError(t('content.opsLockedPreparing'))
      return
    }
    if (pendingFavoriteInstalls.length === 0 || bulkInstalling) return
    setError(null)
    setBulkInstalling(true)
    const targets = [...pendingFavoriteInstalls]
    for (const project of targets) {
      mark(project.id)
    }
    // enqueue も制限し、検索 UI と IPC を塞がない（本体の DL/配置はバックエンド枠）
    const results = await mapWithConcurrency(targets, 2, (project) =>
      fledgeApi.content.install({
        instanceId: instance.id,
        provider: project.provider,
        projectId: project.id,
        category: project.projectType,
        gameVersion: gameVersion.trim() || undefined,
        loaders: project.projectType === 'mod' ? loaders : [],
      }),
    )
    let failed = 0
    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        const target = targets[i]
        if (target) unmark(target.id)
        failed += 1
      }
    })
    await refreshInstalled()
    onInstalled()
    setBulkInstalling(false)
    if (failed > 0) {
      setError(t('content.favoritesInstallAllError', { n: failed }))
    }
  }, [
    contentOpsLocked,
    pendingFavoriteInstalls,
    bulkInstalling,
    mark,
    unmark,
    instance.id,
    gameVersion,
    loaders,
    refreshInstalled,
    onInstalled,
    t,
  ])

  const hits = isFavoritesTab(searchTab) ? favoriteResults.hits : (searchQuery.data?.hits ?? [])
  const selectedFromHits = useMemo(() => {
    if (!projectId) return null
    return hits.find((hit) => hit.id === projectId || hit.slug === projectId) ?? null
  }, [projectId, hits])

  const projectQuery = useQuery({
    queryKey: ['content-project-browse', catalogProvider, projectId],
    queryFn: () =>
      fledgeApi.content.getProject(
        projectId!,
        resolveBackendProvider(catalogProvider, selectedFromHits?.provider),
      ),
    enabled: open && Boolean(projectId) && !selectedFromHits,
    staleTime: 60_000,
  })

  const selected = selectedFromHits ?? projectQuery.data?.project ?? null
  const total = isFavoritesTab(searchTab) ? favoriteResults.total : (searchQuery.data?.total ?? 0)
  const pageCount = isFavoritesTab(searchTab)
    ? favoriteResults.pageCount
    : Math.max(1, Math.ceil(total / pageSize))
  const typeLabel = isFavoritesTab(searchTab)
    ? t('content.category.favorites')
    : t(`content.category.${searchTab}`)
  const dialogTitle =
    selected?.name ??
    (browseMode
      ? t('content.browseTitle')
      : projectId
        ? t('content.detailTitle')
        : t('content.browseTitle'))
  const subtitle = `${instance.name} · ${instance.minecraftVersion} · ${instance.loader}`

  if (!open) return null

  const closeButton = (
    <button
      type="button"
      aria-label={t('common.close')}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] transition hover:bg-[var(--color-hover)]"
      onClick={onClose}
    >
      <IconX size={18} stroke={1.75} />
    </button>
  )

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-2 overflow-hidden">
      {projectId ? (
        <>
          <header className="flex shrink-0 items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-medium text-[var(--color-text)]">
                {dialogTitle}
              </h1>
              <p className="mt-0.5 truncate text-sm text-[var(--color-text-muted)]">{subtitle}</p>
            </div>
            {closeButton}
          </header>
          {selected ? (
            <Suspense
              fallback={
                <p className="text-sm text-[var(--color-text-muted)]">{t('common.loading')}</p>
              }
            >
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <ContentProjectView
                  hit={selected}
                  instance={instance}
                  gameVersion={gameVersion}
                  loaders={loaders}
                  installed={resolveInstalled(selected.id)}
                  installedVersionId={resolveInstalledVersionId(selected.id)}
                  installDisabled={contentOpsLocked}
                  onBack={onBackFromProject}
                  onInstall={(versionId) =>
                    requestInstall({
                      id: selected.id,
                      provider: selected.provider,
                      versionId,
                      category: selected.projectType,
                    })
                  }
                />
              </div>
            </Suspense>
          ) : projectQuery.isError ? (
            <p className="text-sm text-[var(--color-danger)]">
              {projectQuery.error instanceof Error
                ? projectQuery.error.message
                : String(projectQuery.error)}
            </p>
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">{t('common.loading')}</p>
          )}
        </>
      ) : (
        <div className="flex min-h-0 flex-1 items-stretch gap-2 overflow-hidden">
          <div className="flex min-h-0 w-[21%] min-w-40 max-w-64 shrink-0 flex-col gap-1.5">
            <header className="shrink-0">
              <h1 className="truncate text-lg font-medium text-[var(--color-text)]">
                {dialogTitle}
              </h1>
              <p className="mt-0.5 truncate text-sm text-[var(--color-text-muted)]">{subtitle}</p>
            </header>
            <ContentBrowseFilters
              instance={instance}
              category={filterCategory}
              gameVersion={gameVersion}
              loaders={loaders}
              tags={tags}
              environments={environments}
              versionOptions={versionOptions}
              hideLoaders={catalogProvider === 'all'}
              onGameVersion={setGameVersion}
              onLoaders={setLoaders}
              onTags={setTags}
              onEnvironments={setEnvironments}
              onReset={() => {
                setGameVersion(instance.minecraftVersion)
                setLoaders(loaderToContentFilters(instance.loader))
                setTags([])
                setEnvironments([])
              }}
            />
          </div>
          <div
            ref={listScrollRef}
            className={[
              'flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden transition-opacity',
              searchQuery.isFetching && !searchQuery.isPending ? 'opacity-80' : '',
            ].join(' ')}
          >
            <div className="flex flex-col gap-1.5 pb-2 pt-0">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col items-start gap-1.5">
                  <ContentProviderSourceTabs
                    active={catalogProvider}
                    onChange={(next) => {
                      startTransition(() => {
                        setCatalogProvider(next)
                        const tabs = instanceBrowseSearchTabs(instance.loader, next)
                        setSearchTab((prev) =>
                          isFavoritesTab(prev) ? prev : defaultBrowseTabForProvider(next, tabs),
                        )
                      })
                    }}
                    size="md"
                  />
                  <ContentSearchCategoryTabs
                    tabs={searchTabs}
                    active={searchTab}
                    onChange={(next) => {
                      startTransition(() => {
                        setTags([])
                        setSearchTab(next)
                      })
                    }}
                    onPrefetch={(tab) => {
                      if (isFavoritesTab(tab)) return
                      void prefetchCategorySearch(tab, tab === searchTab ? tags : [])
                    }}
                  />
                </div>
                {closeButton}
              </div>
              {isFavoritesTab(searchTab) ? (
                <FavoriteCategoryFilters
                  categories={favoriteCategoryTabs}
                  counts={favoriteCategoryCounts}
                  active={favoriteCategory}
                  onChange={setFavoriteCategory}
                  bulkInstall={{
                    pendingCount: pendingFavoriteInstalls.length,
                    installing: bulkInstalling,
                    disabled: contentOpsLocked || installMutation.isPending,
                    onInstall: () => void requestInstallFavorites(),
                  }}
                />
              ) : null}

              <div className="flex flex-col gap-2">
                <ContentSearchBar
                  query={query}
                  onQueryChange={setQuery}
                  placeholder={
                    total > 0
                      ? t('content.searchPlaceholderCount', {
                          total: total.toLocaleString('ja-JP'),
                          type: typeLabel,
                        })
                      : t('content.searchPlaceholder', { type: typeLabel })
                  }
                />
                <div className="flex flex-nowrap items-center gap-2">
                  <label className="flex shrink-0 items-center gap-1.5 text-sm text-[var(--color-text-muted)]">
                    {t('content.sort.label')}
                    <Select
                      value={sort}
                      onChange={(e) => setSort(e.currentTarget.value as FavoriteSort)}
                      className="w-[9rem]"
                      options={(isFavoritesTab(searchTab) ? FAVORITE_SORTS : SORTS).map((s) => ({
                        value: s,
                        label: t(`content.sort.${s}`),
                      }))}
                    />
                  </label>
                  <label className="flex shrink-0 items-center gap-1.5 text-sm text-[var(--color-text-muted)]">
                    {t('content.showCount')}
                    <Select
                      value={String(pageSize)}
                      onChange={(e) =>
                        setPageSize(Number(e.currentTarget.value) as (typeof PAGE_SIZES)[number])
                      }
                      className="w-[4.5rem]"
                      options={PAGE_SIZES.map((n) => ({
                        value: String(n),
                        label: String(n),
                      }))}
                    />
                  </label>
                  <div className="ml-auto mr-6 shrink-0 pl-3">
                    <PageNav page={page} pageCount={pageCount} onChange={setPage} />
                  </div>
                </div>
              </div>

              <>
                {contentOpsLocked ? (
                  <p className="rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-accent-soft)] px-2.5 py-1.5 text-sm text-[var(--color-text)]">
                    {t('content.opsLockedPreparing')}
                  </p>
                ) : null}
                {error ? (
                  <p className="rounded-[var(--radius-sm)] bg-[var(--color-danger)]/15 px-2.5 py-1.5 text-sm text-[var(--color-danger)]">
                    {error}
                  </p>
                ) : null}
                {searchErrorMessage ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-danger)]/15 px-2.5 py-1.5 text-sm text-[var(--color-danger)]">
                    <p className="min-w-0 flex-1">{searchErrorMessage}</p>
                    <button
                      type="button"
                      className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--color-accent)] px-2.5 py-1 text-sm font-medium text-[var(--color-on-accent)]"
                      onClick={() => void searchQuery.refetch()}
                    >
                      {t('common.retry')}
                    </button>
                  </div>
                ) : null}

                {isFavoritesTab(searchTab) ? (
                  <p className="rounded-[var(--radius-sm)] border border-dashed border-[var(--color-border)] bg-[var(--color-bg)]/60 px-2.5 py-1.5 font-mono text-[11px] leading-snug text-[var(--color-text-muted)]">
                    {t('content.favorite.compatDebugBanner', {
                      version: instanceGameVersion,
                      ok: favoriteCompatSummary.ok,
                      ng: favoriteCompatSummary.ng,
                    })}
                  </p>
                ) : null}

                {searchQuery.isPending && !searchQuery.data && !isFavoritesTab(searchTab) ? (
                  <p className="text-sm text-[var(--color-text-muted)]">{t('common.loading')}</p>
                ) : searchQuery.isError && hits.length === 0 ? null : hits.length === 0 ? (
                  <p className="text-sm text-[var(--color-text-muted)]">
                    {isFavoritesTab(searchTab)
                      ? favoritePool.length === 0
                        ? t('content.favoritesEmpty')
                        : t('content.favoritesEmptyCategory')
                      : t('content.noResults')}
                  </p>
                ) : (
                  <ContentSearchHitList
                    hits={hits}
                    groupByCategory={isFavoritesTab(searchTab) && favoriteCategory === 'all'}
                    renderRow={(hit, index) => {
                      const compatible = projectSupportsGameVersion(hit, instanceGameVersion)
                      return (
                        <ContentSearchHitRow
                          key={`${hit.provider}:${hit.id}`}
                          hit={hit}
                          index={index}
                          tagIcons={tagIcons}
                          showProvider={catalogProvider === 'all'}
                          installed={resolveInstalled(hit.id)}
                          favorited={isFavorite(hit.id)}
                          incompatible={!compatible}
                          installDisabled={contentOpsLocked}
                          compatDebug={t('content.favorite.compatDebug', {
                            status: compatible
                              ? hit.gameVersions.length === 0
                                ? t('content.favorite.compatUnknown')
                                : t('content.favorite.compatOk')
                              : t('content.favorite.compatNg'),
                            version: instanceGameVersion,
                            versions: formatGameVersionList(hit.gameVersions),
                          })}
                          onToggleFavorite={() => toggleFavorite(hit)}
                          onOpen={() => onSelectProject(hit)}
                          onInstall={() =>
                            requestInstall({
                              id: hit.id,
                              provider: hit.provider,
                              category: hit.projectType,
                            })
                          }
                        />
                      )
                    }}
                  />
                )}

                <div className="flex min-h-12 items-center justify-end border-t border-[var(--color-border)] py-3 pr-6">
                  <PageNav page={page} pageCount={pageCount} onChange={setPage} />
                </div>
              </>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
