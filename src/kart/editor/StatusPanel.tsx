// e10-t07, 2026-11-23: the track check under the map. Ready to race, or every problem with the
// pieces it is on (a press selects the first), what to do about it and, where there is a single
// right answer, a button that does it (fixes.ts). Under it, the expert check's verdict: its lap time
// and each trouble spot by piece, numbered as on the map.
import styled from 'styled-components'
import type { Built, Problem } from '../../../shared/kart/editor/build.ts'
import { formatTime } from '../../../shared/kart/timeTrial.ts'
import { Button } from '../../components/Button.tsx'
import { displayType, monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import type { BotCheckResult } from './botCheck.ts'
import type { EditorT } from './editorTypes.ts'
import { fixFor } from './fixes.ts'

export type BotState =
  | { readonly state: 'running'; readonly percent: number }
  | { readonly state: 'done'; readonly result: BotCheckResult; readonly stale: boolean }
  | null

export function problemText(t: EditorT, problem: Problem): string {
  const text = t(`kart.editor.problem.${problem.code}`, problem.params)
  if (problem.pieces.length === 0) return text
  const pieces = problem.pieces.map((index) => index + 1).join(', ')
  return t(problem.pieces.length > 1 ? 'kart.editor.problemAt' : 'kart.editor.problemOne', {
    pieces,
    problem: text,
  })
}

export function StatusPanel({
  t,
  built,
  count,
  bot,
  onGoTo,
  onFix,
  onHideBot,
}: {
  t: EditorT
  built: Built
  count: number
  bot: BotState
  onGoTo: (piece: number) => void
  onFix: (problem: Problem) => void
  onHideBot: () => void
}) {
  const legal = built.problems.length === 0
  return (
    <Box data-testid="kart-editor-status" $ok={legal} data-tour="status">
      {legal ? (
        <Ok data-testid="kart-editor-ok">
          {t('kart.editor.ok', { length: Math.round(built.length), count })}
        </Ok>
      ) : (
        <>
          <Head>{t('kart.editor.problems')}</Head>
          <Problems data-testid="kart-editor-problems">
            {built.problems.map((problem, index) => {
              const fix = fixFor(problem)
              return (
                <li key={index} data-testid="kart-editor-problem" data-code={problem.code}>
                  {problem.pieces.length > 0 ? (
                    <LinkButton type="button" onClick={() => onGoTo(problem.pieces[0]!)}>
                      {problemText(t, problem)}
                    </LinkButton>
                  ) : (
                    <span>{problemText(t, problem)}</span>
                  )}
                  <Advice>
                    <span>{t(fix.advice, fix.params)}</span>
                    {fix.apply && (
                      <Button
                        $size="sm"
                        $variant="secondary"
                        onClick={() => onFix(problem)}
                        aria-label={t('kart.editor.fixNamed', { problem: problemText(t, problem) })}
                        data-testid="kart-editor-fix"
                      >
                        {t('kart.editor.fixIt')}
                      </Button>
                    )}
                  </Advice>
                </li>
              )
            })}
          </Problems>
        </>
      )}
      {bot && (
        <Bot data-testid="kart-editor-bot-result" role="status">
          {bot.state === 'running' ? (
            <span>{t('kart.editor.bot.running', { percent: bot.percent })}</span>
          ) : (
            <>
              <BotHead>
                <span>
                  {bot.result.finished
                    ? t(bot.result.issues.length === 0 ? 'kart.editor.bot.ok' : 'kart.editor.bot.trouble', {
                        time: formatTime(bot.result.seconds ?? 0),
                      })
                    : t('kart.editor.bot.dnf')}
                </span>
                <Button $size="sm" $variant="ghost" onClick={onHideBot}>
                  {t('kart.editor.bot.hide')}
                </Button>
              </BotHead>
              {bot.stale && <Stale>{t('kart.editor.bot.stale')}</Stale>}
              {bot.result.issues.length > 0 && (
                <Issues>
                  {bot.result.issues.map((issue, index) => (
                    <li key={index} data-testid="kart-editor-bot-issue" data-kind={issue.kind}>
                      <Mark>{index + 1}</Mark>
                      {issue.piece >= 0 ? (
                        <LinkButton type="button" onClick={() => onGoTo(issue.piece)}>
                          {t(`kart.editor.bot.${issue.kind}`, { n: issue.piece + 1 })}
                        </LinkButton>
                      ) : (
                        t(`kart.editor.bot.${issue.kind}`, { n: '?' })
                      )}
                    </li>
                  ))}
                </Issues>
              )}
            </>
          )}
        </Bot>
      )}
    </Box>
  )
}

const Box = styled.div<{ $ok: boolean }>`
  display: grid;
  gap: ${space.xs}px;
  max-height: 34dvh;
  padding: ${space.sm}px ${space.md}px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-left: 4px solid ${({ $ok }) => ($ok ? color.success : color.danger)};
  background: ${color.surface};
  font-size: ${fontSize.sm}px;
`

const Ok = styled.p`
  margin: 0;
  ${displayType}
  font-size: ${fontSize.md}px;
`

const Head = styled.p`
  margin: 0;
  font-weight: 700;
`

const Problems = styled.ul`
  display: grid;
  gap: ${space.xs}px;
  margin: 0;
  padding-left: ${space.lg}px;
`

const Advice = styled.span`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.xs}px ${space.sm}px;
  margin-top: 2px;
  color: ${color.muted};
`

const LinkButton = styled.button`
  padding: 0;
  color: inherit;
  background: none;
  border: none;
  font: inherit;
  text-align: left;
  text-decoration: underline;
  cursor: pointer;
`

const Bot = styled.div`
  display: grid;
  gap: ${space.xs}px;
  padding-top: ${space.xs}px;
  border-top: 1px solid ${color.line};
`

const BotHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${space.sm}px;
`

const Stale = styled.p`
  margin: 0;
  color: ${color.warning};
`

const Issues = styled.ol`
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: flex;
    align-items: center;
    gap: ${space.sm}px;
  }
`

const Mark = styled.span`
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: ${color.onAccent};
  background: ${color.warning};
  ${monoType}
  font-size: ${fontSize.sm}px;
`
