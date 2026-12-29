import { useContext, useEffect, useState } from 'react'
import { useT } from '../i18n/useT.ts'
import { clearAccountFailure, signInHref, signOut, useAccount } from '../lib/account.ts'
import { useLocation } from '../lib/useRouter.ts'
import { Button } from './Button.tsx'
import { ButtonAnchor } from './ButtonLink.tsx'
import { ToastContext } from './useToast.ts'

/**
 * The sign-in link or the sign-out button (e1-t13): signed in, beside the name in the lobby;
 * signed out, at the foot of the lobby and on a room's nickname step. Nothing until the Worker
 * answers, and nothing at all while sign-in is not configured
 */
export function AccountControl() {
  const t = useT()
  // The top bar is also on pages without a toast provider (the rules page): nothing is said there
  const toast = useContext(ToastContext)
  const state = useAccount()
  const { pathname, search } = useLocation()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // Kept for a page that can say it, if this one cannot
    if (!state?.failed || !toast) return
    toast(t('account.failed'), { tone: 'danger' })
    clearAccountFailure()
  }, [state, toast, t])

  if (!state?.configured) return null
  if (state.account === null)
    return (
      <ButtonAnchor href={signInHref(pathname + search)} $variant="secondary" $size="sm">
        {t('account.signIn')}
      </ButtonAnchor>
    )
  const handleSignOut = async () => {
    setBusy(true)
    const done = await signOut()
    setBusy(false)
    if (!done) toast?.(t('account.signOutFailed'), { tone: 'danger' })
  }
  return (
    <Button $variant="ghost" $size="sm" disabled={busy} onClick={() => void handleSignOut()}>
      {t('account.signOut')}
    </Button>
  )
}

