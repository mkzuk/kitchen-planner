import { describe, expect, test } from 'vitest'
import { buildCabinetModel } from '../../src/admin/cabinets/model/cabinetModel'
import { colorsFor, fitsPart, fitsRole, materialName, MATERIAL_ROLES, partKeys, partMaterial, plateOrder, resolveMaterials, ROLE_LABELS, roleOf, withoutStaleMounts } from '../../src/admin/quotes/model/materials'

const model = buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', count: 1 }] }] }, 720)

describe('materials', () => {
  test('parts belong to the carcass, the back, the fronts or the drawers; metal drawer sides to none', () => {
    expect(model.parts.map((p) => [p.name, roleOf(p)])).toEqual([
      ['Bok', 'carcass'], ['Bok', 'carcass'], ['Wieniec dolny', 'carcass'], ['Szpros', 'carcass'], ['Szpros', 'carcass'], ['Plecy', 'back'], ['Półka', 'carcass'], ['Drzwi', 'front'],
    ])
    expect(roleOf({ role: 'drawer_side' })).toBeNull()
    expect(roleOf({ role: 'drawer' })).toBe('drawer')
    expect(MATERIAL_ROLES.map((r) => ROLE_LABELS[r])).toEqual(['Korpus', 'Plecy', 'Fronty', 'Szuflady'])
  })

  test('each part has a key numbered among the parts of the same name', () => {
    expect(partKeys(model.parts)).toEqual(['Bok#1', 'Bok#2', 'Wieniec dolny#1', 'Szpros#1', 'Szpros#2', 'Plecy#1', 'Półka#1', 'Drzwi#1'])
    expect(partKeys([{ name: 'Bok', key: 'Bok#7' }, { name: 'Bok' }])).toEqual(['Bok#7', 'Bok#2'])
  })

  test('a cabinet takes the materials of the project, then of its group, then its own, then of a single part', () => {
    const project = { carcass: 'k', back: 'h', front: null }
    const groups = { lower: { front: 'f' }, upper: { carcass: 'x' } }
    const resolved = resolveMaterials(project, groups, 'lower', { back: 'h2', parts: { 'Bok#2': 'f2' } })
    expect(resolved).toEqual({ carcass: 'k', back: 'h2', front: 'f', parts: { 'Bok#2': 'f2' } })
    expect(resolveMaterials(project, groups, 'upper')).toEqual({ carcass: 'x', back: 'h', front: null, parts: {} })
    expect(partMaterial(resolved, model.parts[1], 'Bok#2')).toBe('f2')
    expect(partMaterial(resolved, model.parts[0], 'Bok#1')).toBe('k')
    expect(partMaterial(resolved, model.parts[7], 'Drzwi#1')).toBe('f')
    expect(resolveMaterials(project, groups, 'dishwasher')).toMatchObject({ carcass: 'k', front: 'f' })
    expect(resolveMaterials(project, groups, 'lower', { edges: { bok: [2, 2] } }).edges).toEqual({ bok: [2, 2] })
    expect(resolveMaterials(project, groups, 'lower', { panels: { 'Bok#1': { dims: [700, 500] } }, panels_frozen: true })).toMatchObject({ panels: { 'Bok#1': { dims: [700, 500] } }, panels_frozen: true })
  })

  test('drawer parts take the drawer plate of the project, group or cabinet, and the carcass plate when none is set', () => {
    const project = { carcass: 'k', back: 'h', front: null }
    const drawerPart = { role: 'drawer' as const }
    const unset = resolveMaterials(project, { lower: { carcass: 'k2' } }, 'lower')
    expect(unset.drawer ?? null).toBeNull()
    expect(partMaterial(unset, drawerPart, 'Dno szuflady#1')).toBe('k2')
    expect(partMaterial(resolveMaterials({ ...project, carcass: null }, {}, 'lower'), drawerPart, 'Dno szuflady#1')).toBeNull()
    expect(resolveMaterials({ ...project, drawer: 'd' }, {}, 'lower').drawer).toBe('d')
    expect(resolveMaterials({ ...project, drawer: 'd' }, { lower: { drawer: 'd2' } }, 'lower').drawer).toBe('d2')
    const own = resolveMaterials({ ...project, drawer: 'd' }, { lower: { drawer: 'd2' } }, 'lower', { drawer: 'd3', parts: { 'Plecy szuflady#1': 'd4' } })
    expect(partMaterial(own, drawerPart, 'Dno szuflady#1')).toBe('d3')
    expect(partMaterial(own, drawerPart, 'Plecy szuflady#1')).toBe('d4')
    expect(partMaterial(own, { role: 'drawer_side' }, 'Bok szuflady#1')).toBeNull()
  })

  test('an unset role reads as no plate for the carcass, like the carcass for drawers and not counted otherwise', () => {
    const plates = [{ id: 'a', name: 'Biała' }]
    expect((['carcass', 'back', 'front', 'drawer'] as const).map((r) => materialName(plates, r, null))).toEqual(['bez płyty', 'nie liczone', 'nie liczone', 'jak korpus'])
    expect(materialName(plates, 'drawer', 'a')).toBe('Biała')
  })

  test('role defaults take their own plate kind, a back HDF or any board but glass; a single part takes any plate but HDF, a back any plate but glass', () => {
    const [board, front, hdf, legacy] = [{ kind: 'board' }, { kind: 'front' }, { kind: 'hdf' }, {}]
    expect([board, front, hdf, legacy].map((p) => fitsRole(p, 'carcass'))).toEqual([true, false, false, true])
    expect([board, front, hdf, legacy].map((p) => fitsRole(p, 'drawer'))).toEqual([true, false, false, true])
    expect([board, front, hdf, legacy, { kind: 'front', no_banding: true }].map((p) => fitsRole(p, 'back'))).toEqual([true, true, true, true, false])
    expect([board, front, hdf, legacy].map((p) => fitsRole(p, 'front'))).toEqual([true, true, false, true])
    expect([board, front, hdf, legacy].map((p) => fitsPart(p, 'carcass'))).toEqual([true, true, false, true])
    expect([board, front, hdf, legacy, { kind: 'front', no_banding: true }].map((p) => fitsPart(p, 'back'))).toEqual([true, true, true, true, false])
    expect([board, front, hdf, legacy].map((p) => fitsPart(p, 'front'))).toEqual([true, true, false, true])
  })

  test('back plates list HDF first, other roles by name only', () => {
    const plates = [{ name: 'Biała', kind: 'board' }, { name: 'Akryl', kind: 'front' }, { name: 'HDF 3 mm', kind: 'hdf' }, { name: 'Antracyt' }]
    expect([...plates].sort(plateOrder('back')).map((p) => p.name)).toEqual(['HDF 3 mm', 'Akryl', 'Antracyt', 'Biała'])
    expect([...plates].sort(plateOrder('carcass')).map((p) => p.name)).toEqual(['Akryl', 'Antracyt', 'Biała', 'HDF 3 mm'])
  })

  test('the back mounting comes from the cabinet, then its group, then the project; a frozen cabinet keeps only its own', () => {
    const project = { carcass: 'k', back: 'b', front: null, back_mount: 'inset' as const }
    const groups = { upper: { back_mount: 'overlay' as const } }
    expect(resolveMaterials(project, groups, 'lower').back_mount).toBe('inset')
    expect(resolveMaterials(project, groups, 'upper').back_mount).toBe('overlay')
    expect(resolveMaterials(project, groups, 'upper', { back_mount: 'inset' }).back_mount).toBe('inset')
    expect(resolveMaterials({ ...project, back_mount: undefined }, {}, 'lower').back_mount).toBeUndefined()
    expect(resolveMaterials(project, groups, 'lower', { parts: { 'Plecy#1': 'b' }, panels_frozen: true }).back_mount).toBeUndefined()
    expect(resolveMaterials(project, groups, 'lower', { parts: { 'Plecy#1': 'b' }, back_mount: 'overlay', panels_frozen: true }).back_mount).toBe('overlay')
  })

  test('a group drops its mounting once its back resolves to HDF or nothing', () => {
    const plates = [{ id: 'b', kind: 'board' }, { id: 'h', kind: 'hdf' }]
    const groups = { lower: { back_mount: 'inset' as const }, upper: { back: 'b', back_mount: 'inset' as const }, tall: { carcass: 'b', back_mount: 'overlay' as const } }
    expect(withoutStaleMounts(groups, 'b', plates)).toEqual(groups)
    expect(withoutStaleMounts(groups, 'h', plates)).toEqual({ upper: { back: 'b', back_mount: 'inset' }, tall: { carcass: 'b' } })
    expect(withoutStaleMounts({ upper: { back: 'h', back_mount: 'inset' } }, null, plates)).toEqual({ upper: { back: 'h' } })
  })

  test('a dishwasher takes the colours of the lower group', () => {
    expect(colorsFor({ project: { carcass: '#ffffff' }, lower: { front: '#2f5a4b' } }, 'dishwasher')).toMatchObject({ carcass: '#ffffff', front: '#2f5a4b' })
  })
})
