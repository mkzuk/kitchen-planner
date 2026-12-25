import { Fragment, useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { useGrants } from '../../permissions/grants'
import type { PermissionKey } from '../../permissions/catalog'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import CarpenterOverrides from '../settings/CarpenterOverrides'
import { getRoleDefaults, listOverrideCounts } from '../settings/permissionsApi'
import { createAccount, deleteAccount, listAccounts, setAccountActive, setAccountPassword, setAccountSuperuser, type Account, type AccountRole } from './api'
import { generatePassword } from './password'

const COPY: Record<AccountRole, { title: string; add: string }> = {
  admin: { title: 'Managerowie', add: 'Dodaj managera' },
  stolarz: { title: 'Stolarze', add: 'Dodaj stolarza' },
}

const MIN_PASSWORD = 8
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DIM = 'text-drewno-jasne opacity-70'
const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const primaryButton = `${buttonClass} bg-akcent text-na-akcencie hover:brightness-110 disabled:opacity-60`
const secondaryButton = `${buttonClass} border border-slad hover:bg-bez`

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' })
const byActiveThenEmail = (a: Account, b: Account) =>
  Number(b.is_active) - Number(a.is_active) || a.email.localeCompare(b.email, 'pl')

function PasswordField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm text-drewno-jasne">{label}</label>
      <div className="flex gap-2">
        <input id={id} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="new-password" className={`${inputClass} font-mono`} />
        <button type="button" onClick={() => onChange(generatePassword())} className={secondaryButton}>Wygeneruj</button>
      </div>
    </div>
  )
}

