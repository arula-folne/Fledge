/**
 * ブラウザ専用プレビュー API（`import.meta.env.DEV` のみから dynamic import される）。
 * 製品ビルド（`vite build` / Tauri NSIS）には含めないこと。
 */
import {
  SettingsSchema,
  type CreateInstanceInput,
  type InstanceProfile,
  type Settings,
  type SkinEntry,
  type UpdateInstanceInput,
} from '@fledge/shared'
import type { FledgeApi } from '../api/fledgeApi'

const STORAGE_SETTINGS = 'fledge-browser-preview:settings'
const STORAGE_INSTANCES = 'fledge-browser-preview:instances'

const PREVIEW_UNSUPPORTED = 'browser.preview.unsupported'

function nowIso(): string {
  return new Date().toISOString()
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* ignore quota */
  }
}

function defaultSettings(): Settings {
  return SettingsSchema.parse({
    selectedInstanceId: 'preview-vanilla',
    lastPlayedInstanceId: 'preview-vanilla',
    locale: 'ja',
    privacyNoticeAcknowledged: true,
    installOnboardingCompleted: true,
    termsAcceptedInApp: true,
    libraryInstanceOrder: ['preview-vanilla', 'preview-fabric'],
  })
}

function sampleInstances(): InstanceProfile[] {
  const t = nowIso()
  return [
    {
      id: 'preview-vanilla',
      name: 'プレビュー（Vanilla）',
      createdAt: t,
      updatedAt: t,
      lastPlayedAt: t,
      minecraftVersion: '1.21.4',
      loader: 'vanilla',
      java: { strategy: 'auto' },
      memory: { maxMb: 4096 },
      jvmArgs: [],
      iconPreset: { variant: 'cube', color: '#f4f7fa', backdrop: 'space' },
    },
    {
      id: 'preview-fabric',
      name: 'プレビュー（Fabric）',
      createdAt: t,
      updatedAt: t,
      minecraftVersion: '1.21.4',
      loader: 'fabric',
      loaderVersion: '0.16.10',
      java: { strategy: 'auto' },
      memory: { maxMb: 4096 },
      jvmArgs: [],
      iconPreset: { variant: 'cubeSpark', color: '#ffffff', backdrop: 'crystal' },
    },
  ]
}

function defaultSkins(): SkinEntry[] {
  return [
    { id: 'steve', name: 'Steve', source: 'default', model: 'wide' },
    { id: 'alex', name: 'Alex', source: 'default', model: 'slim' },
  ]
}

function noopUnsub(): () => void {
  return () => undefined
}

function unsupported(): never {
  throw new Error(PREVIEW_UNSUPPORTED)
}

