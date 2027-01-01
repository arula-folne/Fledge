import type { ButtonHTMLAttributes, PropsWithChildren } from 'react'

type Props = PropsWithChildren<
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'danger' | 'warning' | 'ghost' | 'success'
  }
>

const styles: Record<NonNullable<Props['variant']>, string> = {
  primary:
    'rounded-[var(--radius-md)] border border-[color-mix(in_srgb,var(--color-accent)_55%,var(--color-border))] bg-[color-mix(in_srgb,var(--color-accent)_42%,var(--color-surface))] !text-[var(--color-text)] shadow-[var(--shadow-soft)] hover:bg-[color-mix(in_srgb,var(--color-accent)_58%,var(--color-surface))] hover:-translate-y-px disabled:opacity-50',
  secondary:
    'rounded-[var(--radius-md)] bg-[color-mix(in_srgb,var(--color-surface)_88%,transparent)] text-[var(--color-text)] border border-[var(--color-border)] shadow-[var(--shadow-soft)] hover:border-[color-mix(in_srgb,var(--color-accent)_35%,var(--color-border))] hover:text-[var(--color-accent)] disabled:opacity-50',
  danger:
    'rounded-[var(--radius-md)] bg-[var(--color-danger)] !text-white hover:bg-[color-mix(in_srgb,var(--color-danger)_88%,white)] disabled:opacity-50',
  /** 設定リセット向けのアンバー */
  warning:
    'rounded-[var(--radius-md)] bg-[#d97706] !text-white hover:bg-[#b45309] disabled:opacity-50',
  ghost:
    'rounded-[var(--radius-md)] bg-transparent text-[var(--color-text-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] disabled:opacity-50',
  success:
    'rounded-[var(--radius-md)] bg-[var(--color-success)] !text-white hover:bg-[color-mix(in_srgb,var(--color-success)_88%,white)] disabled:opacity-50',
}

export function Button({ variant = 'secondary', className = '', children, title, ...rest }: Props) {
  // ネイティブ title ツールチップは HoverTip と二重になるため付けない
  void title
  return (
    <button
      className={[
        'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-sm font-medium transition active:scale-[0.99]',
        styles[variant],
        className,
      ].join(' ')}
      {...rest}
    >
      {children}
    </button>
  )
}
