import { useEffect, useState } from 'react'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import { formatDateTime } from '../quotes/dates'
import { createBackup, deleteBackup, downloadBackup, listBackups, type Backup } from './api'
import { saveFromUrl } from './saveFromUrl'

const buttonClass = 'rounded-md border border-slad px-3 py-1 text-sm hover:bg-bez disabled:opacity-60'
const dangerButton = 'rounded-md border border-blad px-3 py-1 text-sm text-blad hover:bg-bez disabled:opacity-60'
const number = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 })

function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${number.format(bytes / (1024 * 1024))} MB`
  if (bytes >= 1024) return `${number.format(bytes / 1024)} KB`
  return `${bytes} B`
}

export default function BackupsPage() {
  const [backups, setBackups] = useState<Backup[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)

  useEffect(() => {
    listBackups().then(setBackups, (e: Error) => setError(e.message))
  }, [])

  async function create() {
    setCreating(true)
    setError(null)
    try {
      const { backup, url } = await createBackup()
      setBackups((list) => [backup, ...(list ?? [])])
      saveFromUrl(url)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setCreating(false)
    }
  }

  async function download(id: string) {
    setError(null)
    try {
      saveFromUrl(await downloadBackup(id))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function askDelete(backup: Backup) {
    setConfirmation({
      title: 'Usunąć kopię?',
      message: `Aby usunąć kopię z ${formatDateTime(backup.created_at)}, wpisz`,
      warning: 'Tej operacji nie można cofnąć.',
      danger: true,
      word: 'Usuń',
      onConfirm: async () => {
        setError(null)
        try {
          await deleteBackup(backup.id)
          setBackups((list) => list && list.filter((b) => b.id !== backup.id))
        } catch (e) {
          setError((e as Error).message)
        }
      },
    })
  }

  return (
    <section>
      <h1 className="mb-2 font-serif text-2xl font-bold">Kopia zapasowa</h1>
      <p className="mb-4 text-sm text-drewno-jasne">Kopia zawiera wszystkie dane aplikacji bez haseł kont. Przechowujemy 30 ostatnich kopii.</p>
      <button type="button" onClick={create} disabled={creating} className={`${buttonClass} mb-4`}>
        {creating ? 'Tworzenie kopii…' : 'Utwórz kopię'}
      </button>
      {error && (
        <p role="alert" className="mb-3 text-sm text-blad">
          {error}
        </p>
      )}
      {backups && backups.length === 0 && <p className="text-drewno-jasne">Brak kopii zapasowych.</p>}
      {backups && backups.length > 0 && (
        <table className="w-full max-w-3xl text-left text-sm">
          <thead>
            <tr className="border-b border-slad">
              <th className="py-2 pr-4">Data</th>
              <th className="py-2 pr-4">Utworzył</th>
              <th className="py-2 pr-4">Rozmiar</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {backups.map((b) => (
              <tr key={b.id} className="border-b border-slad/50">
                <td className="py-2 pr-4">{formatDateTime(b.created_at)}</td>
                <td className="py-2 pr-4">{b.created_by_email ?? '—'}</td>
                <td className="py-2 pr-4">{formatSize(b.size_bytes)}</td>
                <td className="flex justify-end gap-2 py-2">
                  <button type="button" onClick={() => download(b.id)} className={buttonClass}>
                    Pobierz
                  </button>
                  <button type="button" onClick={() => askDelete(b)} className={dangerButton}>
                    Usuń
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