function CreateForm({ role, onCreated, onCancel }: { role: AccountRole; onCreated: () => void; onCancel: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = email.trim()
    if (!EMAIL_PATTERN.test(trimmed)) return setError('Podaj poprawny e-mail')
    if (password.length < MIN_PASSWORD) return setError('Hasło musi mieć co najmniej 8 znaków')
    setSaving(true)
    setError(null)
    try {
      await createAccount(role, trimmed, password)
      onCreated()
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mb-6 flex max-w-xl flex-col gap-4 rounded-xl bg-bez-jasny p-4 shadow-sm">
      <div>
        <label htmlFor="account-email" className="mb-1 block text-sm text-drewno-jasne">E-mail</label>
        <input id="account-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
      </div>
      <PasswordField id="account-password" label="Hasło startowe" value={password} onChange={setPassword} />
      {error && <p role="alert" className="text-sm text-blad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className={primaryButton}>Zapisz</button>
        <button type="button" onClick={onCancel} className={secondaryButton}>Anuluj</button>
      </div>
    </form>
  )
}

function PasswordDialog({ account, onDone, onClose }: { account: Account; onDone: () => void; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const titleId = useId()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (password.length < MIN_PASSWORD) return setError('Hasło musi mieć co najmniej 8 znaków')
    setSaving(true)
    try {
      await setAccountPassword(account.id, password)
      onDone()
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-md flex-col gap-4 rounded-xl bg-bez-jasny p-6 shadow-lg"
      >
        <h2 id={titleId} className="font-serif text-xl font-bold">{`Nowe hasło dla ${account.email}`}</h2>
        <PasswordField id="new-account-password" label="Nowe hasło" value={password} onChange={setPassword} />
        {error && <p role="alert" className="text-sm text-blad">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButton}>Anuluj</button>
          <button type="submit" disabled={saving} className={primaryButton}>Ustaw hasło</button>
        </div>
      </form>
    </div>
  )
}

export default function UsersPage({ role }: { role: AccountRole }) {
  const { state } = useAuth()
  const { superuser: viewerIsSuperuser } = useGrants()
  const myEmail = state.status === 'signedIn' ? state.email.toLowerCase() : ''
  const [items, setItems] = useState<Account[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [hideInactive, setHideInactive] = useState(false)
  const [creating, setCreating] = useState(false)
  const [passwordFor, setPasswordFor] = useState<Account | null>(null)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [defaults, setDefaults] = useState<Record<PermissionKey, boolean> | null>(null)
  const [overrideCounts, setOverrideCounts] = useState<Record<string, number>>({})
  const [expanded, setExpanded] = useState<string | null>(null)
  const showPermissions = role === 'stolarz'
  const showSuperuser = role === 'admin' && viewerIsSuperuser

  const reload = useCallback(() => {
    listAccounts(role).then(
      (rows) => {
        setItems(rows)
        setLoadError(null)
      },
      (e: Error) => setLoadError(e.message),
    )
  }, [role])

  useEffect(reload, [reload])

  useEffect(() => {
    if (!showPermissions) return
    getRoleDefaults().then(setDefaults, () => setDefaults(null))
    listOverrideCounts().then(setOverrideCounts, () => setOverrideCounts({}))
  }, [showPermissions])

  const visible = useMemo(
    () => (items ?? []).filter((a) => !hideInactive || a.is_active).sort(byActiveThenEmail),
    [items, hideInactive],
  )

  async function run(action: () => Promise<unknown>, success?: string) {
    setNotice(null)
    try {
      await action()
      if (success) setNotice({ kind: 'ok', text: success })
      reload()
    } catch (e) {
      setNotice({ kind: 'error', text: (e as Error).message })
    }
  }

  function deactivate(a: Account) {
    setConfirmation({
      title: 'Deaktywować konto?',
      message: `Aby deaktywować „${a.email}”, wpisz`,
      warning: 'Konto nie będzie mogło się zalogować. Jego dane zostają, a konto można później aktywować.',
      word: 'Deaktywuj',
      onConfirm: () => run(() => setAccountActive(a.id, false)),
    })
  }

  function remove(a: Account) {
    setConfirmation({
      title: 'Przenieść do kosza?',
      message: `Aby przenieść „${a.email}” do kosza, wpisz`,
      warning: 'Konto nie będzie mogło się zalogować. Można je przywrócić w koszu.',
      danger: false,
      word: 'Usuń',
      onConfirm: () => run(() => deleteAccount(a.id)),
    })
  }

  function toggleSuperuser(a: Account) {
    const grant = !a.is_superuser
    setConfirmation({
      title: grant ? 'Nadać superużytkownika?' : 'Odebrać superużytkownika?',
      message: `Aby ${grant ? 'nadać' : 'odebrać'} rolę superużytkownika dla „${a.email}”, wpisz`,
      danger: false,
      word: grant ? 'Nadaj' : 'Odbierz',
      onConfirm: () => run(() => setAccountSuperuser(a.id, grant)),
    })
  }

  const copy = COPY[role]

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto font-serif text-2xl font-bold">{copy.title}</h1>
        <button onClick={() => setCreating(true)} disabled={creating} className={primaryButton}>{copy.add}</button>
      </div>
      {creating && (
        <CreateForm
          role={role}
          onCancel={() => setCreating(false)}
          onCreated={() => {
            setCreating(false)
            setNotice({ kind: 'ok', text: 'Konto utworzone. Przekaż hasło osobiście.' })
            reload()
          }}
        />
      )}
      <label className="mb-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={hideInactive} onChange={(e) => setHideInactive(e.target.checked)} />
        Ukryj deaktywowane
      </label>
      {notice && (
        <p role={notice.kind === 'error' ? 'alert' : 'status'} className={`mb-3 text-sm ${notice.kind === 'error' ? 'text-blad' : 'text-drewno-jasne'}`}>
          {notice.text}
        </p>
      )}
      {loadError ? (
        <p className="text-blad">{loadError}</p>
      ) : items === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-bez-jasny shadow-sm">
          <table className="block w-full text-left md:table">
            <thead className="hidden border-b border-slad text-sm text-drewno-jasne md:table-header-group">
              <tr>
                <th className="p-3 font-normal">E-mail</th>
                <th className="p-3 font-normal">Status</th>
                <th className="p-3 font-normal">Utworzono</th>
                {showPermissions && <th className="p-3 font-normal">Uprawnienia</th>}
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {visible.map((a) => {
                const isMe = a.email.toLowerCase() === myEmail
                const dim = a.is_active ? '' : DIM
                const exceptions = overrideCounts[a.id] ?? 0
                const isExpanded = expanded === a.id
                return (
                  <Fragment key={a.id}>
                    <tr data-inactive={!a.is_active} className="flex flex-wrap items-center gap-x-4 border-b border-slad/50 p-3 last:border-0 md:table-row md:p-0">
                      <td className={`w-full break-all md:w-auto md:p-3 md:break-normal ${dim}`}>
                        {a.email} {isMe && <span className="text-sm text-drewno-jasne">(Ty)</span>}
                        {showSuperuser && a.is_superuser && (
                          <span className="ml-2 rounded-md bg-bez px-2 py-0.5 text-xs text-drewno-jasne">Superużytkownik</span>
                        )}
                      </td>
                      <td className={`text-sm md:p-3 ${dim}`}>{a.is_active ? 'Aktywne' : 'Deaktywowane'}</td>
                      <td className={`text-sm tabular-nums md:p-3 ${dim}`}>{formatDate(a.created_at)}</td>
                      {showPermissions && (
                        <td className={`text-sm md:p-3 ${dim}`}>{exceptions ? `Wyjątki: ${exceptions}` : 'Jak rola'}</td>
                      )}
                      <td className="w-full pt-2 md:w-auto md:p-3">
                        {!isMe && (
                          <div className="flex flex-wrap gap-2 md:justify-end 2xl:flex-nowrap 2xl:whitespace-nowrap">
                            {showPermissions && defaults && (
                              <button
                                onClick={() => setExpanded(isExpanded ? null : a.id)}
                                aria-expanded={isExpanded}
                                className={`${secondaryButton} ${isExpanded ? 'bg-bez' : ''}`}
                              >
                                {isExpanded ? 'Ukryj uprawnienia' : 'Uprawnienia'}
                              </button>
                            )}
                            {showSuperuser && (
                              <button onClick={() => toggleSuperuser(a)} className={secondaryButton}>
                                {a.is_superuser ? 'Odbierz superużytkownika' : 'Nadaj superużytkownika'}
                              </button>
                            )}
                            <button onClick={() => setPasswordFor(a)} className={secondaryButton}>Ustaw nowe hasło</button>
                            {a.is_active ? (
                              <button onClick={() => deactivate(a)} className={secondaryButton}>Deaktywuj</button>
                            ) : (
                              <button onClick={() => run(() => setAccountActive(a.id, true))} className={secondaryButton}>Aktywuj</button>
                            )}
                            <button onClick={() => remove(a)} className={secondaryButton}>Usuń</button>
                          </div>
                        )}
                      </td>
                    </tr>
                    {isExpanded && defaults && (
                      <tr className="block border-b border-slad/50 md:table-row">
                        <td colSpan={5} className="block bg-bez/40 p-2 md:table-cell md:p-3">
                          <CarpenterOverrides
                            userId={a.id}
                            label={`Uprawnienia: ${a.email}`}
                            defaults={defaults}
                            onChange={(o) => setOverrideCounts((c) => ({ ...c, [a.id]: Object.keys(o).length }))}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
              {visible.length === 0 && (
                <tr className="block md:table-row">
                  <td colSpan={showPermissions ? 5 : 4} className="block p-6 text-center text-drewno-jasne md:table-cell">Brak kont</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {passwordFor && (
        <PasswordDialog
          account={passwordFor}
          onClose={() => setPasswordFor(null)}
          onDone={() => {
            setPasswordFor(null)
            setNotice({ kind: 'ok', text: 'Hasło zmienione. Przekaż je osobiście.' })
          }}
        />
      )}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
