import { expect, test } from 'vitest'
import { quoteErrorMessage } from '../../src/admin/quotes/errors'

test('island conflicts get their own message', () => {
  expect(quoteErrorMessage({ code: 'P0I01' })).toBe('Wyspa w tym projekcie się zmieniła albo stoi na niej szafka inna niż dolna. Odśwież stronę i spróbuj ponownie.')
  expect(quoteErrorMessage({ code: '23514' })).toContain('Sprawdź dane projektu')
})

test('a project name already taken says so', () => {
  expect(quoteErrorMessage({ code: '23505' })).toBe('Projekt o tej nazwie już istnieje')
})
