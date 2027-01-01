// 2027-01-01: the replay's step on a wide screen, the console's "◀ value ▶" row in place of the
// slider (ReplayPage.tsx). Its own chunk: see there
import styled from 'styled-components'
import { ValueRow } from '../components/console/ValueRow.tsx'
import { color, space } from '../styles/tokens.ts'

const ReplayStepRow = styled(ValueRow)`
  --hue: ${color.accent};
  flex: 0 1 360px;
  margin-left: ${space.md}px;
`

export default ReplayStepRow
