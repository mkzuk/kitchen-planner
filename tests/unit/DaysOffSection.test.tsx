import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  loadDaysOff: vi.fn(),
  addDaysOff: vi.fn(),
  deleteDaysOff: vi.fn(),
  shiftProductionsForDaysOff: vi.fn(),
  countShiftForDaysOff: vi.fn(),
  countUnshiftForDaysOff: vi.fn(),
  unshiftProductionsForDaysOff: vi.fn(),
  renameDaysOff: vi.fn(),
}))
vi.mock('../../src/admin/production/api', () => api)
const permissions = vi.hoisted(() => ({ fetchMyPermissions: vi.fn(), fetchEnabledModules: vi.fn() }))
vi.mock('../../src/permissions/api', () => permissions)

const { default: DaysOffSection } = await import('../../src/admin/production/DaysOffSection')
const { setDaysOff } = await import('../../src/admin/production/model/workdays')
const { GrantsProvider } = await import('../../src/permissions/GrantsProvider')

let stored: { date: string; name: string }[]

const renderSection = (admin = true) =>
  render(
    <GrantsProvider admin={admin} email="u@x.pl">
      <DaysOffSection />
    </GrantsProvider>,
  )

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-10T10:00:00'), toFake: ['Date'] })
  vi.clearAllMocks()
  stored = [
    { date: '2026-12-31', name: 'Sylwester' },
    { date: '2026-11-02', name: 'Zaduszki' },
  ]
  permissions.fetchMyPermissions.mockResolvedValue(['settings.view'])
  permissions.fetchEnabledModules.mockResolvedValue(['production'])
  api.loadDaysOff.mockImplementation(async () => {
    const list = [...stored].sort((a, b) => a.date.localeCompare(b.date))
    setDaysOff(list)
    return list
  })
  api.addDaysOff.mockImplementation(async (days: { date: string; name: string }[]) => void stored.push(...days))
  api.deleteDaysOff.mockImplementation(async (dates: string[]) => void (stored = stored.filter((d) => !dates.includes(d.date))))
  api.shiftProductionsForDaysOff.mockResolvedValue({ moved: 3, failed: 0 })
  api.countShiftForDaysOff.mockResolvedValue(3)
  api.countUnshiftForDaysOff.mockResolvedValue(3)
  api.unshiftProductionsForDaysOff.mockResolvedValue({ moved: 3, failed: 0 })
  api.renameDaysOff.mockImplementation(async (dates: string[], name: string) => void (stored = stored.map((d) => (dates.includes(d.date) ? { date: d.date, name } : d))))
})

afterEach(() => {
  vi.useRealTimers()
  setDaysOff([])
})

const urlop = ['2026-11-20', '2026-11-23', '2026-11-24'].map((date) => ({ date, name: 'Urlop' }))

const rows = () => within(screen.getByRole('list')).getAllByRole('listitem')

test('days off are listed by date with past ones dimmed', async () => {
  renderSection()
  await screen.findByText('Zaduszki')
  expect(rows().map((r) => r.textContent)).toEqual(['02.11.2026ZaduszkiZmień nazwęUsuń', '31.12.2026SylwesterZmień nazwęUsuń'])
  expect(rows()[0]).toHaveAttribute('data-past')
  expect(rows()[1]).not.toHaveAttribute('data-past')
})

const fillForm = async (date: string, name: string, to = '') => {
  await screen.findByText('Zaduszki')
  await userEvent.type(screen.getByLabelText('Od'), date)
  if (to) await userEvent.type(screen.getByLabelText('Do'), to)
  await userEvent.type(screen.getByLabelText('Nazwa'), name)
  await userEvent.click(screen.getByRole('button', { name: to && to !== date ? 'Dodaj dni wolne' : 'Dodaj dzień wolny' }))
}

