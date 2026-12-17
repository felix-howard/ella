/**
 * Buttons and cards of the tip page. Darker green than the rest of the portal:
 * white text on the brand green is too faint to read in sunlight.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@ella/ui'

const VARIANTS = {
  primary: 'bg-emerald-700 text-white hover:bg-emerald-800 active:bg-emerald-900',
  secondary: 'border border-slate-500 bg-white text-slate-800 hover:bg-slate-50',
  quiet: 'text-emerald-800 underline underline-offset-4 hover:text-emerald-950',
  danger: 'bg-red-700 text-white hover:bg-red-800',
}

export const FOCUS_RING =
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2'

interface TipButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS
  /** Does nothing for now. Unlike `disabled` it keeps the keyboard focus where it is. */
  isBusy?: boolean
}

export function TipButton({
  variant = 'primary',
  isBusy = false,
  className,
  onClick,
  ...props
}: TipButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 py-2 text-base font-semibold transition-colors aria-disabled:opacity-60',
        FOCUS_RING,
        VARIANTS[variant],
        className
      )}
      aria-disabled={isBusy || undefined}
      onClick={(event) => {
        if (isBusy) event.preventDefault()
        else onClick?.(event)
      }}
      {...props}
    />
  )
}

interface TipCardProps {
  id?: string
  title: ReactNode
  /** Shown at the right end of the title */
  action?: ReactNode
  children: ReactNode
}

export function TipCard({ id, title, action, children }: TipCardProps) {
  return (
    <section
      aria-labelledby={id ? `${id}-title` : undefined}
      id={id}
      className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2
          id={id ? `${id}-title` : undefined}
          tabIndex={-1}
          className="min-w-0 text-base font-bold outline-none text-slate-900 min-[360px]:text-lg"
        >
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function TipNotice({
  tone,
  children,
}: {
  tone: 'error' | 'warning' | 'info'
  children: ReactNode
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cn('rounded-xl border px-4 py-3 text-base leading-snug', {
        'border-red-300 bg-red-50 text-red-900': tone === 'error',
        'border-amber-300 bg-amber-50 text-amber-950': tone === 'warning',
        'border-slate-300 bg-slate-50 text-slate-700': tone === 'info',
      })}
    >
      {children}
    </div>
  )
}
