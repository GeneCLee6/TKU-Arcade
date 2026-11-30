// 2026-11-23: what the editor's parts share: the t() they are handed (the kart's keys, the editor's
// own among them, registered by EditorPage's chunk).
import type { KartMessageKey } from '../../../shared/kart/i18n.ts'
import type { MessageParams } from '../../i18n/t.ts'

export type EditorT = (key: KartMessageKey, params?: MessageParams) => string
