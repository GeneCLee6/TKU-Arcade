import { useT } from '../i18n/useT.ts'
import { Dialog } from './Dialog.tsx'
import { NicknameForm } from './NicknameForm.tsx'

/**
 * The lobby's nickname dialog (asked before a first room, or to change the name). 2026-12-23
 * (docs/BOARD-PERF.md §24): a small chunk of its own, fetched when the lobby is idle, so that the
 * dialog and the form stay out of the lobby's first load
 */
export default function NicknameDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean
  onClose(): void
  onSubmit(name: string): void
}) {
  const t = useT()
  return (
    <Dialog open={open} onClose={onClose} title={t('nickname.dialogTitle')}>
      <NicknameForm onSubmit={onSubmit} />
    </Dialog>
  )
}
