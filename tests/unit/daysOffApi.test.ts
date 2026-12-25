import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const db = vi.hoisted(() => ({ quotes: [] as unknown[], daysOff: [] as unknown[], rpc: vi.fn(), writes: [] as unknown[][] }))
vi.mock('../../src/lib/db', () => {
  const matched = (op: string, payload?: unknown) => ({
    in: (column: string, values: string[]) => ({
      select: async () => {
        db.writes.push([op, payload, column, values].filter((x) => x !== undefined))
        return { data: values.map((date) => ({ date })), error: null }
      },
    }),
  })
  return {
    db: {
      rpc: db.rpc,
      from: () => ({
        select: () => ({
          in: async () => ({ data: db.quotes, error: null }),
          order: async () => ({ data: db.daysOff, error: null }),
        }),
        insert: async (rows: unknown) => {
          db.writes.push(['insert', rows])
          return { error: null }
        },
        delete: () => matched('delete'),
        update: (values: unknown) => matched('update', values),
      }),
    },
  }
})

const { addDaysOff, countShiftForDaysOff, countUnshiftForDaysOff, deleteDaysOff, renameDaysOff, shiftProductionsForDaysOff, unshiftProductionsForDaysOff } = await import('../../src/admin/production/api')
const { daysOffList, setDaysOff } = await import('../../src/admin/production/model/workdays')

const stage = (key: string, start: string, end: string, done = 0, kind = 'workshop') => ({
  stage: key,
  kind,
  total: 10,
  total_minutes: null,
  done,
  planned_start: start,
  planned_end: end,
  promised_start: start,
  promised_end: end,
  promised_date: null,
  handed_over_at: null,
  returned_at: null,
  actual_end: null,
})

const quote = (id: string, stages: ReturnType<typeof stage>[]) => ({
  id,
  name: id,
  client_name: '',
  status: 'in_production',
  produced_at: null,
  profiles: null,
  productions: { started_at: '2026-11-01', banding_external: false, promised_end: '2026-11-12', planned_end: stages[stages.length - 1].planned_end, production_stages: stages },
})

beforeEach(() => {
  db.writes = []
  db.daysOff = [{ date: '2026-11-04', name: 'Inwentaryzacja' }]
  db.rpc.mockReset().mockImplementation(async (name: string) => ({ data: name === 'stage_offset_days' ? 1 : null, error: null }))
})
afterEach(() => {
  vi.useRealTimers()
  setDaysOff([])
})

