import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getFurnitureSettings: vi.fn().mockResolvedValue({ vat_accessories: 23, vat_plates: 8, vat_worktops: 23, quote_coefficient: 2.5 }),
  updateFurnitureSettings: vi.fn(),
  listPlateCategories: vi.fn().mockResolvedValue([]),
  createPlateCategory: vi.fn(),
  updatePlateCategory: vi.fn(),
  deletePlateCategory: vi.fn(),
}))
vi.mock('../../src/admin/plates/api', () => api)

const { default: FurnitureTab } = await import('../../src/admin/settings/FurnitureTab')

test('Płyty tab has no VAT fields and new plates use the saved plate VAT', async () => {
  render(<FurnitureTab />)
  expect(await screen.findByRole('heading', { name: 'Kategorie płyt' })).toBeInTheDocument()
  expect(screen.queryByLabelText('VAT dla płyt (%)')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Zapisz stawki' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj płytę' }))
  await waitFor(() => expect(screen.getByLabelText('Stawka VAT (%)')).toHaveValue('8'))
})
