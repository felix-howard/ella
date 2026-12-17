/** One line of the day: label on the left, amount on the right, like a paper ledger */
import { useId, type Ref } from 'react'
import { cn } from '@ella/ui'

interface AmountFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  /** Called instead of saving when Enter is pressed and another field follows */
  onNext?: () => void
  isInvalid: boolean
  /** Id of the message that explains the error */
  errorId: string
  isReadOnly: boolean
  inputRef: Ref<HTMLInputElement>
}

export function AmountField({
  label,
  value,
  onChange,
  onNext,
  isInvalid,
  errorId,
  isReadOnly,
  inputRef,
}: AmountFieldProps) {
  const id = useId()
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 py-2">
      <label htmlFor={id} className="flex min-h-11 grow items-center text-lg font-medium">
        {label}
      </label>
      <div className="relative w-40 min-[360px]:w-44">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xl text-slate-600"
        >
          $
        </span>
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint={onNext ? 'next' : 'done'}
          maxLength={12}
          value={value}
          readOnly={isReadOnly}
          aria-invalid={isInvalid || undefined}
          aria-describedby={isInvalid ? errorId : undefined}
          onFocus={(event) => event.target.select()}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !onNext) return
            event.preventDefault()
            onNext()
          }}
          className={cn(
            'min-h-15 w-full rounded-xl border-2 bg-white pl-8 pr-3 text-right !text-2xl font-bold tabular-nums text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700',
            isInvalid ? 'border-red-700' : 'border-slate-500'
          )}
        />
      </div>
    </div>
  )
}