test('only open realizations reaching the new day off are re-planned, finished stages stay and the promised end is never sent', async () => {
  db.quotes = [
    quote('spanning', [stage('cutting', '2026-11-02', '2026-11-04'), stage('drilling', '2026-11-03', '2026-11-05'), stage('assembly', '2026-11-05', '2026-11-06')]),
    quote('finished-first', [stage('cutting', '2026-11-02', '2026-11-04', 10), stage('assembly', '2026-11-05', '2026-11-06')]),
    quote('before', [stage('cutting', '2026-10-26', '2026-10-28'), stage('assembly', '2026-10-29', '2026-10-30')]),
  ]

  expect(await shiftProductionsForDaysOff(['2026-11-04'])).toEqual({ moved: 2, failed: 0 })

  const saved = db.rpc.mock.calls.filter(([name]) => name === 'set_stage_dates').map(([, args]) => args)
  expect(saved).toEqual([
    {
      p_id: 'spanning',
      p_stages: [
        { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-05' },
        { stage: 'drilling', planned_start: '2026-11-03', planned_end: '2026-11-06' },
        { stage: 'assembly', planned_start: '2026-11-06', planned_end: '2026-11-09' },
      ],
    },
    {
      p_id: 'finished-first',
      p_stages: [
        { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04' },
        { stage: 'assembly', planned_start: '2026-11-06', planned_end: '2026-11-09' },
      ],
    },
  ])
})

test('a realization that cannot be saved is counted as failed', async () => {
  db.quotes = [quote('locked', [stage('cutting', '2026-11-02', '2026-11-04'), stage('assembly', '2026-11-05', '2026-11-06')])]
  db.rpc.mockImplementation(async (name: string) =>
    name === 'set_stage_dates' ? { data: null, error: { code: '42501' } } : { data: 1, error: null },
  )
  expect(await shiftProductionsForDaysOff(['2026-11-04'])).toEqual({ moved: 0, failed: 1 })
})

test('the dry run counts the realizations a new day off would move without saving or keeping the day', async () => {
  db.daysOff = [{ date: '2026-11-20', name: 'Urlop' }]
  db.quotes = [
    quote('spanning', [stage('cutting', '2026-11-02', '2026-11-04'), stage('assembly', '2026-11-05', '2026-11-06')]),
    quote('before', [stage('cutting', '2026-10-26', '2026-10-28'), stage('assembly', '2026-10-29', '2026-10-30')]),
  ]
  expect(await countShiftForDaysOff(['2026-11-04'])).toBe(1)
  expect(db.rpc.mock.calls.filter(([name]) => name === 'set_stage_dates')).toEqual([])
  expect(daysOffList()).toEqual([{ date: '2026-11-20', name: 'Urlop' }])
})

test('the dry run of a range applies all new days at once and counts every realization reaching any of them', async () => {
  db.daysOff = []
  db.quotes = [
    quote('first-day', [stage('cutting', '2026-11-02', '2026-11-03'), stage('assembly', '2026-11-03', '2026-11-03')]),
    quote('last-day', [stage('cutting', '2026-11-09', '2026-11-09'), stage('assembly', '2026-11-10', '2026-11-10')]),
    quote('before', [stage('cutting', '2026-10-26', '2026-10-28'), stage('assembly', '2026-10-29', '2026-10-30')]),
  ]
  const range = ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-09']
  expect(await countShiftForDaysOff(range)).toBe(2)
  expect(daysOffList()).toEqual([])
})

test('a realization spanning a range is saved once with every stage moved by the whole range', async () => {
  const range = ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-09']
  db.daysOff = range.map((date) => ({ date, name: 'Urlop' }))
  db.quotes = [quote('spanning', [stage('cutting', '2026-11-02', '2026-11-04'), stage('assembly', '2026-11-05', '2026-11-06')])]

  expect(await shiftProductionsForDaysOff(range)).toEqual({ moved: 1, failed: 0 })
  expect(db.rpc.mock.calls.filter(([name]) => name === 'set_stage_dates').map(([, args]) => args)).toEqual([
    {
      p_id: 'spanning',
      p_stages: [
        { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-12' },
        { stage: 'assembly', planned_start: '2026-11-13', planned_end: '2026-11-16' },
      ],
    },
  ])
})

test('a range is inserted, renamed and deleted in one request each', async () => {
  const days = [{ date: '2026-11-03', name: 'Urlop' }, { date: '2026-11-04', name: 'Urlop' }]
  await addDaysOff(days)
  await renameDaysOff(['2026-11-03', '2026-11-04'], 'Urlop zimowy')
  await deleteDaysOff(['2026-11-03', '2026-11-04'])
  expect(db.writes).toEqual([
    ['insert', days],
    ['update', { name: 'Urlop zimowy' }, 'date', ['2026-11-03', '2026-11-04']],
    ['delete', 'date', ['2026-11-03', '2026-11-04']],
  ])
})

test('removing days off moves realizations back only for today and later, and the dry run counts what is then saved', async () => {
  vi.useFakeTimers({ now: new Date('2026-11-04T10:00:00'), toFake: ['Date'] })
  db.daysOff = [{ date: '2026-11-03', name: 'Urlop' }, { date: '2026-11-05', name: 'Urlop' }, { date: '2026-11-20', name: 'Inwentaryzacja' }]
  db.quotes = [
    quote('after', [stage('cutting', '2026-11-04', '2026-11-09'), stage('assembly', '2026-11-10', '2026-11-12')]),
    quote('finished', [stage('cutting', '2026-11-04', '2026-11-09', 10)]),
    quote('before', [stage('cutting', '2026-10-26', '2026-10-28')]),
  ]
  const removed = ['2026-11-03', '2026-11-05']

  expect(await countUnshiftForDaysOff(removed)).toBe(1)
  expect(db.rpc.mock.calls.filter(([name]) => name === 'set_stage_dates')).toEqual([])
  expect(daysOffList()).toEqual(db.daysOff)

  db.daysOff = [{ date: '2026-11-20', name: 'Inwentaryzacja' }]
  expect(await unshiftProductionsForDaysOff(removed)).toEqual({ moved: 1, failed: 0 })
  expect(db.rpc.mock.calls.filter(([name]) => name === 'set_stage_dates').map(([, args]) => args)).toEqual([
    {
      p_id: 'after',
      p_stages: [
        { stage: 'cutting', planned_start: '2026-11-04', planned_end: '2026-11-06' },
        { stage: 'assembly', planned_start: '2026-11-09', planned_end: '2026-11-10' },
      ],
    },
  ])
  expect(await countUnshiftForDaysOff(['2026-11-03'])).toBe(0)
})
