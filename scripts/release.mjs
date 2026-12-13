#!/usr/bin/env node
/**
 * 正規版リリース（`pnpm release`）。人もエージェントも、リリースはこれだけで行う。
 * インストーラのビルドと GitHub Release の作成は CI（.github/workflows/release.yml）だけが行う。
 *
 * 1. release:check（版のずれ・お知らせ・RELEASE_NOTES・既存タグ・Latest との比較）
 * 2. git: main / 作業ツリーがクリーン / origin/main に未取得コミットが無い
 * 3. CI と同じ検証（shared・i18n ビルド、typecheck、lint、テスト、cargo）
 * 4. main を push → 注釈付きタグ vX.Y.Z を push（CI が起動）
 * 5. CI の完了を待ち、/releases/latest のタグ・インストーラ・ダウンロード可否を確認
 *
 *   pnpm release             本番
 *   pnpm release --dry-run   1〜3 だけ（push もタグ作成もしない）
 *   pnpm release --retag     CI がリリース公開前に失敗したタグを作り直す（公開済みなら拒否）
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  REPO,
  checkRelease,
  githubApi,
  installerName,
  readAppVersion,
  root,
} from './release-check.mjs'

const dryRun = process.argv.includes('--dry-run')
const retag = process.argv.includes('--retag')
const MIN_INSTALLER_BYTES = 5_000_000

function fail(message) {
  console.error(`\n✖ ${message}`)
  process.exit(1)
}

function step(message) {
  console.log(`\n▶ ${message}`)
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trimEnd()
}

function gh(...args) {
  return execFileSync('gh', args, { cwd: root, encoding: 'utf8' }).trim()
}

/** 固定のコマンド文字列だけを渡す（pnpm は Windows では .cmd のためシェル経由） */
function runShell(command) {
  console.log(`$ ${command}`)
  const result = spawnSync(command, { cwd: root, stdio: 'inherit', shell: true })
  if (result.status !== 0) fail(`failed: ${command}`)
}

