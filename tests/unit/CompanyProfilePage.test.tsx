import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({ getCompanyProfile: vi.fn(), updateCompanyProfile: vi.fn() }))
vi.mock('../../src/admin/company/api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }))

const { default: CompanyProfilePage } = await import('../../src/admin/company/CompanyProfilePage')

const SAMPLE = 'data:image/svg+xml;base64,PHN2Zy8+'
const profile = { company_name: 'Meble Nowak', owner_name: 'Jan Nowak', address: 'ul. Leśna 2\n05-600 Grójec', phone: '600 100 200', email: 'biuro@nowak.pl', nip: '', website: '', logo: SAMPLE }

beforeEach(() => {
  vi.clearAllMocks()
  api.getCompanyProfile.mockResolvedValue(profile)
  api.updateCompanyProfile.mockImplementation(async (p) => p)
})

test('edits the company data and saves it', async () => {
  render(<CompanyProfilePage />)
  expect(await screen.findByRole('heading', { name: 'Dane firmy' })).toBeInTheDocument()
  expect(await screen.findByLabelText('Nazwa firmy')).toHaveValue('Meble Nowak')
  expect(screen.getByLabelText('Adres')).toHaveValue('ul. Leśna 2\n05-600 Grójec')
  await userEvent.clear(screen.getByLabelText('Imię i nazwisko'))
  await userEvent.type(screen.getByLabelText('Imię i nazwisko'), 'Anna Nowak')
  await userEvent.type(screen.getByLabelText('NIP (opcjonalnie)'), '123-456-78-90')
  await userEvent.type(screen.getByLabelText('Strona www (opcjonalnie)'), ' nowak.pl ')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updateCompanyProfile).toHaveBeenCalledWith({ ...profile, owner_name: 'Anna Nowak', nip: '123-456-78-90', website: 'nowak.pl' })
  expect(await screen.findByText('Zapisano')).toBeInTheDocument()
})

test('uploads a new logo, refuses a file over 300 KB and removes the logo', async () => {
  render(<CompanyProfilePage />)
  expect(await screen.findByRole('img', { name: 'Logo firmy' }, { timeout: 5000 })).toHaveAttribute('src', SAMPLE)
  const input = screen.getByLabelText('Wgraj logo')

  await userEvent.upload(input, new File([new Uint8Array(301 * 1024)], 'big.png', { type: 'image/png' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Logo może mieć najwyżej 300 KB')
  expect(screen.getByRole('img', { name: 'Logo firmy' })).toHaveAttribute('src', SAMPLE)

  await userEvent.upload(input, new File(['<svg><g/></svg>'], 'logo.svg', { type: 'image/svg+xml' }))
  await vi.waitFor(() => expect(screen.getByRole('img', { name: 'Logo firmy' })).toHaveAttribute('src', `data:image/svg+xml;base64,${btoa('<svg><g/></svg>')}`), { timeout: 5000 })
  expect(screen.queryByRole('alert')).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: 'Usuń logo' }))
  expect(screen.queryByRole('img', { name: 'Logo firmy' })).toBeNull()
  expect(screen.getByText('Brak logo')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updateCompanyProfile).toHaveBeenCalledWith({ ...profile, logo: null })
})

test('a file that is not an image is refused', async () => {
  render(<CompanyProfilePage />)
  const input = await screen.findByLabelText('Wgraj logo')
  await userEvent.upload(input, new File(['x'], 'notes.txt', { type: 'text/plain' }), { applyAccept: false })
  expect(await screen.findByRole('alert')).toHaveTextContent('Logo musi być obrazem PNG, JPG, WebP lub SVG')
})

test('a failed save shows the error', async () => {
  api.updateCompanyProfile.mockRejectedValue(new Error('Nie udało się zapisać danych firmy. Spróbuj ponownie.'))
  render(<CompanyProfilePage />)
  await screen.findByLabelText('Nazwa firmy')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się zapisać danych firmy')
})