test('adding a day off is confirmed with the number of realizations to move, then moves them', async () => {
  renderSection()
  await fillForm('2026-11-20', '  Inwentaryzacja ')
  expect(api.countShiftForDaysOff).toHaveBeenCalledWith(['2026-11-20'])
  const dialog = await screen.findByRole('dialog', { name: 'Dodać dzień wolny 20.11.2026 (Inwentaryzacja)?' })
  expect(dialog).toHaveTextContent('Przesunie to 3 realizacje o jeden dzień roboczy. Przy usuwaniu dnia możesz przesunąć realizacje z powrotem o ten dzień.')
  expect(dialog).not.toHaveTextContent('Data jest w przeszłości.')
  expect(api.addDaysOff).not.toHaveBeenCalled()

  await userEvent.click(within(dialog).getByRole('button', { name: 'Dodaj i przesuń' }))
  expect(api.addDaysOff).toHaveBeenCalledWith([{ date: '2026-11-20', name: 'Inwentaryzacja' }])
  expect(api.shiftProductionsForDaysOff).toHaveBeenCalledWith(['2026-11-20'])
  expect(await screen.findByRole('status')).toHaveTextContent('Przesunięto 3 realizacje.')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(rows().map((r) => r.textContent?.slice(0, 10))).toEqual(['02.11.2026', '20.11.2026', '31.12.2026'])
})

test('cancelling the confirmation adds nothing', async () => {
  renderSection()
  await fillForm('2026-11-20', 'Urlop')
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Anuluj' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.addDaysOff).not.toHaveBeenCalled()
  expect(api.shiftProductionsForDaysOff).not.toHaveBeenCalled()
})

test('the confirmation warns about a past date and says when nothing moves', async () => {
  api.countShiftForDaysOff.mockResolvedValue(0)
  renderSection()
  await fillForm('2026-11-03', 'Zaległy urlop')
  const dialog = await screen.findByRole('dialog', { name: 'Dodać dzień wolny 03.11.2026 (Zaległy urlop)?' })
  expect(dialog).toHaveTextContent('Żadna realizacja nie zostanie przesunięta.')
  expect(dialog).toHaveTextContent('Data jest w przeszłości.')
})

test('a realization that could not be moved is reported', async () => {
  api.shiftProductionsForDaysOff.mockResolvedValue({ moved: 5, failed: 1 })
  renderSection()
  await fillForm('2026-11-20', 'Urlop')
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Dodaj i przesuń' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Przesunięto 5 realizacji. Nie udało się przesunąć 1 realizacji — popraw je w harmonogramie.')
})

test('renaming a day off keeps the realizations in place', async () => {
  renderSection()
  await screen.findByText('Sylwester')
  await userEvent.click(screen.getByRole('button', { name: 'Zmień nazwę 31.12.2026' }))
  const input = screen.getByLabelText('Nazwa 31.12.2026')
  await userEvent.clear(input)
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Podaj nazwę (od 1 do 60 znaków).')
  await userEvent.type(input, ' Sylwester firmowy ')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))

  expect(api.renameDaysOff).toHaveBeenCalledWith(['2026-12-31'], 'Sylwester firmowy')
  expect(await screen.findByText('Sylwester firmowy')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Zmieniono nazwę. Terminy realizacji bez zmian.')
  expect(screen.queryByLabelText('Nazwa 31.12.2026')).toBeNull()
  expect(api.shiftProductionsForDaysOff).not.toHaveBeenCalled()
  expect(api.countShiftForDaysOff).not.toHaveBeenCalled()
})

test('the date and the name are required', async () => {
  renderSection()
  await screen.findByText('Zaduszki')
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj dzień wolny' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Podaj datę dnia wolnego.')
  await userEvent.type(screen.getByLabelText('Od'), '2026-11-20')
  await userEvent.type(screen.getByLabelText('Nazwa'), '   ')
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj dzień wolny' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Podaj nazwę (od 1 do 60 znaków).')
  expect(api.addDaysOff).not.toHaveBeenCalled()
})

