import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/db', () => ({ db: { rpc } }))

const { usePermission } = await import('../../src/permissions/usePermission')

function Probe() {
  return <p>{usePermission('quotes.from_existing') ? 'tak' : 'nie'}</p>
}

describe('usePermission', () => {
  beforeEach(() => rpc.mockReset())

  test('is granted when my_permissions lists the key', async () => {
    rpc.mockResolvedValue({ data: ['quotes.own', 'quotes.from_existing'], error: null })
    render(<Probe />)
    expect(screen.getByText('nie')).toBeInTheDocument()
    expect(await screen.findByText('tak')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('my_permissions')
  })

  test('is denied when the key is missing or the call fails', async () => {
    for (const result of [{ data: ['quotes.own'], error: null }, { data: null, error: { message: 'boom' } }]) {
      rpc.mockResolvedValue(result)
      const { unmount } = render(<Probe />)
      await vi.waitFor(() => expect(rpc).toHaveBeenCalled())
      await Promise.resolve()
      expect(screen.getByText('nie')).toBeInTheDocument()
      unmount()
      rpc.mockClear()
    }
  })
})
