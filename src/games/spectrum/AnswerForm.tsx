import { useEffect, useId, useState, type FormEvent } from 'react'
import styled from 'styled-components'
import {
  answerProblem,
  MAX_ANSWER_LENGTH,
  normaliseAnswer,
} from '../../../shared/games/spectrum/answer.ts'
import { Button } from '../../components/Button.tsx'
import { FieldError, FieldLabel, TextInput } from '../../components/Field.tsx'
import { useT } from '../../i18n/useT.ts'
import { monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { TableSection as Section } from '../../components/table/tableKit.ts'

/** 2026-12-23: if the room never answers, the button comes back after this (as the other screens') */
export const ANSWER_WAIT_MS = 4000

interface AnswerFormProps {
  /** What the room has from you so far: null until it has an answer */
  sent: string | null
  /** 2026-12-23: the room's `unsent` (RoomParts): moves when a tap was given up on a reconnect */
  unsent?: number
  onSend(text: string): void
}

/**
 * Your answer, which you may change until everyone's are in. The room decides what it accepts and
 * says why it refuses (a toast in your language); while you type, the same check warns you first.
 */
export function AnswerForm({ sent, unsent = 0, onSend }: AnswerFormProps) {
  const t = useT()
  const id = useId()
  const [draft, setDraft] = useState(sent ?? '')
  const text = normaliseAnswer(draft)
  // Empty is no warning while nothing is typed: the button simply waits
  const problem = text === '' ? null : answerProblem(text)
  const unchanged = text === '' || text === sent
  const count = [...text].length
  // 2026-12-22: sent once until the room's answer (`sent` changes): the last answer in ends the
  // phase, and a second press of it would only be refused, with a red toast. Typing again lets it go,
  // in case the room refused this one. 2026-12-23: and no longer than ANSWER_WAIT_MS, nor past the
  // answer given up on a reconnect (`unsent`): `sent` would not change then, and the button stayed grey
  const [askedOver, setAskedOver] = useState<{ sent: string | null; unsent: number } | null>(null)
  if (askedOver !== null && (askedOver.sent !== sent || askedOver.unsent !== unsent)) setAskedOver(null)
  const asked = askedOver !== null
  useEffect(() => {
    if (!asked) return undefined
    const timer = setTimeout(() => setAskedOver(null), ANSWER_WAIT_MS)
    return () => clearTimeout(timer)
  }, [asked])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (unchanged || asked) return
    setAskedOver({ sent, unsent })
    onSend(draft)
  }

  return (
    <Panel aria-labelledby={`${id}-label`}>
      <Form onSubmit={submit}>
        <FieldLabel id={`${id}-label`} htmlFor={`${id}-input`}>
          {t('games.spectrum.ui.answerLabel')}
        </FieldLabel>
        <BigInput
          id={`${id}-input`}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
            setAskedOver(null)
          }}
          placeholder={t('games.spectrum.ui.answerPlaceholder')}
          autoComplete="off"
          enterKeyHint="send"
          aria-invalid={problem !== null}
          aria-describedby={`${id}-hint ${id}-problem`}
        />
        <HintRow>
          <span id={`${id}-hint`}>{t('games.spectrum.ui.answerHint', { max: MAX_ANSWER_LENGTH })}</span>
          <Count $over={count > MAX_ANSWER_LENGTH} aria-hidden="true">
            {t('games.spectrum.ui.charCount', { count, max: MAX_ANSWER_LENGTH })}
          </Count>
        </HintRow>
        <FieldError id={`${id}-problem`} role="alert">
          {problem !== null && t(problem, { max: MAX_ANSWER_LENGTH })}
        </FieldError>
        <Button type="submit" disabled={unchanged || asked}>
          {t(sent === null ? 'games.spectrum.ui.send' : 'games.spectrum.ui.change')}
        </Button>
        {sent !== null && (
          <Sent role="status">{t('games.spectrum.ui.sent', { text: sent })}</Sent>
        )}
      </Form>
    </Panel>
  )
}

const Panel = styled(Section)`
  align-content: start;
`

const Form = styled.form`
  display: grid;
  gap: ${space.sm}px;
`

const BigInput = styled(TextInput)`
  min-height: 56px;
  font-size: ${fontSize.xl}px;
  font-weight: 700;
`

const HintRow = styled.div`
  display: flex;
  justify-content: space-between;
  gap: ${space.sm}px;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Count = styled.span<{ $over: boolean }>`
  ${monoType}
  flex: none;
  color: ${(p) => (p.$over ? color.danger : color.muted)};
`

const Sent = styled.p`
  margin: 0;
  color: ${color.success};
  font-size: ${fontSize.sm}px;
  overflow-wrap: anywhere;
`