export function createBrowserPreviewFledgeApi(): FledgeApi {
  let settings = SettingsSchema.parse({
    ...defaultSettings(),
    ...loadJson<Partial<Settings>>(STORAGE_SETTINGS, {}),
    privacyNoticeAcknowledged: true,
    installOnboardingCompleted: true,
    termsAcceptedInApp: true,
  })
  let instances = loadJson<InstanceProfile[]>(STORAGE_INSTANCES, sampleInstances())
  const skins = defaultSkins()

  const persistSettings = () => saveJson(STORAGE_SETTINGS, settings)
  const persistInstances = () => saveJson(STORAGE_INSTANCES, instances)

  const pathRoot = 'browser-preview:/fledge'
  const paths = {
    root: pathRoot,
    data: `${pathRoot}/data`,
    settings: `${pathRoot}/Settings`,
    accounts: `${pathRoot}/Accounts`,
    cache: `${pathRoot}/caches`,
    minecraft: `${pathRoot}/meta`,
    java: `${pathRoot}/meta/java`,
    logs: `${pathRoot}/logs`,
    news: `${pathRoot}/news`,
    temp: `${pathRoot}/temp`,
    instances: `${pathRoot}/instances`,
    skins: `${pathRoot}/skins`,
  }

  const api: FledgeApi = {
    settings: {
      get: async () => settings,
      set: async (partial) => {
        settings = SettingsSchema.parse({ ...settings, ...partial })
        persistSettings()
        return settings
      },
      reset: async () => {
        settings = defaultSettings()
        persistSettings()
        return settings
      },
      exportOptions: async () => null,
      importOptions: async () => null,
    },
    paths: {
      get: async () => paths,
      open: async () => undefined,
      selectFolder: async () => null,
      getAppDirectory: async () => ({
        configured: paths.data,
        active: paths.data,
        defaultPath: paths.data,
        isCustom: false,
        restartRequired: false,
      }),
      setAppDirectory: async () => ({
        configured: paths.data,
        active: paths.data,
        defaultPath: paths.data,
        isCustom: false,
        restartRequired: false,
      }),
    },
    instances: {
      list: async () => [...instances],
      get: async (id) => instances.find((i) => i.id === id) ?? null,
      create: async (input: CreateInstanceInput) => {
        const id = `preview-${crypto.randomUUID().slice(0, 8)}`
        const profile: InstanceProfile = {
          id,
          name: input.name,
          createdAt: nowIso(),
          updatedAt: nowIso(),
          minecraftVersion: input.minecraftVersion,
          loader: input.loader,
          loaderVersion: input.loaderVersion,
          java: { strategy: 'auto' },
          memory: { maxMb: input.memoryMaxMb ?? 4096 },
          jvmArgs: input.jvmArgs ?? [],
          iconPreset: input.iconPreset,
        }
        instances = [...instances, profile]
        settings = SettingsSchema.parse({
          ...settings,
          libraryInstanceOrder: [...settings.libraryInstanceOrder, id],
          selectedInstanceId: id,
        })
        persistInstances()
        persistSettings()
        return profile
      },
      update: async (id, partial: UpdateInstanceInput) => {
        const idx = instances.findIndex((i) => i.id === id)
        if (idx < 0) throw new Error(`Instance not found: ${id}`)
        const current = instances[idx]!
        const rest: UpdateInstanceInput = { ...partial }
        delete rest.icon
        const next: InstanceProfile = {
          ...current,
          ...rest,
          id: current.id,
          createdAt: current.createdAt,
          updatedAt: nowIso(),
        }
        instances = instances.map((i, iIdx) => (iIdx === idx ? next : i))
        persistInstances()
        return next
      },
      duplicate: async (id) => {
        const src = instances.find((i) => i.id === id)
        if (!src) throw new Error(`Instance not found: ${id}`)
        const copy: InstanceProfile = {
          ...src,
          id: `preview-${crypto.randomUUID().slice(0, 8)}`,
          name: `${src.name} のコピー`,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        }
        instances = [...instances, copy]
        persistInstances()
        return copy
      },
      remove: async (id) => {
        instances = instances.filter((i) => i.id !== id)
        settings = SettingsSchema.parse({
          ...settings,
          libraryInstanceOrder: settings.libraryInstanceOrder.filter((x) => x !== id),
          selectedInstanceId:
            settings.selectedInstanceId === id
              ? (instances[0]?.id ?? null)
              : settings.selectedInstanceId,
          lastPlayedInstanceId:
            settings.lastPlayedInstanceId === id ? null : settings.lastPlayedInstanceId,
        })
        persistInstances()
        persistSettings()
      },
      openFolder: async () => undefined,
      openSubfolder: async () => undefined,
      getIcon: async () => null,
    },
    content: {
      providers: async () => [
        { id: 'modrinth', name: 'Modrinth', available: false, unavailableReasonKey: PREVIEW_UNSUPPORTED },
        {
          id: 'curseforge',
          name: 'CurseForge',
          available: false,
          unavailableReasonKey: PREVIEW_UNSUPPORTED,
        },
        { id: 'folne', name: 'folne', available: false, unavailableReasonKey: PREVIEW_UNSUPPORTED },
        { id: 'local', name: 'Local', available: true },
      ],
      search: async () => ({ hits: [], total: 0, offset: 0, limit: 20 }),
      getProject: async () => unsupported(),
      listVersions: async () => [],
      install: async () => unsupported(),
      installLocal: async () => ({ installed: [], errors: [PREVIEW_UNSUPPORTED] }),
      listInstalled: async () => [],
      setEnabled: async () => unsupported(),
      remove: async () => undefined,
      checkUpdates: async () => [],
      listMedia: async () => [],
      deleteMedia: async () => undefined,
      copyScreenshot: async () => undefined,
      readScreenshot: async () => null,
      readLog: async (_id, fileName) => ({
        name: fileName,
        text: '(browser preview — log unavailable)\n',
        truncated: false,
      }),
      listCategoryTags: async () => [],
      listLoaderTags: async () => [],
      createInstance: async () => unsupported(),
      pickMrpack: async () => null,
      importMrpack: async () => null,
      importMrpackFromPath: async () => unsupported(),
      listMrpackExportCandidates: async () => ({
        name: 'preview',
        summary: '',
        contents: [],
        overrides: [],
      }),
      listMrpackExportDir: async () => ({ path: '', entries: [] }),
      exportMrpack: async () => null,
    },
    theme: {
      importCustomImage: async () => null,
      removeCustomImage: async () => settings,
      resolveCustomImage: async () => unsupported(),
    },
    skins: {
      list: async () => [...skins],
      upload: async () => unsupported(),
      update: async () => unsupported(),
      remove: async () => undefined,
      select: async (input) => {
        settings = SettingsSchema.parse({
          ...settings,
          selectedSkinId: input.skinId,
          skinModel: input.model ?? settings.skinModel,
        })
        persistSettings()
        return settings
      },
      getDataUrl: async () => null,
      getThumb: async () => null,
      saveThumb: async () => undefined,
      resolvePath: async () => null,
      resolveThumbPath: async () => null,
      toggleFavorite: async () => [...skins],
      // name はプレビューでは未反映
    },
    capes: {
      list: async () => [],
      select: async () => [],
      fetchTexture: async () => unsupported(),
    },
    auth: {
      login: async () => unsupported(),
      logout: async () => undefined,
      session: async () => ({ account: null, status: 'logged_out' }),
      list: async () => [],
      switch: async () => unsupported(),
      remove: async () => undefined,
    },
    versions: {
      listMinecraft: async () => ({
        versions: [
          { id: '1.21.4', type: 'release', releaseTime: '2024-12-03T10:00:00+00:00' },
          { id: '1.21.3', type: 'release', releaseTime: '2024-10-23T10:00:00+00:00' },
          { id: '1.20.1', type: 'release', releaseTime: '2023-06-12T10:00:00+00:00' },
        ],
        fromCache: true,
        stale: false,
        offline: true,
        fetchedAt: nowIso(),
      }),
      listLoaders: async (opts) => ({
        loader: opts.loader,
        minecraftVersion: opts.minecraftVersion,
        versions:
          opts.loader === 'vanilla'
            ? []
            : [
                {
                  id: `${opts.loader}-preview`,
                  version: '0.16.10',
                  stable: true,
                },
              ],
        fromCache: true,
        stale: false,
        offline: true,
        fetchedAt: nowIso(),
      }),
      listLoaderGames: async (opts) => ({
        loader: opts.loader,
        versions: ['1.21.4', '1.21.3', '1.20.1'],
        fromCache: true,
        stale: false,
        offline: true,
        fetchedAt: nowIso(),
      }),
      refresh: async () => undefined,
    },
    news: {
      list: async () => [
        {
          id: 'browser-preview',
          title: 'ブラウザプレビュー',
          body: '開発用の UI プレビューです。起動・認証・更新などは動きません。製品版には含まれません。',
          publishedAt: nowIso(),
        },
      ],
    },
    launch: {
      start: async () => unsupported(),
      prepare: async () => unsupported(),
      cancel: async () => undefined,
      kill: async () => undefined,
      sessions: async () => [],
    },
    updater: {
      check: async () => ({
        status: 'up-to-date',
        messageKey: PREVIEW_UNSUPPORTED,
        currentVersion: 'preview',
      }),
      apply: async () => unsupported(),
    },
    cache: {
      clear: async () => undefined,
    },
    app: {
      factoryReset: async () => {
        settings = defaultSettings()
        instances = sampleInstances()
        persistSettings()
        persistInstances()
      },
      uninstall: async () => unsupported(),
      relaunch: async () => window.location.reload(),
      getStartupInfo: async () => ({
        isUpdatedStart: false,
        isPostInstallStart: false,
        updateNotice: null,
        updateFailed: null,
      }),
    },
    window: {
      minimize: async () => undefined,
      maximizeToggle: async () => undefined,
      close: async () => undefined,
      isMaximized: async () => false,
    },
    java: {
      list: async () =>
        ([25, 21, 17, 8] as const).map((major) => ({
          major,
          installed: major === 21,
          javaPath: major === 21 ? `${pathRoot}/meta/java/21/bin/java.exe` : null,
          displayPath: major === 21 ? 'preview java 21' : '(not installed)',
          installDir: `${pathRoot}/meta/java/${major}`,
          removable: major === 21,
        })),
      install: async () => unsupported(),
      reinstall: async () => unsupported(),
      uninstall: async () => unsupported(),
      verify: async (major) => ({
        ok: major === 21,
        major,
        detail: major === 21 ? 'ok (preview)' : 'not installed',
        detectedMajor: major === 21 ? 21 : null,
      }),
      openFolder: async () => undefined,
    },
    on: {
      progress: () => noopUnsub(),
      launchPhase: () => noopUnsub(),
      launchState: () => noopUnsub(),
      authStatus: () => noopUnsub(),
      newsUpdated: () => noopUnsub(),
      windowSize: () => noopUnsub(),
    },
  }

  return api
}

export function installBrowserPreviewFledgeApi(): void {
  if (typeof window === 'undefined') return
  if (window.fledge) return
  window.fledge = createBrowserPreviewFledgeApi()
  document.documentElement.dataset.fledgeBrowserPreview = '1'
  console.info(
    '[fledge] browser preview API installed (DEV only — not shipped in product builds)',
  )
}
