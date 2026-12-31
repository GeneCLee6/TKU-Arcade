import styled from 'styled-components'
import { ProblemLink } from '../components/problemActions.ts'
import { ProblemState } from '../components/States.tsx'
import { TopBar } from '../components/TopBar.tsx'
import { useT } from '../i18n/useT.ts'
import { space } from '../styles/tokens.ts'

/** Any path that is no page of ours (the Worker answers them all with the app) */
export function NotFoundPage() {
  const t = useT()
  return (
    <>
      <TopBar />
      {/* 2026-12-29 (owner: the site's look): a panel, and the way back as a button. 2026-12-31
          [prototype]: the console's panel and its thick button, at every size */}
      <Main>
        <ProblemState
          icon="lost"
          title={t('notFound.title')}
          message={t('notFound.hint')}
          actions={
            <ProblemLink to="/" $primary>
              <span>{t('notFound.home')}</span>
            </ProblemLink>
          }
        />
      </Main>
    </>
  )
}

const Main = styled.main`
  padding: 0 ${space.lg}px;
`
