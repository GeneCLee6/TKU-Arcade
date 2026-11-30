// 2026-11-23: a track's little map (thumbnail.ts): the road as one stroke on the grass, the start
// line across it. For lists, the share card and an import's preview.
import { memo } from 'react'
import styled from 'styled-components'
import { kartEditor } from '../../styles/kartTokens.ts'
import type { Thumbnail } from './thumbnail.ts'

export const TrackThumb = memo(function TrackThumb({
  thumb,
  label,
  size = 96,
  testId,
}: {
  thumb: Thumbnail
  label: string
  size?: number
  testId?: string
}) {
  const [ax, az, bx, bz] = thumb.start
  return (
    <Svg
      viewBox={thumb.viewBox}
      role="img"
      aria-label={label}
      $size={size}
      data-testid={testId}
    >
      <path
        d={thumb.d}
        fill="none"
        stroke={kartEditor.road}
        strokeWidth={thumb.width}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <line x1={ax} y1={az} x2={bx} y2={bz} stroke={kartEditor.finish} strokeWidth={thumb.width / 4} />
    </Svg>
  )
})

const Svg = styled.svg<{ $size: number }>`
  display: block;
  flex: none;
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  background: ${kartEditor.ground};
`
