/**
 * アプリバージョンの正本（Single Source of Truth）。
 *
 * ## 表記法（0.5.0 以降）
 * 表示は常に `Ver.` + APP_VERSION（例: Ver.0.5.0）
 *
 * | 範囲 | 扱い |
 * |------|------|
 * | `0.x.x` | ベータ |
 * | `1.0.0` 以降 | 正式版 |
 *
 * 接尾辞（`a` / `b` / `r` / `rc` / `ut` / `up` / `f` など）は **使わない**。
 * 旧リリースの比較用に `compareVersions` は歴史的サフィックスを解釈できる。
 *
 * ## 世代
 * - 第1世代最終: `0.2.4f`（0.3+ へは自動更新しない）
 * - 第2世代最終: `0.4.6`（0.5+ へは自動更新しない・技術スタック刷新のため）
 * - 第3世代: `0.5.x` / `0.6.x` / `0.7.x` / `0.8.x`（Tauri + Rust）
 *
 * バージョンを上げるとき（詳細は `.cursor/rules/release-procedure.mdc`）:
 * 1. APP_VERSION だけを編集（現在の Latest より大きい X.Y.Z）
 * 2. リポジトリルートで `pnpm version:sync` を実行
 *    （package.json / Cargo.toml / Cargo.lock / tauri.conf / Rust `APP_VERSION` まで同期。
 *     ずれたままだとビルドが止まる）
 * 3. お知らせ（news/news.ja.json）にリリース条目を追加し、
 *    apps/desktop/resources/news.ja.json へもコピー（**毎回必須**）
 * 4. RELEASE_NOTES.md に GitHub Release 用の更新内容を書く
 *    （見出しは `**Fledge Ver.X.Y.Z**` のみ。「第3世代・Tauri シェル / Latest」等の括弧書きは付けない）
 * 5. `pnpm release:check` → コミット → `pnpm release`
 *    （タグ push・CI でのビルドと Latest 作成・検証まで自動。手動の gh release は使わない）
 * 6. 姉妹リポジトリ `../folne-website`（`arula-folne/folne-website`）の Fledge 掲載情報を
 *    新バージョンに合わせて更新し、GitHub `main` へ push（**毎回必須**）
 *    （`lib/i18n/messages.ts` / `app/apps/fledge/page.tsx` の Ver 表記、
 *     注目リリースなら `data/creators.json` に履歴追加。詳細は
 *     ワークスペースルール `fledge-release-sync-folne-website.mdc`）
 */
export const APP_VERSION = '0.8.1' as const

/** UI 表示用（`Ver.X.X.X`） */
export const APP_VERSION_LABEL = `Ver.${APP_VERSION}` as const
export const APP_VERSION_FULL = `Fledge ${APP_VERSION_LABEL}` as const

/** Modrinth / NeoForge 等の User-Agent 用 */
export function fledgeUserAgent(feature: string): string {
  return `Fledge/${APP_VERSION} (${feature})`
}
