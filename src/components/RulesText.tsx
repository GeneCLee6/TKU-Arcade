import { useT } from '../i18n/useT.ts'
import { useRulesDoc, type RulesEdition } from '../lib/rulesDoc.ts'
import { Markdown } from './Markdown.tsx'
import { LoadingState } from './States.tsx'

interface RulesTextProps {
  gameId: string
  edition?: RulesEdition
  headingShift?: number
}

export function RulesText({ gameId, edition, headingShift }: RulesTextProps) {
  const t = useT()
  const doc = useRulesDoc(gameId, edition)
  if (doc.status === 'loading') return <LoadingState inline label={t('common.loading')} />
  if (doc.status === 'failed') return <p role="alert">{t('rules.loadFailed')}</p>
  return <Markdown source={doc.text} headingShift={headingShift} />
}
