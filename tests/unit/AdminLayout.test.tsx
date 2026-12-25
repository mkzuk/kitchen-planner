import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'

const company = vi.hoisted(() => ({ getCompanyProfile: vi.fn() }))
vi.mock('../../src/admin/company/api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...company }))
vi.mock('../../src/admin/Sidebar', () => ({ default: () => null }))
vi.mock('../../src/auth/AccountMenu', () => ({ default: () => null }))

const { default: AdminLayout } = await import('../../src/admin/AdminLayout')
const { COMPANY_PROFILE_SAVED } = await import('../../src/admin/company/api')

const profile = (logo: string | null) => ({ company_name: 'Stolarnia Nowak', owner_name: '', address: '', phone: '', email: '', nip: '', website: '', logo })

const renderLayout = () => render(<MemoryRouter><AdminLayout /></MemoryRouter>)

beforeEach(() => vi.clearAllMocks())

test('the top bar shows the company logo next to the app name', async () => {
  company.getCompanyProfile.mockResolvedValue(profile('data:image/png;base64,AAAA'))
  renderLayout()
  expect(await screen.findByRole('img', { name: 'Logo Stolarnia Nowak' })).toHaveAttribute('src', 'data:image/png;base64,AAAA')
  expect(screen.getByRole('link', { name: /Konfigurator mebli/ })).toBeInTheDocument()
})

test('without a logo, or when the company data cannot be read, the bar keeps the plain mark', async () => {
  company.getCompanyProfile.mockResolvedValue(profile(null))
  const { unmount } = renderLayout()
  await act(async () => {})
  expect(screen.queryByRole('img')).toBeNull()
  unmount()
  company.getCompanyProfile.mockRejectedValue(new Error('denied'))
  renderLayout()
  await act(async () => {})
  expect(screen.queryByRole('img')).toBeNull()
  expect(screen.getByRole('link', { name: /Konfigurator mebli/ })).toBeInTheDocument()
})

test('a saved company profile refreshes the logo in the bar', async () => {
  company.getCompanyProfile.mockResolvedValue(profile(null))
  renderLayout()
  await act(async () => {})
  company.getCompanyProfile.mockResolvedValue(profile('data:image/png;base64,BBBB'))
  await act(async () => window.dispatchEvent(new Event(COMPANY_PROFILE_SAVED)))
  expect(await screen.findByRole('img', { name: 'Logo Stolarnia Nowak' })).toHaveAttribute('src', 'data:image/png;base64,BBBB')
})
