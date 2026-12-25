import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

const plates = vi.hoisted(() => ({
  getFurnitureSettings: vi.fn().mockResolvedValue({ vat_accessories: 23, vat_plates: 23, vat_worktops: 23 }),
  updateFurnitureSettings: vi.fn().mockResolvedValue({ vat_accessories: 23, vat_plates: 23, vat_worktops: 8 }),
}))
const worktops = vi.hoisted(() => ({
  listWorktopCategories: vi.fn().mockResolvedValue([]),
  createWorktopCategory: vi.fn(),
  updateWorktopCategory: vi.fn(),
  deleteWorktopCategory: vi.fn(),
}))
vi.mock('../../src/admin/plates/api', () => plates)
vi.mock('../../src/admin/worktops/api', () => worktops)

vi.mock('../../src/admin/dictionary/prices', async (importOriginal) => ({ ...(await importOriginal<object>()), listPrices: vi.fn().mockResolvedValue([]) }))

const { default: WorktopsTab } = await import('../../src/admin/settings/WorktopsTab')

test('Blaty tab has no VAT field and new worktops use the saved worktop VAT', async () => {
  plates.getFurnitureSettings.mockResolvedValue({ vat_accessories: 23, vat_plates: 23, vat_worktops: 8 })
  worktops.createWorktopCategory.mockResolvedValue({ id: 'w', name: 'Blat X', price: 250, vat_rate: 8, is_active: true })
  render(<WorktopsTab />)
  expect(await screen.findByRole('heading', { name: 'Kategorie blatów' })).toBeInTheDocument()
  expect(screen.queryByLabelText('VAT dla blatów (%)')).toBeNull()
  expect(screen.getByRole('columnheader', { name: 'Cena brutto / mb' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj blat' }))
  await userEvent.type(screen.getByLabelText('Typ'), 'Blat X')
  await userEvent.type(screen.getByLabelText('Cena netto za mb (zł)'), '250')
  await waitFor(() => expect(screen.getByLabelText('Stawka VAT (%)')).toHaveValue('8'))
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz', exact: true }))
  expect(worktops.createWorktopCategory).toHaveBeenCalledWith({ name: 'Blat X', price: 250, vat_rate: 8 })
})
