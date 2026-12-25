import { describe, expect, test } from 'vitest'
import { parseExtraAdmins } from '../../src/lib/parseExtraAdmins'

describe('parseExtraAdmins', () => {
  test('empty or missing value yields no admins', () => {
    expect(parseExtraAdmins(undefined)).toEqual([])
    expect(parseExtraAdmins('')).toEqual([])
  })

  test('parses comma separated email:password pairs', () => {
    expect(parseExtraAdmins('a@x.pl:haslo1, b@y.pl:haslo2')).toEqual([
      { email: 'a@x.pl', password: 'haslo1' },
      { email: 'b@y.pl', password: 'haslo2' },
    ])
  })

  test('password may contain colons', () => {
    expect(parseExtraAdmins('a@x.pl:ab:cd')).toEqual([{ email: 'a@x.pl', password: 'ab:cd' }])
  })

  test('rejects entry without password', () => {
    expect(() => parseExtraAdmins('a@x.pl')).toThrow('a@x.pl')
    expect(() => parseExtraAdmins('a@x.pl:')).toThrow('a@x.pl')
  })
})
