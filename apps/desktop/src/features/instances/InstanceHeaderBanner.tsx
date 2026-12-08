import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { IconArrowLeft } from '@tabler/icons-react'
import type { InstanceIconPreset, InstanceProfile } from '@fledge/shared'
import { DEFAULT_INSTANCE_ICON_PRESET } from '@fledge/shared'
import { Button } from '../../components/ui/Button'
import {
  ART_TEXT_SOFT_CLASS,
  ART_TEXT_STRONG_CLASS,
  artVeilBackground,
  useArtVeil,
} from './artText'
import { HEADER_BANNER_FADE_STYLE, HEADER_VEIL_CLEAR_AT, HEADER_VEIL_TEXT_AT } from './bannerStyles'
import { InstanceBannerArt } from './instanceIconPresets'
import { InstanceLaunchButton } from './InstanceLaunchButton'
import { useInstanceIconSrc } from './useInstanceIconSrc'

const NAME_MAX_LEN = 64

type Instance = Pick<InstanceProfile, 'id' | 'iconFile' | 'iconPreset'>

type IdentityProps = {
  instance: Instance
  /** 編集中のプリセット（未指定なら保存済み） */
  preset?: InstanceIconPreset | null
  name: string
  meta: string
  backLabel: string
  onBack: () => void
  editIconLabel: string
  onEditIcon: () => void
  /** タイトル編集用（クリックでインライン変更） */
  editNameLabel: string
  onRename: (name: string) => void
  renameDisabled?: boolean
}

/**
 * 詳細画面ヘッダーの左側（戻る・アイコン・名前）。背景デザイン（またはカスタム画像）を文字の後ろまで敷き、
 * 文字が終わった先で右へ薄れさせる。文字はアプリ本来の色のまま、文字の後ろでは
 * 4.5:1 に届く最小限だけ絵を面の色へ溶かす（絵はなるべくそのまま見せる）。
 * 呼び出し側のヘッダーは `relative overflow-hidden` とし、高さは `--detail-header-h` に合わせる。
 */
export function InstanceHeaderIdentity({
  instance,
  preset,
  name,
  meta,
  backLabel,
  onBack,
  editIconLabel,
  onEditIcon,
  editNameLabel,
  onRename,
  renameDisabled = false,
}: IdentityProps) {
  const titleId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const src = useInstanceIconSrc(instance)
  const resolved = preset ?? instance.iconPreset ?? DEFAULT_INSTANCE_ICON_PRESET
  const veil = useArtVeil(
    src,
    `${instance.id}:${instance.iconFile ?? ''}`,
    resolved.backdrop,
    resolved.backdropColor,
  )
  const scrim = (
    <div
      className="absolute inset-0"
      style={{ background: artVeilBackground(veil, HEADER_VEIL_TEXT_AT, HEADER_VEIL_CLEAR_AT) }}
    />
  )

  useEffect(() => {
    if (!editing) setDraft(name)
  }, [editing, name])

  useEffect(() => {
    if (!editing) return
    const el = inputRef.current
    if (!el) return
    el.focus()
    el.select()
  }, [editing])

  const beginEdit = () => {
    if (renameDisabled) return
    setDraft(name)
    setEditing(true)
  }

  const cancelEdit = () => {
    setDraft(name)
    setEditing(false)
  }

  const commitEdit = () => {
    if (!editing) return
    const next = draft.trim()
    setEditing(false)
    if (!next || next === name) {
      setDraft(name)
      return
    }
    onRename(next.slice(0, NAME_MAX_LEN))
  }

  const onTitleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commitEdit()
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      cancelEdit()
    }
  }

  return (
    <div
      className="relative flex h-full min-w-0 flex-1 items-center"
      style={{ gap: 'var(--detail-header-gap, 0.75rem)' }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 overflow-hidden [container-type:size]"
        style={{
          ...HEADER_BANNER_FADE_STYLE,
          left: 'calc(-1 * var(--detail-header-px, 0.75rem))',
        }}
      >
        {src ? (
          <>
            <img src={src} alt="" className="size-full object-cover" draggable={false} />
            {scrim}
          </>
        ) : (
          <InstanceBannerArt
            preset={resolved}
            className="inset-0"
            glyphClassName="left-[var(--detail-header-glyph-left,4.25rem)] size-[var(--detail-header-glyph,2.5rem)]"
          >
            {scrim}
          </InstanceBannerArt>
        )}
      </div>

      {/* 絵の上でも見えるよう、面の色の半透明な円を敷く */}
      <Button
        variant="ghost"
        className="relative shrink-0 rounded-full p-0 !bg-[color-mix(in_srgb,var(--color-surface)_85%,transparent)] hover:!bg-[var(--color-surface)]"
        style={{
          width: 'var(--detail-header-control, 2.75rem)',
          height: 'var(--detail-header-control, 2.75rem)',
        }}
        aria-label={backLabel}
        onClick={onBack}
      >
        <IconArrowLeft size={22} stroke={1.75} />
      </Button>
      {/* アイコン本体は背景が描く。操作領域はグリフと同じ位置・大きさ */}
      <button
        type="button"
        className="relative shrink-0 rounded-[var(--radius-md)] outline-none ring-[var(--color-accent)] transition hover:ring-2 focus-visible:ring-2"
        style={{
          width: 'var(--detail-header-glyph, 2.5rem)',
          height: 'var(--detail-header-glyph, 2.5rem)',
        }}
        aria-label={editIconLabel}
        onClick={onEditIcon}
      />
      {/* 右端のフェード帯には文字を入れない */}
      <div
        className="relative min-w-0 flex-1"
        style={{ paddingRight: 'var(--detail-header-fade, 6rem)' }}
      >
        {editing ? (
          <input
            ref={inputRef}
            id={titleId}
            value={draft}
            maxLength={NAME_MAX_LEN}
            aria-label={editNameLabel}
            disabled={renameDisabled}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onBlur={commitEdit}
            onKeyDown={onTitleKeyDown}
            className={[
              'w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-accent)] bg-[color-mix(in_srgb,var(--color-surface)_88%,transparent)] px-1.5 py-0.5 font-medium leading-tight outline-none',
              ART_TEXT_STRONG_CLASS,
            ].join(' ')}
            style={{ fontSize: 'var(--detail-header-title, 1.25rem)' }}
          />
        ) : (
          <h1 className="min-w-0">
            <button
              type="button"
              className={[
                'block max-w-full truncate rounded-[var(--radius-sm)] text-left font-medium leading-tight outline-none',
                'hover:bg-[color-mix(in_srgb,var(--color-surface)_55%,transparent)]',
                'focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]',
                'disabled:cursor-default disabled:hover:bg-transparent',
                ART_TEXT_STRONG_CLASS,
              ].join(' ')}
              style={{ fontSize: 'var(--detail-header-title, 1.25rem)' }}
              aria-label={`${name} — ${editNameLabel}`}
              disabled={renameDisabled}
              onClick={beginEdit}
            >
              {name}
            </button>
          </h1>
        )}
        <p
          className={['mt-0.5 truncate leading-snug', ART_TEXT_SOFT_CLASS].join(' ')}
          style={{ fontSize: 'var(--detail-header-meta, 0.875rem)' }}
        >
          {meta}
        </p>
      </div>
    </div>
  )
}

/** 詳細画面ヘッダーの再生ボタン */
export function InstanceHeaderLaunchButton({ instance }: { instance: Instance }) {
  return <InstanceLaunchButton instanceId={instance.id} showProgress={false} size="header" />
}