test('deleting a future day off offers to move realizations back and moves them after the delete', async () => {
  renderSection()
  await screen.findByText('Sylwester')
  await userEvent.click(screen.getByRole('button', { name: 'Usuń 31.12.2026' }))
  expect(api.countUnshiftForDaysOff).toHaveBeenCalledWith(['2026-12-31'])
  const dialog = await screen.findByRole('dialog', { name: 'Usunąć dzień wolny 31.12.2026 (Sylwester)?' })
  expect(dialog).toHaveTextContent('Uwaga: 3 realizacje zostaną przesunięte o jeden dzień roboczy wcześniej.')
  expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Anuluj', 'Usuń bez przesuwania', 'Usuń i przesuń'])
  expect(api.deleteDaysOff).not.toHaveBeenCalled()

  await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń i przesuń' }))
  expect(api.deleteDaysOff).toHaveBeenCalledWith(['2026-12-31'])
  expect(api.unshiftProductionsForDaysOff).toHaveBeenCalledWith(['2026-12-31'])
  expect(api.deleteDaysOff.mock.invocationCallOrder[0]).toBeLessThan(api.unshiftProductionsForDaysOff.mock.invocationCallOrder[0])
  expect(await screen.findByRole('status')).toHaveTextContent('Usunięto. Przesunięto 3 realizacje wcześniej.')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText('Sylwester')).toBeNull()
})

test('deleting without shifting deletes only and says terms do not move back', async () => {
  renderSection()
  await screen.findByText('Sylwester')
  await userEvent.click(screen.getByRole('button', { name: 'Usuń 31.12.2026' }))
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Usuń bez przesuwania' }))
  expect(api.deleteDaysOff).toHaveBeenCalledWith(['2026-12-31'])
  expect(api.unshiftProductionsForDaysOff).not.toHaveBeenCalled()
  expect(await screen.findByRole('status')).toHaveTextContent('Terminy realizacji nie cofają się same — popraw je w harmonogramie, jeśli trzeba.')
  expect(screen.queryByText('Sylwester')).toBeNull()
})

test('deleting a past day off offers no shift', async () => {
  renderSection()
  await screen.findByText('Zaduszki')
  await userEvent.click(screen.getByRole('button', { name: 'Usuń 02.11.2026' }))
  const dialog = await screen.findByRole('dialog', { name: 'Usunąć dzień wolny 02.11.2026 (Zaduszki)?' })
  expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Anuluj', 'Usuń'])
  expect(dialog).not.toHaveTextContent('Uwaga')
  expect(api.countUnshiftForDaysOff).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
  expect(api.deleteDaysOff).toHaveBeenCalledWith(['2026-11-02'])
  expect(api.unshiftProductionsForDaysOff).not.toHaveBeenCalled()
  expect(await screen.findByRole('status')).toHaveTextContent('Usunięto.')
})

test('cancelling the delete changes nothing', async () => {
  renderSection()
  await screen.findByText('Sylwester')
  await userEvent.click(screen.getByRole('button', { name: 'Usuń 31.12.2026' }))
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Anuluj' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.deleteDaysOff).not.toHaveBeenCalled()
  expect(screen.getByText('Sylwester')).toBeInTheDocument()
})

test('a failed delete moves nothing back', async () => {
  api.deleteDaysOff.mockRejectedValue(new Error('Nie udało się usunąć dni wolnych. Spróbuj ponownie.'))
  renderSection()
  await screen.findByText('Sylwester')
  await userEvent.click(screen.getByRole('button', { name: 'Usuń 31.12.2026' }))
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Usuń i przesuń' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się usunąć dni wolnych. Spróbuj ponownie.')
  expect(api.unshiftProductionsForDaysOff).not.toHaveBeenCalled()
})

test('a shift that fails after the delete says the day is gone and refreshes the schedule', async () => {
  api.unshiftProductionsForDaysOff.mockRejectedValue(new Error('Nie udało się zapisać zmian. Spróbuj ponownie.'))
  const onChanged = vi.fn()
  render(
    <GrantsProvider admin email="u@x.pl">
      <DaysOffSection onChanged={onChanged} />
    </GrantsProvider>,
  )
  await screen.findByText('Sylwester')
  await userEvent.click(screen.getByRole('button', { name: 'Usuń 31.12.2026' }))
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Usuń i przesuń' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Usunięto. Nie udało się przesunąć realizacji — popraw je w harmonogramie.')
  expect(onChanged).toHaveBeenCalled()
  expect(screen.queryByText('Sylwester')).toBeNull()
})

