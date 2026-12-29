import styled from 'styled-components'
import { BackButton } from '../components/ButtonLink.tsx'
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
      {/* 2026-12-29 (owner: the site's look): a panel, and the way back as a button */}
      <Main>
        <ProblemState
          icon="lost"
          title={t('notFound.title')}
          message={t('notFound.hint')}
          actions={<BackButton to="/">{t('notFound.home')}</BackButton>}
        />
      </Main>
    </>
  )
}

const Main = styled.main`
  padding: 0 ${space.lg}px;
`
