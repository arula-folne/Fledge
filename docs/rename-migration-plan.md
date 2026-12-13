# 新名称アプリへのお引越し計画（保留中）

状態: **計画のみ。未着手。** 新名称が未決定のため、実装は名前が決まってから始める。

## 決定済みの方針

- Fledge の名称を変え、新アプリとして出す。
- 同じアプリの identifier を変えて置き換える方式は採らない。Fledge から **新アプリへ「お引越し」** する（Nintendo のお引越しのイメージ）。
- 新アプリは **新しい GitHub リポジトリ** で作る。Fledge は最終版で凍結し、`arula-folne/Fledge` は改名しない。
- データの引き継ぎは **コピー** を既定にする。旧データは残す。容量が足りないときだけ「移動」も選べる。
- 名称変更の範囲は全部（表示名・内部コード・identifier・データ保存先・リポジトリ・リリース資産名）。

## 未決定

- **新しい名前**（表記は `Foo` / `foo` / `FOO` の 3 種類を決める）
- 新リポジトリ名
- 最終版 Fledge のバージョン番号

## 全体の流れ

1. Fledge の最終版に「新アプリへお引越し」ボタンを付ける。既存の自動アップデートで 0.7.x のユーザーにもこの版が届く。
2. ボタン → 説明ダイアログ → 新アプリのインストーラーをダウンロード（`updater` の既存処理を流用し、サイズ等を検証）→ Fledge を終了してインストーラー起動。
3. インストーラーの通常ウィザードでインストール先を選ぶ（NSIS、`installMode: currentUser`）。
4. 新アプリの初回起動で「Fledge から引き継ぐ」画面を出す。
   - 旧データを自動検出する（旧 data root、`AppData\fledge`、`data-root.json`）。
   - データ保存先と、含める項目を選べる。
   - 容量・空き容量を表示し、進捗つきでコピーして検証する。
5. 完了後、旧データの削除と Fledge のアンインストールを任意で案内する。

## 設計上の決定

- 引き継ぎ処理は **新アプリ側** に置く。Fledge 側は入手と受け渡しだけ。
  - Fledge 起動中はファイルがロックされる。
  - web から直接新アプリを入れたユーザーも引き継げる。
- 引き継ぐ項目は選べる。アカウント、設定、インスタンス（個別選択）、スキン。
- 再取得できるもの（`meta`、Java、`caches`）は既定で除外し、新アプリで再取得する。
- アカウントのトークンは Windows DPAPI（ユーザー単位・追加の鍵なし）なので、同じ Windows ユーザーならコピーで読める見込み（**要実機確認**）。
- データが旧インストール先の中にある場合は、その場で使わず必ず新しい場所へコピーする。`windows/hooks.nsh` は Fledge のアンインストール時に `$INSTDIR` を丸ごと消すため。
- お引越し先の情報（新アプリの URL・版）は folne-website 上の小さな JSON で配る。Fledge を再リリースせずに差し替えられる。

## 注意点

- お引越しボタンが付くのは最終版以降の Fledge だけ。古い版はまず自動アップデートで最終版へ上げる。
- Fledge の更新確認は `arula-folne/Fledge` の Latest を見ている。このリポジトリを改名すると、新アプリのリリースが旧 Fledge の更新として見えて、インストーラー名が合わず更新エラーになる。
- インスタンスは数 GB〜数十 GB になる。空き容量チェックと、中断後にやり直せる仕組みが必要。
- ワークスペースルール `fledge-release-sync-folne-website.mdc` は、新アプリのリポジトリができたときに見直す。

## 作業の分け方

1. 新アプリ: 名称変更（コード・identifier・データ保存先）と、引き継ぎ（インポーター）の実装
2. Fledge 最終版: お引越しボタンと案内の追加
3. folne-website: 新アプリのページと、お引越し情報の JSON の追加
4. リリース: Fledge 最終版 → 新アプリ初版の順

## 変更前の名称が残っている主な場所（調査時点）

- `apps/desktop/src-tauri/tauri.conf.json`: `productName`、`identifier: net.folne.fledge`
- crate 名: `fledge-core` / `fledge-desktop` / `fledge_desktop_lib`
- `crates/fledge-core/src/updater/`: `OWNER` / `REPO` 定数、インストーラー名の判定（`Fledge-Setup.exe`、`Fledge_*_x64-setup.exe`）
- `apps/desktop/src-tauri/windows/hooks.nsh`: アンインストール時に消すパス
- `.env` のキー名 `FLEDGE_CURSEFORGE_API_KEY`
- 18 言語の `packages/i18n/src/locales/*.json`
- `folne-website/lib/fledge.ts`、`folne-website/lib/fledgeRelease.ts`
