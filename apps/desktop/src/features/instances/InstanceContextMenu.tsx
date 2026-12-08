import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import {
  IconCopy,
  IconExternalLink,
  IconFolderOpen,
  IconLoader2,
  IconLogin,
  IconPackageExport,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconSettings,
  IconTrash,
} from '@tabler/icons-react'
import {
  getFledgeUiScaleRoot,
  getLocalViewport,
  viewportToLocalPx,
} from '../../components/layout/fledgeUiScaleRoot'
import { useTranslation } from 'react-i18next'
import { useInstanceLaunchAction } from './useInstanceLaunchAction'

export type InstanceContextMenuState = {
  x: number
  y: number
  instanceId: string
} | null

type Props = {
  menu: InstanceContextMenuState
  onClose: () => void
  onOpen: () => void
  onAddContent: () => void
  onSettings: () => void
  onOpenFolder: () => void
  onDuplicate: () => void
  onExport: () => void
  onDelete: () => void
}

type IconType = ComponentType<{ size?: number; stroke?: number; className?: string }>

/** メニュー項目。起動だけは目立つようにアクセント色で出す */
function MenuItem({
  label,
  Icon,
  iconClassName,
  onClick,
  tone = 'default',
  disabled,
}: {
  label: string
  Icon: IconType
  /** アイコンの色（省略時は文字色と同じ） */
  iconClassName?: string
  onClick: () => void
  tone?: 'default' | 'accent' | 'danger'
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      disabled={disabled}
      className={[
        'flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm outline-none transition',
        'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-text)]',
        'disabled:cursor-default disabled:opacity-50',
        tone === 'danger'
          ? 'text-[var(--color-danger)] enabled:hover:bg-[var(--color-danger)]/10 enabled:focus:bg-[var(--color-danger)]/10'
          : tone === 'accent'
            ? 'font-medium text-[var(--color-accent)] enabled:hover:bg-[color-mix(in_srgb,var(--color-accent)_14%,transparent)] enabled:focus:bg-[color-mix(in_srgb,var(--color-accent)_14%,transparent)]'
            : 'text-[var(--color-text)] enabled:hover:bg-[var(--color-hover)] enabled:focus:bg-[var(--color-hover)]',
      ].join(' ')}
      onClick={onClick}
    >
      <Icon
        size={16}
        stroke={tone === 'accent' ? 2 : 1.75}
        className={[
          'shrink-0',
          iconClassName ?? '',
          disabled && tone === 'accent' ? 'motion-safe:animate-spin' : '',
        ].join(' ')}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  )
}

function Separator() {
  return <div role="separator" className="my-1 border-t border-[var(--color-border)]" />
}

export function InstanceContextMenu({
  menu,
  onClose,
  onOpen,
  onAddContent,
  onSettings,
  onOpenFolder,
  onDuplicate,
  onExport,
  onDelete,
}: Props) {
  const { t } = useTranslation()
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const launch = useInstanceLaunchAction(menu?.instanceId ?? '')

  useLayoutEffect(() => {
    if (!menu) return
    const el = panelRef.current
    const pad = 8
    const width = el?.offsetWidth ?? 208
    const height = el?.offsetHeight ?? 360
    const viewport = getLocalViewport()
    const maxX = viewport.width - width - pad
    const maxY = viewport.height - height - pad
    setPos({
      x: Math.max(pad, Math.min(viewportToLocalPx(menu.x), maxX)),
      y: Math.max(pad, Math.min(viewportToLocalPx(menu.y), maxY)),
    })
  }, [menu])

  // 開いたら先頭の押せる項目へフォーカス。閉じたら元の要素へ戻す（別の場所へ移っていたら奪わない）
  useEffect(() => {
    if (!menu) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    panelRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    return () => {
      const active = document.activeElement
      const focusLost = !active || active === document.body
      if (focusLost && opener?.isConnected) opener.focus()
    }
  }, [menu])

  const onPanelKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [],
    )
    if (items.length === 0) return
    const index = items.indexOf(document.activeElement as HTMLElement)
    let next: number | null = null
    if (e.key === 'ArrowDown') next = (index + 1) % items.length
    else if (e.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = items.length - 1
    else if (e.key === 'Tab') {
      // メニューは Tab で抜けると閉じる（フォーカスが宙に浮かないように）
      e.preventDefault()
      onClose()
      return
    }
    if (next == null) return
    e.preventDefault()
    items[next]?.focus()
  }

  useEffect(() => {
    if (!menu) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const onPointer = (e: PointerEvent) => {
      if (panelRef.current?.contains(e.target as Node)) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [menu, onClose])

  if (!menu) return null

  const launchLabel =
    launch.mode === 'busy'
      ? t('content.creatingInstance')
      : launch.mode === 'stop'
        ? t('home.killGame')
        : launch.mode === 'login'
          ? t('auth.loginShort')
          : t('home.play')
  const LaunchIcon =
    launch.mode === 'busy'
      ? IconLoader2
      : launch.mode === 'stop'
        ? IconPlayerStop
        : launch.mode === 'login'
          ? IconLogin
          : IconPlayerPlay

  return createPortal(
    <div
      ref={panelRef}
      role="menu"
      aria-label={t('instances.card.moreActions')}
      onKeyDown={onPanelKeyDown}
      className="fixed z-[70] min-w-52 overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 text-[var(--color-text)] shadow-sm"
      style={{ left: pos.x, top: pos.y }}
    >
      <MenuItem
        label={launchLabel}
        Icon={LaunchIcon}
        // 実行中だけは「終了」なので危険色、それ以外（起動・ログイン・準備中）はアクセント色
        tone={launch.mode === 'stop' ? 'danger' : 'accent'}
        disabled={launch.disabled}
        onClick={() => {
          void launch.run()
          onClose()
        }}
      />
      <Separator />
      <MenuItem label={t('instances.open')} Icon={IconExternalLink} onClick={onOpen} />
      <MenuItem
        label={t('instances.card.addContent')}
        Icon={IconPlus}
        iconClassName="text-[var(--color-menu-content)]"
        onClick={onAddContent}
      />
      <MenuItem label={t('library.tab.settings')} Icon={IconSettings} onClick={onSettings} />
      <Separator />
      <MenuItem
        label={t('instances.openFolder')}
        Icon={IconFolderOpen}
        iconClassName="text-[var(--color-menu-files)]"
        onClick={onOpenFolder}
      />
      <MenuItem
        label={t('instances.duplicate')}
        Icon={IconCopy}
        iconClassName="text-[var(--color-menu-duplicate)]"
        onClick={onDuplicate}
      />
      <MenuItem
        label={t('instances.export')}
        Icon={IconPackageExport}
        iconClassName="text-[var(--color-menu-export)]"
        onClick={onExport}
      />
      <Separator />
      <MenuItem label={t('instances.delete')} Icon={IconTrash} tone="danger" onClick={onDelete} />
    </div>,
    getFledgeUiScaleRoot(),
  )
}