function run(file, args) {
  console.log(`$ ${file} ${args.join(' ')}`)
  const result = spawnSync(file, args, { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) fail(`failed: ${file} ${args.join(' ')}`)
}

async function waitForRun(tag) {
  for (let i = 0; i < 60; i++) {
    const runs = JSON.parse(
      gh(
        'run',
        'list',
        '-R',
        REPO,
        '--workflow',
        'release.yml',
        '--branch',
        tag,
        '--json',
        'databaseId',
        '--limit',
        '1',
      ),
    )
    if (runs[0]?.databaseId) return String(runs[0].databaseId)
    await sleep(5000)
  }
  fail(`release workflow for ${tag} did not start within 5 minutes (check GitHub Actions)`)
}

async function verifyPublished(version, tag) {
  const name = installerName(version)
  let latest = null
  for (let i = 0; i < 12; i++) {
    latest = await githubApi('/releases/latest')
    if (latest?.tag_name === tag) break
    await sleep(5000)
  }
  if (latest?.tag_name !== tag)
    fail(`/releases/latest is ${latest?.tag_name ?? 'missing'}, expected ${tag}`)
  if (latest.draft || latest.prerelease) fail(`${tag} is a draft or pre-release`)
  const asset = latest.assets?.find((a) => a.name === name)
  if (!asset || asset.state !== 'uploaded' || asset.size < MIN_INSTALLER_BYTES) {
    fail(`/releases/latest is missing a complete ${name}`)
  }

  // アプリは API が使えないとき、この経路で最新版を探す
  const web = await fetch(`https://github.com/${REPO}/releases/latest`, { redirect: 'manual' })
  const location = web.headers.get('location') ?? ''
  if (!location.endsWith(`/releases/tag/${tag}`)) {
    fail(`web /releases/latest redirects to "${location}", expected .../releases/tag/${tag}`)
  }

  const head = await fetch(asset.browser_download_url, { method: 'HEAD', redirect: 'follow' })
  if (!head.ok) fail(`installer download returned HTTP ${head.status}`)
  console.log(`✔ Latest = ${tag} / ${name} (${asset.size} bytes) / download OK`)
}

async function main() {
  const version = readAppVersion()
  const tag = `v${version}`
  console.log(`Fledge Ver.${version} release${dryRun ? ' (dry run)' : ''}`)

  try {
    gh('auth', 'status')
  } catch {
    fail('gh is not logged in (run `gh auth login`)')
  }

  if (retag) {
    step(`retag ${tag}`)
    const existing = await githubApi(`/releases/tags/${tag}`)
    if (existing && !existing.draft) {
      fail(`${tag} is already published; bump the version instead of retagging`)
    }
    if (git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`)) {
      if (dryRun) {
        console.log(`(dry run) would delete origin tag ${tag}`)
      } else {
        run('git', ['push', 'origin', `:refs/tags/${tag}`])
      }
    }
    if (git('tag', '--list', tag) && !dryRun) run('git', ['tag', '-d', tag])
  }

  step('release check')
  const errors = await checkRelease({ ci: false })
  if (errors.length > 0) {
    fail(`release check failed:\n${errors.map((e) => `  - ${e}`).join('\n')}`)
  }
  console.log('✔ versions, news, RELEASE_NOTES, tags and Latest look good')

  step('git state')
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  if (branch !== 'main') fail(`releases are cut from main (current: ${branch})`)
  const dirty = git('status', '--porcelain')
  if (dirty) fail(`working tree is not clean; commit the release first:\n${dirty}`)
  run('git', ['fetch', 'origin', 'main', '--tags', '--quiet'])
  const behind = Number(git('rev-list', '--count', 'HEAD..origin/main'))
  if (behind > 0) fail(`main is ${behind} commit(s) behind origin/main; pull first`)
  const ahead = Number(git('rev-list', '--count', 'origin/main..HEAD'))
  console.log(`✔ main, clean, ${ahead} commit(s) to push`)

  step('verify build (same as CI)')
  runShell('pnpm --filter @fledge/shared build')
  runShell('pnpm --filter @fledge/i18n build')
  runShell('pnpm typecheck')
  runShell('pnpm lint')
  runShell('pnpm --filter @fledge/shared test')
  run('cargo', ['test', '-p', 'fledge-core'])
  run('cargo', ['check', '-p', 'fledge-desktop'])
  if (git('status', '--porcelain')) {
    fail(
      `verification changed tracked files; commit them and re-run:\n${git('status', '--porcelain')}`,
    )
  }

  if (dryRun) {
    console.log(`\n✔ dry run passed. \`pnpm release\` will push main and ${tag}.`)
    return
  }

  step(`push main and ${tag}`)
  if (ahead > 0) run('git', ['push', 'origin', 'HEAD:main'])
  run('git', ['tag', '-a', tag, '-m', `Fledge Ver.${version}`])
  run('git', ['push', 'origin', `refs/tags/${tag}`])

  step('wait for the release workflow')
  const runId = await waitForRun(tag)
  console.log(`https://github.com/${REPO}/actions/runs/${runId}`)
  const watch = spawnSync(
    'gh',
    ['run', 'watch', runId, '-R', REPO, '--exit-status', '--interval', '20'],
    {
      cwd: root,
      stdio: 'inherit',
    },
  )
  if (watch.status !== 0) {
    const published = await githubApi(`/releases/tags/${tag}`)
    if (published && !published.draft) {
      fail(
        `workflow failed after ${tag} was published. Do not replace its installer; ` +
          'fix the problem and release the next patch version.',
      )
    }
    fail(
      `workflow failed before ${tag} was published (no user received it).\n` +
        `  Fix the cause, commit, then run \`pnpm release --retag\`.\n` +
        `  Logs: gh run view ${runId} -R ${REPO} --log-failed`,
    )
  }

  step('verify Latest')
  await verifyPublished(version, tag)

  console.log(`
✔ Fledge Ver.${version} is live.
次は必須: folne-website（arula-folne/folne-website）の Fledge 掲載情報を更新して main へ push
  - lib/i18n/messages.ts（fledgeHeroLead / fledgeHomeLead / fledgePlatformNote / fledgeAboutP3 の Ver 表記）
  - app/apps/fledge/page.tsx（metadata / openGraph の Ver 表記）
  - 注目リリースなら data/creators.json に履歴追加`)
}

await main().catch((err) => fail(err instanceof Error ? err.message : String(err)))
