import { APP_VERSION, APP_VERSION_FULL } from './version.js'

export * from './version.js'

export const BRAND = {
  name: 'Fledge',
  versionFull: APP_VERSION_FULL,
  versionShort: APP_VERSION,
  author: 'folne',
  developedBy: 'Developed by folne',
} as const

/**
 * Discord Rich Presence 用 Application ID（デフォルト）。
 * Developer Portal でアプリ名を「Fledge」にすると「Fledgeをプレイ中」と表示される。
 * 上書きはデスクトップ側の FLEDGE_DISCORD_CLIENT_ID を使う。
 */
export const DISCORD_APPLICATION_ID = '1538229017608454205'

/** ユーザーがアップロードして保存できるスキンの上限 */
export const MAX_UPLOADED_SKINS = 10

/** 端末に保存するお気に入りスキンの上限（アカウントのスキン変更に引きずられない） */
export const SKIN_FAVORITES_MAX = 5

/**
 * スキン一覧サムネイル（3D スナップショット）の解像度。
 * バージョンを上げると保存済みサムネイルは再生成される。
 */
export const SKIN_THUMB_VERSION = 4
export const SKIN_THUMB = {
  width: 448,
  height: 536,
  /** 選択中プレビューと同じくらいの余白 */
  zoom: 0.78,
} as const

/** お知らせの GitHub 正本とキャッシュ設定 */
export const NEWS = {
  remoteUrl: 'https://raw.githubusercontent.com/arula-folne/Fledge/main/news/news.ja.json',
  localeFileName: 'news.ja.json',
  metaFileName: 'news.meta.json',
  /** 短い TTL。GitHub 上の更新をすぐ拾う（連打は in-flight でまとめる） */
  cacheTtlMs: 20_000,
  fetchTimeoutMs: 8_000,
} as const

/** GitHub Releases からの自動更新 */
export const UPDATER = {
  owner: 'arula-folne',
  repo: 'Fledge',
  /** GET /repos/{owner}/{repo}/releases/latest */
  latestReleaseUrl: 'https://api.github.com/repos/arula-folne/Fledge/releases/latest',
  /** プレリリース利用者向け。draft を除いてクライアント側で最新版を選ぶ。 */
  releasesUrl: 'https://api.github.com/repos/arula-folne/Fledge/releases?per_page=20',
  /** available / up-to-date 共通の短い TTL（連続リリース時に古い次版のまま固まらない） */
  cacheTtlMs: 60 * 1000,
  /**
   * up-to-date 時のキャッシュ寿命。
   * available も同じ短さにし、連続リリース時に古い「次の版」のまま固まらないようにする。
   */
  upToDateCacheTtlMs: 60 * 1000,
  fetchTimeoutMs: 15_000,
  /** Tauri NSIS の artifact 名（旧 Electron `Fledge-Setup.exe` も世代ロック用に許容） */
  installerNamePattern: /^(?:Fledge-Setup\.exe|Fledge_.+_x64-setup\.exe)$/i,
  installerFallbackPattern: /\.exe$/i,
  /**
   * 世代ロック付き更新一覧の取得件数。
   * 0.5+ / 0.3+ を除外しても同世代の最新を拾えるよう余裕を持たせる。
   */
  generationReleaseListPerPage: 40,
} as const

