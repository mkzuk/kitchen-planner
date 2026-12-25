import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { buildCabinetModel } from '../../src/admin/cabinets/model/cabinetModel'
import CabinetPreview from '../../src/admin/cabinets/preview/CabinetPreview'

test('without WebGL shows a front view, the preview height and the cut list', async () => {
  const model = buildCabinetModel({
    cabinet_type: 'lower',
    width_mm: 600,
    depth_mm: 510,
    sections: [{ kind: 'drawer', back_height_mm: 84 }, { kind: 'door', leaf_count: 2, items: [{ kind: 'shelf', count: 1 }] }],
  })
  const { container } = render(<CabinetPreview model={model} label="Podgląd szafki" />)
  expect(screen.getByRole('img', { name: 'Podgląd szafki — widok z przodu' })).toBeInTheDocument()
  expect(container.querySelectorAll('svg rect[rx]')).toHaveLength(3)
  expect(screen.getByText('Wysokość przykładowa: 720 mm. W projekcie szafka dolna ma wysokość szafek dolnych z ustawień projektu.')).toBeInTheDocument()
  expect(screen.queryByLabelText('Przezroczyste fronty')).toBeNull()
  await userEvent.click(screen.getByText('Formatki (9 szt.)'))
  const table = screen.getByRole('table', { name: 'Formatki: Podgląd szafki' })
  const row = within(table).getByText('Półka').closest('tr')!
  expect(row).toHaveTextContent('564 × 50018')
})

test('shows the cabinet and drawer accessories and prices each cut part with the chosen plate', async () => {
  const model = buildCabinetModel({
    cabinet_type: 'lower',
    width_mm: 600,
    depth_mm: 510,
    sections: [{ kind: 'drawer', back_height_mm: 84 }, { kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', count: 1 }] }],
  })
  const runner = { accessory_id: 'r', name: 'Prowadnica', price: 140, quantity: 1 }
  render(
    <CabinetPreview
      model={model}
      label="Podgląd: D60"
      plate={{ name: 'Płyta biała', price: 100 }}
      vatOf={(id) => (id === 'r' ? 8 : 23)}
      cabinet={{
        accessories: [{ accessory_id: 'h', name: 'Zawias', price: 12, quantity: 2 }],
        sections: [{ kind: 'drawer', drawer_id: 'd', drawer_name: 'Niska', back_height_mm: 84, accessories: [runner] }],
      }}
    />,
  )
  const own = screen.getByRole('list', { name: 'Akcesoria szafki' })
  expect(own).toHaveTextContent('Zawias × 2')
  expect(own).toHaveTextContent('Zawias × 229,52 zł')
  expect(own).toHaveTextContent('Razem brutto29,52 zł')
  expect(own).toHaveTextContent('netto 24,00 zł')
  expect(screen.getByText('Akcesoria szafki (ceny brutto)')).toBeInTheDocument()
  const drawers = screen.getByRole('list', { name: 'Akcesoria szuflad' })
  expect(drawers).toHaveTextContent('Prowadnica × 1151,20 zł')
  expect(drawers).toHaveTextContent('netto 140,00 zł')
  await userEvent.click(screen.getByText(/^Formatki/))
  const table = screen.getByRole('table', { name: 'Formatki: Podgląd: D60' })
  const side = within(table).getByText('Bok').closest('tr')!
  expect(side).toHaveTextContent('73,44 zł')
  expect(within(table).getByText('Plecy').closest('tr')).toHaveTextContent('—')
  expect(within(table).getByText(/^Płyta razem/).closest('tr')).toHaveTextContent('Płyta biała')
  expect(within(table).getByRole('columnheader', { name: 'Koszt płyty netto' })).toBeInTheDocument()
})

test('the height caption explains where each type takes its height from, and a quote shows the real one', () => {
  const spec = { width_mm: 600, depth_mm: 350, sections: [{ kind: 'door' as const, leaf_count: 1 as const, items: [] }] }
  const caption = (type: 'upper' | 'tall' | 'topper') => {
    const { unmount } = render(<CabinetPreview model={buildCabinetModel({ ...spec, cabinet_type: type })} label={type} />)
    const text = screen.getByText(/^Wysokość/).textContent
    unmount()
    return text
  }
  expect(caption('upper')).toBe('Wysokość przykładowa: 720 mm. W projekcie szafka górna ma wysokość szafek górnych z ustawień projektu.')
  expect(caption('tall')).toBe('Wysokość przykładowa: 2100 mm. W projekcie wysokość słupka wpisujesz przy jego pozycji.')
  expect(caption('topper')).toBe('Wysokość przykładowa: 360 mm. W projekcie wysokość nadstawki wpisujesz przy jej pozycji.')
  render(<CabinetPreview model={buildCabinetModel({ ...spec, cabinet_type: 'tall' }, 2350)} label="w wycenie" inQuote />)
  expect(screen.getByText('Wysokość: 2350 mm')).toBeInTheDocument()
})

test('in a project the cut list names the plate of every panel and sums the area per plate', async () => {
  const model = buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [{ kind: 'door', leaf_count: 1, items: [] }] }, 720)
  const panels = [
    { name: 'Bok', a: 720, b: 510, thickness: 18, quantity: 1, m2: 0.3672, plate_name: 'Płyta 18 mm', net: 14.69 },
    { name: 'Bok', a: 720, b: 510, thickness: 18, quantity: 1, m2: 0.3672, plate_name: 'Front: akryl mat', net: 128.52 },
    { name: 'Drzwi', a: 717, b: 597, thickness: 18, quantity: 1, m2: 0.428, plate_name: 'Front: akryl mat', net: 149.8 },
    { name: 'Plecy', a: 715, b: 595, thickness: 3, quantity: 1, m2: 0.4254, plate_name: 'nie liczone', net: null },
  ]
  render(<CabinetPreview model={model} label="Podgląd: D60" inQuote panels={panels} />)
  await userEvent.click(screen.getByText('Formatki (4 szt.)'))
  const table = screen.getByRole('table', { name: 'Formatki: Podgląd: D60' })
  const rows = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent!.trim()).join(' ').replace(/\s+/g, ' '))
  expect(rows.slice(0, 4)).toEqual([
    'Bok 720 × 510 18 Płyta 18 mm 1 14,69 zł',
    'Bok 720 × 510 18 Front: akryl mat 1 128,52 zł',
    'Drzwi 717 × 597 18 Front: akryl mat 1 149,80 zł',
    'Plecy 715 × 595 3 nie liczone 1 —',
  ])
  expect(within(table).getByText('Płyta 18 mm: 0,37 m²')).toBeInTheDocument()
  expect(within(table).getByText('Front: akryl mat: 0,80 m²')).toBeInTheDocument()
})