test('the delete warning uses the right forms and counts only today and later', async () => {
  stored.push({ date: '2026-11-09', name: 'Urlop' }, { date: '2026-11-10', name: 'Urlop' }, ...urlop)
  renderSection()
  await screen.findByText('Zaduszki')
  const open = async (label: string, count: number) => {
    api.countUnshiftForDaysOff.mockResolvedValueOnce(count)
    await userEvent.click(screen.getByRole('button', { name: `Usuń ${label}` }))
    return screen.findByRole('dialog')
  }
  let dialog = await open('09.11.2026–10.11.2026', 1)
  expect(dialog).toHaveAccessibleName('Usunąć dni wolne 09.11.2026–10.11.2026 (Urlop)?')
  expect(api.countUnshiftForDaysOff).toHaveBeenLastCalledWith(['2026-11-10'])
  expect(dialog).toHaveTextContent('Uwaga: 1 realizacja zostanie przesunięta o jeden dzień roboczy wcześniej.')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }))

  dialog = await open('20.11.2026–24.11.2026', 5)
  expect(dialog).toHaveTextContent('Uwaga: 5 realizacji zostanie przesuniętych o najwyżej 3 dni robocze wcześniej.')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }))

  dialog = await open('20.11.2026–24.11.2026', 0)
  expect(dialog).toHaveTextContent('Żadna realizacja nie zostanie przesunięta.')
  expect(dialog).not.toHaveTextContent('Uwaga')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń i przesuń' }))
  expect(api.deleteDaysOff).toHaveBeenCalledTimes(1)
  expect(api.deleteDaysOff).toHaveBeenCalledWith(urlop.map((d) => d.date))
  expect(api.unshiftProductionsForDaysOff).toHaveBeenCalledWith(urlop.map((d) => d.date))
})

test('a non-admin sees the list read-only, even with settings.edit', async () => {
  permissions.fetchMyPermissions.mockResolvedValue(['settings.view', 'settings.edit'])
  renderSection(false)
  await screen.findByText('Zaduszki')
  expect(screen.queryByRole('button', { name: /Usuń/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /Zmień nazwę/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Dodaj dzień wolny' })).toBeNull()
})

test('a range stores only its new workdays (skipping weekends and existing days off) and is confirmed once with the workday count', async () => {
  api.countShiftForDaysOff.mockResolvedValue(2)
  stored.push({ date: '2026-11-18', name: 'Inwentaryzacja' })
  renderSection()
  await fillForm('2026-11-16', ' Urlop ', '2026-11-23')
  const dates = ['2026-11-16', '2026-11-17', '2026-11-19', '2026-11-20', '2026-11-23']
  expect(api.countShiftForDaysOff).toHaveBeenCalledWith(dates)
  const dialog = await screen.findByRole('dialog', { name: 'Dodać dni wolne 16.11.2026–23.11.2026 (Urlop)?' })
  expect(dialog).toHaveTextContent('Dni robocze: 5. Przesunie to 2 realizacje o 5 dni roboczych. Przy usuwaniu dni możesz przesunąć realizacje z powrotem o te dni.')
  expect(dialog).not.toHaveTextContent('przeszłości')

  await userEvent.click(within(dialog).getByRole('button', { name: 'Dodaj i przesuń' }))
  expect(api.addDaysOff).toHaveBeenCalledTimes(1)
  expect(api.addDaysOff).toHaveBeenCalledWith(dates.map((date) => ({ date, name: 'Urlop' })))
  expect(api.shiftProductionsForDaysOff).toHaveBeenCalledWith(dates)
  expect(await screen.findByRole('status')).toHaveTextContent('Przesunięto 3 realizacje.')
})

test('a range with one workday left uses the singular and warns about past dates', async () => {
  api.countShiftForDaysOff.mockResolvedValue(1)
  renderSection()
  await fillForm('2026-11-06', 'Urlop', '2026-11-08')
  const dialog = await screen.findByRole('dialog', { name: 'Dodać dni wolne 06.11.2026–08.11.2026 (Urlop)?' })
  expect(dialog).toHaveTextContent('Dni robocze: 1. Przesunie to 1 realizację o 1 dzień roboczy.')
  expect(dialog).toHaveTextContent('Zakres obejmuje daty z przeszłości.')
})

test('a range of two to four workdays uses the paucal form', async () => {
  renderSection()
  await fillForm('2026-11-16', 'Urlop', '2026-11-18')
  const dialog = await screen.findByRole('dialog', { name: 'Dodać dni wolne 16.11.2026–18.11.2026 (Urlop)?' })
  expect(dialog).toHaveTextContent('Dni robocze: 3. Przesunie to 3 realizacje o 3 dni robocze. Przy usuwaniu dni możesz przesunąć realizacje z powrotem o te dni.')
})

test('a range that fails to save moves nothing', async () => {
  api.addDaysOff.mockRejectedValue(new Error('Nie udało się dodać dni wolnych. Spróbuj ponownie.'))
  renderSection()
  await fillForm('2026-11-16', 'Urlop', '2026-11-20')
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Dodaj i przesuń' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się dodać dni wolnych. Spróbuj ponownie.')
  expect(api.shiftProductionsForDaysOff).not.toHaveBeenCalled()
})

test('a range is validated before anything is counted', async () => {
  renderSection()
  await fillForm('2026-11-20', 'Urlop', '2026-11-19')
  expect(screen.getByRole('alert')).toHaveTextContent('Data „Do” nie może być wcześniejsza niż „Od”.')
  await userEvent.clear(screen.getByLabelText('Do'))
  await userEvent.type(screen.getByLabelText('Do'), '2026-12-21')
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj dni wolne' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Zakres może obejmować najwyżej 31 dni.')
  await userEvent.clear(screen.getByLabelText('Od'))
  await userEvent.type(screen.getByLabelText('Od'), '2026-12-24')
  await userEvent.clear(screen.getByLabelText('Do'))
  await userEvent.type(screen.getByLabelText('Do'), '2026-12-27')
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj dni wolne' }))
  expect(screen.getByRole('alert')).toHaveTextContent('W tym zakresie nie ma dni roboczych.')
  await userEvent.clear(screen.getByLabelText('Do'))
  await userEvent.clear(screen.getByLabelText('Od'))
  await userEvent.type(screen.getByLabelText('Od'), '2026-12-27')
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj dzień wolny' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Ten dzień jest już wolny.')
  expect(api.countShiftForDaysOff).not.toHaveBeenCalled()
})

