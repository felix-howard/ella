/**
 * Personal tip page of a nail tech, opened from a link in a text.
 * URL: /tips/:token
 */
import { lazy, Suspense } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { applyInitialTipLanguage } from '../../../features/tip-log/hooks/use-tip-language'

const TipPage = lazy(() =>
  import('../../../features/tip-log/components/tip-page').then((m) => ({ default: m.TipPage }))
)

export const Route = createFileRoute('/tips/$token/')({
  beforeLoad: applyInitialTipLanguage,
  component: TipTokenRouteComponent,
})

function TipTokenRouteComponent() {
  const { token } = Route.useParams()
  return (
    <Suspense fallback={null}>
      {/* Another link is another person: nothing typed or loaded carries over */}
      <TipPage key={token} token={token} />
    </Suspense>
  )
}