export const IPC = {
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  settingsReset: 'settings:reset',
  settingsExportOptions: 'settings:export-options',
  settingsImportOptions: 'settings:import-options',
  instancesList: 'instances:list',
  instancesGet: 'instances:get',
  instancesCreate: 'instances:create',
  instancesUpdate: 'instances:update',
  instancesDuplicate: 'instances:duplicate',
  instancesRemove: 'instances:remove',
  instancesOpenFolder: 'instances:open-folder',
  instancesOpenSubfolder: 'instances:open-subfolder',
  instancesGetIcon: 'instances:get-icon',
  shellOpenPath: 'shell:open-path',
  pathsGet: 'paths:get',
  pathsGetAppDirectory: 'paths:get-app-directory',
  pathsSetAppDirectory: 'paths:set-app-directory',
  authLogin: 'auth:login',
  authLogout: 'auth:logout',
  authSession: 'auth:session',
  authList: 'auth:list',
  authSwitch: 'auth:switch',
  authRemove: 'auth:remove',
  versionsListMinecraft: 'versions:list-minecraft',
  versionsListLoaders: 'versions:list-loaders',
  versionsListLoaderGames: 'versions:list-loader-games',
  versionsRefresh: 'versions:refresh',
  newsList: 'news:list',
  launchStart: 'launch:start',
  launchPrepare: 'launch:prepare',
  launchCancel: 'launch:cancel',
  launchKill: 'launch:kill',
  launchSessions: 'launch:sessions',
  updaterCheck: 'updater:check',
  updaterApply: 'updater:apply',
  skinsList: 'skins:list',
  skinsUpload: 'skins:upload',
  skinsUpdate: 'skins:update',
  skinsRemove: 'skins:remove',
  skinsSelect: 'skins:select',
  skinsGetData: 'skins:get-data',
  skinsGetThumb: 'skins:get-thumb',
  skinsSaveThumb: 'skins:save-thumb',
  skinsResolvePath: 'skins:resolve-path',
  skinsResolveThumbPath: 'skins:resolve-thumb-path',
  skinsToggleFavorite: 'skins:toggle-favorite',
  capesList: 'capes:list',
  capesSelect: 'capes:select',
  /** Mojang マントテクスチャを data URL で返す（WebView CORS 回避） */
  capesFetchTexture: 'capes:fetch-texture',
  cacheClear: 'cache:clear',
  appFactoryReset: 'app:factory-reset',
  appUninstall: 'app:uninstall',
  appRelaunch: 'app:relaunch',
  appStartupInfo: 'app:startup-info',
  dialogSelectFolder: 'dialog:select-folder',
  themeImportCustomImage: 'theme:import-custom-image',
  themeRemoveCustomImage: 'theme:remove-custom-image',
  themeResolveCustomImage: 'theme:resolve-custom-image',
  windowMinimize: 'window:minimize',
  windowMaximizeToggle: 'window:maximize-toggle',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',
  javaList: 'java:list',
  javaInstall: 'java:install',
  javaReinstall: 'java:reinstall',
  javaUninstall: 'java:uninstall',
  javaVerify: 'java:verify',
  javaOpenFolder: 'java:open-folder',
  contentSearch: 'content:search',
  contentGetProject: 'content:get-project',
  contentListVersions: 'content:list-versions',
  contentInstall: 'content:install',
  contentInstallLocal: 'content:install-local',
  contentListInstalled: 'content:list-installed',
  contentSetEnabled: 'content:set-enabled',
  contentRemove: 'content:remove',
  contentCheckUpdates: 'content:check-updates',
  contentListMedia: 'content:list-media',
  contentDeleteMedia: 'content:delete-media',
  contentCopyScreenshot: 'content:copy-screenshot',
  contentReadScreenshot: 'content:read-screenshot',
  contentReadLog: 'content:read-log',
  contentProviders: 'content:providers',
  contentListCategoryTags: 'content:list-category-tags',
  contentListLoaderTags: 'content:list-loader-tags',
  contentCreateInstance: 'content:create-instance',
  contentPickMrpack: 'content:pick-mrpack',
  contentImportMrpack: 'content:import-mrpack',
  contentImportMrpackFromPath: 'content:import-mrpack-from-path',
  contentListMrpackExportCandidates: 'content:list-mrpack-export-candidates',
  contentListMrpackExportDir: 'content:list-mrpack-export-dir',
  contentExportMrpack: 'content:export-mrpack',
} as const

export const IPC_EVENTS = {
  progress: 'event:progress',
  launchPhase: 'event:launch-phase',
  launchState: 'event:launch-state',
  authStatus: 'event:auth-status',
  newsUpdated: 'event:news-updated',
  windowSize: 'event:window-size',
} as const
