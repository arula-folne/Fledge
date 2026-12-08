#!/usr/bin/env node
/**
 * リリース前チェック（`pnpm release:check`）。タグ push 時の CI でも同じものを走らせる。
 *
 * 止めるもの:
 * - 版の書式違反（新規リリースは `X.Y.Z` のみ）
 * - 版のずれ（`pnpm version:sync` 漏れ。ずれたまま出すと更新しても旧版扱いのまま）
 * - お知らせ（news ×2）・RELEASE_NOTES の更新漏れ
 * - 既存タグ／既存リリースの再利用（同じ版の差し替えは、既にその版の利用者へ届かない）
 * - Latest 以下の版
 *
 *   node scripts/release-check.mjs        ローカル（タグ未作成が前提）
 *   node scripts/release-check.mjs --ci   CI（GITHUB_REF_NAME のタグで実行中）
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const REPO = 'arula-folne/Fledge'
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function readAppVersion() {
  const src = fs.readFileSync(path.join(root, 'packages/shared/src/version.ts'), 'utf8')
  const match = src.match(/export const APP_VERSION = '([^']+)'/)
  if (!match) throw new Error('APP_VERSION not found in packages/shared/src/version.ts')
  return match[1]
}

export function installerName(version) {
  return `Fledge_${version}_x64-setup.exe`
}

/** 数値部分で比較（旧タグの接尾辞は「接尾辞なし」より古い扱い） */
export function compareVersions(a, b) {
  const parse = (v) =>
    v
      .replace(/^v/i, '')
      .split(/[.-]/)
      .map((part) => {
        const m = part.match(/^(\d*)(.*)$/)
        return { num: Number.parseInt(m[1] || '0', 10), suffix: m[2] }
      })
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? { num: 0, suffix: '' }
    const y = pb[i] ?? { num: 0, suffix: '' }
    if (x.num !== y.num) return x.num < y.num ? -1 : 1
    if (x.suffix !== y.suffix) {
      if (!x.suffix) return 1
      if (!y.suffix) return -1
      return x.suffix < y.suffix ? -1 : 1
    }
  }
  return 0
}

export async function githubApi(pathname) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'fledge-release-check',
  }
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`https://api.github.com/repos/${REPO}${pathname}`, { headers })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`GitHub API ${pathname}: HTTP ${res.status}`)
  return res.json()
}

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'))
}

function readText(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8')
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

/** @returns {Promise<string[]>} errors */
export async function checkRelease({ ci = false } = {}) {
  const errors = []
  const version = readAppVersion()
  const tag = `v${version}`

  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    errors.push(`APP_VERSION '${version}' must be X.Y.Z (suffixes are not used for releases)`)
  }

  const locations = [
    ['package.json', readJson('package.json').version],
    ['apps/desktop/package.json', readJson('apps/desktop/package.json').version],
    ['packages/i18n/package.json', readJson('packages/i18n/package.json').version],
    ['packages/shared/package.json', readJson('packages/shared/package.json').version],
    [
      'apps/desktop/src-tauri/tauri.conf.json',
      readJson('apps/desktop/src-tauri/tauri.conf.json').version,
    ],
    [
      'crates/fledge-core/Cargo.toml',
      readText('crates/fledge-core/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m)?.[1],
    ],
    [
      'apps/desktop/src-tauri/Cargo.toml',
      readText('apps/desktop/src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m)?.[1],
    ],
    [
      'crates/fledge-core/src/updater/version.rs',
      readText('crates/fledge-core/src/updater/version.rs').match(
        /pub const APP_VERSION: &str = "([^"]+)";/,
      )?.[1],
    ],
    [
      'Cargo.lock (fledge-core)',
      readText('Cargo.lock').match(/name = "fledge-core"\r?\nversion = "([^"]+)"/)?.[1],
    ],
    [
      'Cargo.lock (fledge-desktop)',
      readText('Cargo.lock').match(/name = "fledge-desktop"\r?\nversion = "([^"]+)"/)?.[1],
    ],
  ]
  const drift = locations.filter(([, v]) => v !== version)
  if (drift.length > 0) {
    errors.push(
      `versions out of sync with APP_VERSION ${version} (run \`pnpm version:sync\`):\n` +
        drift.map(([file, v]) => `    ${file}: ${v ?? '(missing)'}`).join('\n'),
    )
  }
  if (!readText('README.md').includes(`Ver.${version}`)) {
    errors.push(`README.md does not show Ver.${version} (run \`pnpm version:sync\`)`)
  }

  const news = readJson('news/news.ja.json')
  const bundled = readJson('apps/desktop/resources/news.ja.json')
  const head = Array.isArray(news) ? news[0] : undefined
  if (!head || head.id !== tag || !String(head.title ?? '').includes(`Ver.${version}`)) {
    errors.push(
      `news/news.ja.json: first entry must be the ${tag} release (id "${tag}", title with "Ver.${version}")`,
    )
  } else if (!String(head.url ?? '').endsWith(`/releases/tag/${tag}`)) {
    errors.push(`news/news.ja.json: ${tag} url must point to .../releases/tag/${tag}`)
  }
  if (JSON.stringify(news) !== JSON.stringify(bundled)) {
    errors.push('apps/desktop/resources/news.ja.json must be an exact copy of news/news.ja.json')
  }

  const notes = readText('RELEASE_NOTES.md')
  const heading = notes.split(/\r?\n/).find((line) => line.trim() !== '')
  if (heading?.trim() !== `**Fledge Ver.${version}**`) {
    errors.push(
      `RELEASE_NOTES.md must start with "**Fledge Ver.${version}**" (found: ${heading ?? 'empty'})`,
    )
  }
  const staleInstaller = [...notes.matchAll(/Fledge_([\w.]+)_x64-setup\.exe/g)].find(
    (m) => m[1] !== version,
  )
  if (staleInstaller) {
    errors.push(`RELEASE_NOTES.md mentions another installer (${staleInstaller[0]})`)
  }

  if (ci) {
    if (process.env.GITHUB_REF_NAME && process.env.GITHUB_REF_NAME !== tag) {
      errors.push(`tag ${process.env.GITHUB_REF_NAME} does not match APP_VERSION ${version}`)
    }
  } else {
    if (git('tag', '--list', tag)) {
      errors.push(`tag ${tag} already exists locally (bump the version; never reuse a tag)`)
    }
    if (git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`)) {
      errors.push(`tag ${tag} already exists on origin (bump the version; never reuse a tag)`)
    }
  }

  try {
    const existing = await githubApi(`/releases/tags/${tag}`)
    if (
      existing &&
      !existing.draft &&
      (!ci || existing.assets?.some((a) => a.name === installerName(version)))
    ) {
      errors.push(
        `GitHub release ${tag} is already published; bump the version instead of replacing it`,
      )
    }
    const latest = await githubApi('/releases/latest')
    if (latest && latest.tag_name !== tag && compareVersions(version, latest.tag_name) <= 0) {
      errors.push(`APP_VERSION ${version} is not newer than the current Latest ${latest.tag_name}`)
    }
  } catch (err) {
    errors.push(`could not verify GitHub releases: ${err instanceof Error ? err.message : err}`)
  }

  return errors
}

async function main() {
  const ci = process.argv.includes('--ci')
  const version = readAppVersion()
  const errors = await checkRelease({ ci })
  if (errors.length > 0) {
    console.error(`release check failed for Ver.${version}:`)
    for (const err of errors) console.error(`  - ${err}`)
    process.exit(1)
  }
  console.log(`release check passed for Ver.${version}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main()
}