test('a dishwasher is drawn as its single front', () => {
  const model = buildCabinetModel({ cabinet_type: 'dishwasher', width_mm: 450, depth_mm: 510, sections: [] })
  const { container } = render(<CabinetPreview model={model} label="Zmywarka" />)
  const view = screen.getByRole('img', { name: 'Zmywarka — widok z przodu' })
  expect(view).toHaveAttribute('viewBox', '-20 -20 488 760')
  expect(container.querySelectorAll('svg rect[rx]')).toHaveLength(1)
  expect(screen.getByText(/Zmywarka to sam front — sięga do podłogi/)).toBeInTheDocument()
  expect(screen.getByText('Front zmywarki — wymiar i płyta wynikają z projektu (płyta frontów).')).toBeInTheDocument()
  expect(screen.queryByText(/Formatki \(/)).toBeNull()
})

test('names the slide length for a cabinet with drawers', () => {
  const spec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510 } as const
  const { rerender } = render(<CabinetPreview model={buildCabinetModel({ ...spec, back: 'inset', sections: [{ kind: 'drawer', back_height_mm: 84 }] })} label="Podgląd szafki" />)
  expect(screen.getByText('Prowadnice szuflad: 450 mm')).toBeInTheDocument()
  rerender(<CabinetPreview model={buildCabinetModel({ ...spec, sections: [{ kind: 'door', leaf_count: 1, items: [] }] })} label="Podgląd szafki" />)
  expect(screen.queryByText(/Prowadnice szuflad/)).toBeNull()
})

test('a slide control given by the project takes the place of the slide length text', () => {
  const model = buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [{ kind: 'drawer', back_height_mm: 84 }] })
  render(<CabinetPreview model={model} label="Podgląd szafki" inQuote slideControl={<button>wybór prowadnic</button>} />)
  expect(screen.getByRole('button', { name: 'wybór prowadnic' })).toBeInTheDocument()
  expect(screen.queryByText(/Prowadnice szuflad/)).toBeNull()
})
