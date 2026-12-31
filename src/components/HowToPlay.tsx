import { lazy, Suspense, useState } from 'react'
import { withLaterStrings } from '../i18n/laterStrings.ts'
import { useT } from '../i18n/useT.ts'
import { gameTitle } from '../lib/gameTitle.ts'
import { hasRules, type RulesEdition } from '../lib/rulesList.ts'
import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'
import { ICONS } from './IconButton.tsx'
import { LoadingState } from './States.tsx'

// Most games are played without opening this: the room's first screen does not pay for it
const RulesText = lazy(() =>
  withLaterStrings(import('./RulesText.tsx')).then(({ RulesText }) => ({ default: RulesText })),
)

/**
 * The rules over the room, so that reading them never means leaving the game (e7-t07): the edition
 * the room plays, where a game has two (promotion's full edition, C7)
 */
export function HowToPlay({ gameId, edition = 'simple' }: { gameId: string; edition?: RulesEdition }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!hasRules(gameId, edition)) return null
  return (
    <>
      {/* 2026-12-29 (owner: the site's look): a button beside the room's others, with its mark */}
      <Button $variant="secondary" $size="sm" onClick={() => setOpen(true)}>
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
          <path d={ICONS.help} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" />
        </svg>
        {t('rules.howToPlay')}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('rules.pageTitle', { game: gameTitle(t, gameId) })}
      >
        {/* Under the dialog's own h2 */}
        {open && (
          <Suspense fallback={<LoadingState inline label={t('common.loading')} />}>
            <RulesText gameId={gameId} edition={edition} headingShift={1} />
          </Suspense>
        )}
      </Dialog>
    </>
  )
}
