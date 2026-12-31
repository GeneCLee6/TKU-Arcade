// 2026-12-31 [prototype]: a problem's ways on (States.tsx's ProblemState) as the console's thick
// buttons, for a page in a chunk of its own (the missing page). Not in States.tsx, which the entry loads
import styled from 'styled-components'
import { Link } from '../lib/router.tsx'
import { thick } from './console/slab.ts'

export const ProblemLink = styled(Link)<{ $primary?: boolean }>`
  ${thick}
`
