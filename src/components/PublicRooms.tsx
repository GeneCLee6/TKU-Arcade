import { lazy, memo, Suspense, useState } from 'react'
import styled, { keyframes } from 'styled-components'
import { getGameCard } from '../../shared/games/lobby.ts'
import type { RoomListing } from '../../shared/protocol.ts'
import { useT } from '../i18n/useT.ts'
import { gameTitle } from '../lib/gameTitle.ts'
import {
  ANY_ROOM,
  filterRooms,
  freeSeatsOf,
  randomRoom,
  type RoomFilter,
} from '../lib/publicRoomFilter.ts'
import { prefetchRoom } from '../lib/roomChunk.ts'
import { usePublicRooms } from '../lib/usePublicRooms.ts'
import { useNavigate } from '../lib/useRouter.ts'
import { clippedFill, displayType, monoType, slantClip } from '../styles/esports.ts'
import { color, fontSize, gameHue, space } from '../styles/tokens.ts'
import { Button } from './Button.tsx'
import { EmptyState } from './EmptyState.tsx'

// e1-t15: its own chunk, only once there is a room to filter
const PublicRoomFilters = lazy(() => import('./PublicRoomFilters.tsx'))

/** The home page's list of public rooms waiting for people (e1-t09) */
export function PublicRooms() {
  const t = useT()
  const navigate = useNavigate()
  const { rooms, failed, live } = usePublicRooms()
  // A game that is not on offer stays out even if someone made a room of it by hand
  const listed = (rooms ?? []).filter(({ gameId }) => getGameCard(gameId)?.meta.unlisted !== true)
  // e1-t15: which game, and room for how many of us
  const [filter, setFilter] = useState<RoomFilter>(ANY_ROOM)
  const shown = filterRooms(listed, filter)
  const filtering = filter.gameId !== null || filter.freeSeats > 1
  const most = Math.max(1, ...listed.map(freeSeatsOf))

  return (
    <section data-testid="public-rooms" data-live={live}>
      <Heading>
        <Live aria-hidden="true" />
        {t('lobby.publicRooms.heading')}
      </Heading>
      {listed.length > 0 && (
        <Suspense>
          <PublicRoomFilters
            filter={filter}
            onFilter={setFilter}
            most={most}
            onRandom={
              shown.length === 0
                ? null
                : () => {
                    // 2026-12-23 (docs/BOARD-PERF.md §23): once, while a room's code loads behind the
                    // lobby, as Join does
                    if (location.pathname.startsWith('/r/')) return
                    const room = randomRoom(shown)
                    if (!room) return
                    prefetchRoom()
                    navigate(`/r/${room.id}`)
                  }
            }
          />
        </Suspense>
      )}
      {shown.length > 0 && (
        <List>
          {shown.map((room) => (
            <RoomRow key={room.id} room={room} />
          ))}
        </List>
      )}
      {/* 2026-12-29 (owner: the site's look): a panel with its mark, not a grey line */}
      {failed ? (
        <EmptyState status icon="lost" message={t('lobby.publicRooms.failed')} />
      ) : (
        rooms !== null &&
        shown.length === 0 && (
          <EmptyState
            message={t(
              filtering && listed.length > 0
                ? 'lobby.publicRooms.noneMatch'
                : 'lobby.publicRooms.empty',
            )}
          />
        )
      )}
    </section>
  )
}

/**
 * One room (2026-12-04): its own memo, so a pushed change re-renders that room's row only. Compared
 * by what it shows, since a poll's answer brings new objects for the same rooms
 */
const RoomRow = memo(
  function RoomRow({ room }: { room: RoomListing }) {
    const t = useT()
    const navigate = useNavigate()
    return (
      <Row $hue={gameHue(room.gameId)}>
        <Facts>
          <RoomGame>{gameTitle(t, room.gameId)}</RoomGame>
          <Detail>
            {t('lobby.publicRooms.detail', {
              host: room.host,
              seated: room.seated,
              max: room.maxSeats,
            })}
          </Detail>
        </Facts>
        <Button
          $variant="secondary"
          aria-label={t('lobby.publicRooms.joinNamed', { host: room.host })}
          onClick={() => {
            // 2026-12-23 (docs/BOARD-PERF.md §20): once, while the room's code loads behind the lobby
            if (location.pathname === `/r/${room.id}`) return
            prefetchRoom()
            navigate(`/r/${room.id}`)
          }}
        >
          {t('lobby.publicRooms.join')}
        </Button>
      </Row>
    )
  },
  (a, b) =>
    a.room === b.room ||
    (a.room.id === b.room.id &&
      a.room.gameId === b.room.gameId &&
      a.room.host === b.room.host &&
      a.room.seated === b.room.seated &&
      a.room.maxSeats === b.room.maxSeats),
)

const Heading = styled.h2`
  display: flex;
  align-items: center;
  gap: ${space.md}px;
  margin: 0 0 ${space.md}px;
  ${displayType}
  font-size: ${fontSize.xl}px;
`

const blink = keyframes`
  50% {
    opacity: 0.25;
  }
`

// "Live": a glowing magenta dot
const Live = styled.span`
  flex: none;
  width: ${space.sm}px;
  height: ${space.sm}px;
  border-radius: 50%;
  background: ${color.magenta};
  box-shadow: 0 0 ${space.md}px ${color.magenta};
  animation: ${blink} 1.2s steps(2) infinite;
`

const List = styled.ul`
  display: grid;
  gap: ${space.sm}px;
  margin: 0;
  padding: 0;
  list-style: none;
`

// A slanted strip, its game's name in the game's hue
const Row = styled.li<{ $hue: string }>`
  --color-accent: ${(p) => p.$hue};
  ${clippedFill(slantClip(12), color.panel)}
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${space.md}px;
  padding: ${space.sm}px ${space.lg}px ${space.sm}px ${space.xl}px;
  transition: translate 0.2s;

  /* 2026-11-23: a bar in the game's hue down the slanted left edge; slides over on hover */
  &::after {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    z-index: -1;
    width: ${space.xl}px;
    background: ${color.accent};
    clip-path: ${slantClip(12)};
    pointer-events: none;
  }

  &:hover,
  &:focus-within {
    translate: ${space.xs}px 0;
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;

    &:hover,
    &:focus-within {
      translate: none;
    }
  }

  & > button {
    flex: none;
  }
`

const Facts = styled.div`
  min-width: 0;
  overflow-wrap: anywhere;
`

const RoomGame = styled.div`
  color: ${color.accent};
  ${displayType}
`

const Detail = styled.div`
  ${monoType}
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
  letter-spacing: 0;
`

