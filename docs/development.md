# Fledge 開発ガイド

最終更新: 2026-09-22

ソースから Fledge を動かす手順です。製品の紹介は [README](../README.md)、実装の詳細は [spec.md](./spec.md) です。

---

## 前提

- Node.js **20+**
- pnpm **11+**（リポジトリは `packageManager: pnpm@11.4.0`）
- **Windows 11** のみ想定（配布は Tauri NSIS / `win32-x64`）

## セットアップと起動

リポジトリルートで:

```powershell
pnpm install
pnpm --filter @fledge/shared build
pnpm --filter @fledge/i18n build
pnpm dev
```

ルートの `pnpm dev` は `pnpm --filter @fledge/desktop dev` と同じです。

開発時のデータルートは `apps/desktop/.fledge-root/` です（gitignore 済み）。本番の既定 settingsRoot は `%APPDATA%/fledge` で、インストール先（exe 横）にはアプリ本体だけを置きます。シェルは **Tauri 2**（詳細は [tauri-0.5.md](./tauri-0.5.md)）。

### ブラウザ UI プレビュー（開発専用）

`pnpm --filter @fledge/desktop dev:vite` で Vite だけ起動し、ブラウザで `http://127.0.0.1:1420` を開くと、**DEV 限定のモック API** で画面遷移できます（要素指定・レイアウト確認用）。起動・認証・更新などの実機能は動きません。

**製品ビルド（`tauri:build` / Latest リリース）には含まれません。** `import.meta.env.DEV` の dynamic import 経由のみです。

## バージョン表記

正本は `packages/shared/src/version.ts` の `APP_VERSION` です。表示は常に `Ver.` 付きです。

| 範囲 | `APP_VERSION` 例 | 表示例 | 扱い |
|------|------------------|--------|------|
| ベータ | `0.5.0` | Ver.0.5.0 | `0.x.x` はベータ |
| 正式版 | `1.0.0` | Ver.1.0.0 | `1.0.0` 以降 |

接尾辞（`a` / `b` / `r` / `rc` / `ut` / `up` / `f` など）は **使いません**。  
旧タグ比較のため `compareVersions` は歴史的サフィックスを解釈できますが、新規リリースには付けないでください。

世代ロックの最終版: 第1世代 `0.2.4f`（0.3+ 不可） / 第2世代 `0.4.6`（0.5+ 不可）。

変更後は `pnpm version:sync` で package.json / Cargo / tauri.conf / README / spec を同期します（ずれたままだとビルドが止まります）。  
配布インストーラ名は `Fledge_{version}_x64-setup.exe`（例: `Fledge_0.5.0_x64-setup.exe`）。

## よく使うスクリプト

| コマンド | 内容 |
|----------|------|
| `pnpm dev` | デスクトップを開発モードで起動 |
| `pnpm build` | ワークスペースをビルド |
| `pnpm typecheck` | 型チェック |
| `pnpm lint` | ESLint |
| `pnpm format` | Prettier |
| `pnpm --filter @fledge/desktop tauri:build` | Tauri NSIS インストーラ（手元確認用） |
| `pnpm tauri:build` | 同上（ルート短縮） |
| `pnpm release:check` | リリース前チェック（版のずれ・お知らせ・RELEASE_NOTES・既存タグ・Latest 比較） |
| `pnpm release` | 正規版リリース（検証 → タグ push → CI 待ち → Latest 検証） |
| `pnpm release --dry-run` | push・タグ作成なしで検証だけ |

## リリース配布物

配布するのは **Tauri NSIS インストーラー**（`Fledge_*_x64-setup.exe`）だけです。0.4.x の Electron `Fledge-Setup.exe` とは別物です。portable ターゲットは配布しません。

リリースは **`pnpm release` だけ**で行います（手順は `.cursor/rules/release-procedure.mdc`）。インストーラのビルドと GitHub Release の作成は GitHub Actions（`.github/workflows/release.yml`）だけが行い、手動の `gh release create` / `upload` や、公開済みの版のインストーラ差し替えはしません（その版を入れた利用者には届かないため、直すときは次のパッチ版を出します）。0.4 系向け世代ロックにより、0.4.6 クライアントは 0.5+ を自動更新しません。

アプリ内更新はインストール後の本体 `fledge-desktop.exe` の FileVersion で成否を判定し、旧版のままなら最大 3 回インストーラをやり直します。それでも失敗したときは旧版を `--update-failed` で起動し、更新ダイアログで再試行を案内します（ログ: `%LOCALAPPDATA%\fledge-updater\update-log.txt`）。

リリースページの本文はリポジトリ直下の `RELEASE_NOTES.md` から取り込みます（自動生成ノートは使いません）。タグを切る前に、そのバージョンの更新内容を `RELEASE_NOTES.md` に書いてください。見出しは `**Fledge Ver.X.Y.Z**` のみとし、「（第3世代・Tauri シェル / Latest）」のような括弧書きは付けません。お知らせ（`news/news.ja.json`）も従来どおり手動追加します。

## 環境変数

`.env.example` を `.env` にコピーします（`.env` は gitignore）。

| 変数 | 用途 |
|------|------|
| `FLEDGE_DISCORD_CLIENT_ID` | Discord Rich Presence の Application ID 上書き。未設定時は `packages/shared` の既定値 |
| `FLEDGE_CURSEFORGE_API_KEY` | CurseForge Core API キー。未設定時は CurseForge タブが利用不可。値は Rust 側のみで使い、UI / IPC / ログに出さない。チャットや git に貼らない |

シークレットをリポジトリに含めないでください。  
OpenAI / Anthropic / Gemini / GitHub PAT / CurseForge など個人用 API キーは、ソース・コミット・Issue / PR・チャット共有に載せないでください。翻訳作業の中間ファイルも GitHub へ上げません。

## パッケージの依存方向

```
@fledge/desktop  →  @fledge/shared, @fledge/i18n
@fledge/i18n     →  （文言のみ）
crates/fledge-core  ←  apps/desktop/src-tauri
```

IPC の追加は `packages/shared` のチャネル名と Zod スキーマを先に直し、Tauri コマンドとレンダラーの `fledgeApi` を揃えます。

## UI

アイコンは Tabler Icons（`@tabler/icons-react`）です。新規に絵文字や他セットを置かないでください。リポジトリの Cursor ルール `.cursor/rules/tabler-icons.mdc` を参照してください。
