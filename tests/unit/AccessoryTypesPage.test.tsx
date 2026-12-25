import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const types = vi.hoisted(() => ({ listAccessoryTypes: vi.fn(), createAccessoryType: vi.fn(), deleteAccessoryType: vi.fn() }))
vi.mock('../../src/admin/accessories/types', () => types)
const accessories = vi.hoisted(() => ({ listAccessories: vi.fn() }))
vi.mock('../../src/admin/accessories/api', () => accessories)

const { default: AccessoryTypesPage } = await import('../../src/admin/accessories/AccessoryTypesPage')

const builtIn = [
  { id: 't-legs', code: 'legs', name: 'Nogi' },
  { id: 't-hanger', code: 'hanger', name: 'Zawieszka' },
]
const listwa = { id: 't-own', code: null, name: 'Listwa' }
const oswietlenie = { id: 't-light', code: null, name: 'Oświetlenie' }

const rowOf = (name: string) => screen.getByText(name).closest('tr')!

async function renderPage() {
  render(<AccessoryTypesPage />)
  await screen.findByText('Nogi')
}

describe('AccessoryTypesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    types.listAccessoryTypes.mockResolvedValue([...builtIn, listwa, oswietlenie])
    accessories.listAccessories.mockResolvedValue([
      { id: 'a1', name: 'Nóżka', type_id: 't-legs' },
      { id: 'a2', name: 'Nóżka chrom', type_id: 't-legs' },
      { id: 'a3', name: 'Listwa LED', type_id: 't-own' },
    ])
  })

  test('every type lists the same way; a type is removable unless accessories or cabinet rules need it', async () => {
    await renderPage()
    expect(screen.getByRole('heading', { name: 'Typy akcesoriów' })).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Nazwa', 'Akcesoriów', ''])
    expect(screen.queryByText('Wbudowany')).toBeNull()
    expect(screen.queryByText('Własny')).toBeNull()
    expect(within(rowOf('Nogi')).getByText('2')).toBeInTheDocument()
    expect(within(rowOf('Nogi')).getByRole('button', { name: 'Usuń' })).toBeDisabled()
    expect(within(rowOf('Zawieszka')).getByRole('button', { name: 'Usuń' })).toBeDisabled()
    expect(within(rowOf('Zawieszka')).getByRole('button', { name: 'Usuń' })).toHaveAttribute('title', 'Szafki wymagają tego typu (nogi, zawieszki)')
    expect(within(rowOf('Listwa')).getByRole('button', { name: 'Usuń' })).toBeDisabled()
    expect(within(rowOf('Listwa')).getByRole('button', { name: 'Usuń' })).toHaveAttribute('title', 'Ten typ mają akcesoria')
    types.deleteAccessoryType.mockResolvedValue(undefined)
    await userEvent.click(within(rowOf('Oświetlenie')).getByRole('button', { name: 'Usuń' }))
    const dialog = screen.getByRole('dialog')
    expect(screen.getByRole('dialog')).toHaveTextContent('Przenieść do kosza?')
    expect(screen.getByRole('dialog')).toHaveTextContent('Pozycję można przywrócić w koszu.')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(types.deleteAccessoryType).toHaveBeenCalledWith('t-light')
    expect(screen.queryByText('Oświetlenie')).toBeNull()
  })

  test('a new type is added by name', async () => {
    types.createAccessoryType.mockResolvedValue({ id: 't-new', code: null, name: 'Cokół' })
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj typ' }))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Podaj nazwę')
    await userEvent.type(screen.getByLabelText('Nazwa typu'), '  Cokół ')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(types.createAccessoryType).toHaveBeenCalledWith('Cokół')
    expect(await screen.findByText('Cokół')).toBeInTheDocument()
  })

  test('save errors are shown', async () => {
    types.createAccessoryType.mockRejectedValue(new Error('Typ o tej nazwie już istnieje'))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj typ' }))
    await userEvent.type(screen.getByLabelText('Nazwa typu'), 'Nogi')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Typ o tej nazwie już istnieje')
  })
})