test('consecutive workdays with the same name are listed as one entry', async () => {
  stored.push(...urlop)
  renderSection()
  await screen.findByText('Zaduszki')
  expect(rows().map((r) => r.textContent)).toEqual([
    '02.11.2026ZaduszkiZmień nazwęUsuń',
    'Urlop · 20.11.2026–24.11.2026 (3 dni)Zmień nazwęUsuń',
    '31.12.2026SylwesterZmień nazwęUsuń',
  ])
})

test('renaming and deleting a group act on all its days', async () => {
  stored.push(...urlop)
  renderSection()
  await screen.findByText('Zaduszki')
  await userEvent.click(screen.getByRole('button', { name: 'Zmień nazwę 20.11.2026–24.11.2026' }))
  const input = screen.getByLabelText('Nazwa 20.11.2026–24.11.2026')
  await userEvent.clear(input)
  await userEvent.type(input, 'Urlop zimowy')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  const dates = urlop.map((d) => d.date)
  expect(api.renameDaysOff).toHaveBeenCalledWith(dates, 'Urlop zimowy')
  expect(await screen.findByText('Urlop zimowy · 20.11.2026–24.11.2026 (3 dni)')).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Usuń 20.11.2026–24.11.2026' }))
  const dialog = await screen.findByRole('dialog', { name: 'Usunąć dni wolne 20.11.2026–24.11.2026 (Urlop zimowy)?' })
  expect(api.countUnshiftForDaysOff).toHaveBeenCalledWith(dates)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń bez przesuwania' }))
  expect(api.deleteDaysOff).toHaveBeenCalledTimes(1)
  expect(api.deleteDaysOff).toHaveBeenCalledWith(dates)
  expect(await screen.findByRole('status')).toHaveTextContent('Terminy realizacji nie cofają się same')
  expect(screen.queryByText(/Urlop zimowy/)).toBeNull()
})
