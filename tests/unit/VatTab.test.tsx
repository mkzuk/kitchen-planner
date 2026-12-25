import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getFurnitureSettings: vi.fn(),
  updateFurnitureSettings: vi.fn(),
}))
vi.mock('../../src/admin/plates/api', () => api)

const { default: VatTab } = await import('../../src/admin/settings/VatTab')

beforeEach(() => {
  vi.clearAllMocks()
  api.getFurnitureSettings.mockResolvedValue({ vat_accessories: 23, vat_plates: 23, vat_worktops: 23, quote_coefficient: 2.5 })
  api.updateFurnitureSettings.mockResolvedValue({ vat_accessories: 23, vat_plates: 8, vat_worktops: 5, quote_coefficient: 2.5 })
})

test('VAT rates are listed one under another and save together', async () => {
  render(<VatTab />)
  const labels = ['VAT dla akcesoriów (%)', 'VAT dla płyt (%)', 'VAT dla blatów (%)']
  const fields = await Promise.all(labels.map((l) => screen.findByLabelText(l)))
  const list = fields[0].closest('[data-vat-list]')!
  expect(list.className).toMatch(/flex-col/)
  const rows = fields.map((f) => f.closest('[data-vat-item]'))
  expect(new Set(rows).size).toBe(3)
  for (const r of rows) expect(list.contains(r)).toBe(true)
  await screen.findAllByDisplayValue('23')
  await userEvent.clear(fields[1])
  await userEvent.type(fields[1], '8')
  await userEvent.clear(fields[2])
  await userEvent.type(fields[2], '5')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz stawki' }))
  expect(api.updateFurnitureSettings).toHaveBeenCalledWith({ vat_accessories: 23, vat_plates: 8, vat_worktops: 5 })
  expect(await screen.findByText('Zapisano')).toBeInTheDocument()
})

test('rejects VAT 101', async () => {
  render(<VatTab />)
  const field = await screen.findByLabelText('VAT dla blatów (%)')
  await screen.findAllByDisplayValue('23')
  await userEvent.clear(field)
  await userEvent.type(field, '101')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz stawki' }))
  expect(screen.getByText('Podaj stawkę od 0 do 100')).toBeInTheDocument()
  expect(api.updateFurnitureSettings).not.toHaveBeenCalled()
})
