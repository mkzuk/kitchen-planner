import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useGrants } from '../../permissions/grants'
import { formatPrice } from '../accessories/price'
import { NoPermission } from '../Allowed'
import { allows } from '../menu'
import { effectiveCabinet, typeLabel } from '../cabinets/cabinetLib'
import { getCompanyProfile, hasCompanyData, type CompanyProfile } from '../company/api'
import { getQuote, type Quote } from './api'
import CompanyHeader from './CompanyHeader'
import { formatDate, formatDay } from './dates'
import { cabinetHeight, clientPrice } from './model/quoteTotals'
import { WALL_LABELS } from './model/room'
import { accessoriesFor, frontOfferFor, pricedWorktop, serviceQuantity, totalsFor, useQuoteRefs, type QuoteRefs } from './quoteRefs'
import type { RoomViews } from './room/roomViews'
import { quoteSceneItems, wallsWithCabinets } from './room/sceneItems'
import { legAccessoryIds } from '../cabinets/model/legs'

const money = (v: number) => Math.round(v * 100) / 100
const amount = (v: number) => v.toLocaleString('pl-PL', { maximumFractionDigits: 2 })
const buttonClass = 'rounded-md px-3 py-1 text-sm border border-slad hover:bg-bez'
const cell = 'border-b border-slad/50 px-2 py-1.5'

function Table({ label, head, children }: { label: string; head?: string[]; children: ReactNode }) {
  return (
    <table aria-label={label} className="w-full text-left text-sm">
      {head && (
        <thead className="text-xs text-drewno-jasne">
          <tr>
            {head.map((h, i) => (
              <th key={i} className={`px-2 py-1 font-normal ${i === head.length - 1 ? 'text-right' : ''}`}>{h}</th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>{children}</tbody>
    </table>
  )
}

type ViewsState = { status: 'loading' } | { status: 'ready'; views: RoomViews } | { status: 'failed' }

function useRoomViews(enabled: boolean, quote: Quote | null, refs: QuoteRefs | null): ViewsState | null {
  const request = useMemo(() => (enabled && quote && refs ? { quote, refs } : null), [enabled, quote, refs])
  const [result, setResult] = useState<{ request: object; state: ViewsState } | null>(null)
  useEffect(() => {
    if (!request) return
    const { quote, refs } = request
    let ignore = false
    import('./room/roomViews')
      .then(({ renderRoomViews }) => {
        const items = quoteSceneItems(quote, new Map(refs.cabinets.map((c) => [c.id, c])), legAccessoryIds(refs.accessories))
        return renderRoomViews({ room: { width_mm: quote.room_width_mm, length_mm: quote.room_length_mm }, height_mm: quote.room_height_mm, items, walls: wallsWithCabinets(items) })
      })
      .then(
        (views) => !ignore && setResult({ request, state: { status: 'ready', views } }),
        () => !ignore && setResult({ request, state: { status: 'failed' } }),
      )
    return () => {
      ignore = true
    }
  }, [request])
  if (!request) return null
  return result?.request === request ? result.state : { status: 'loading' }
}

function mergedAccessories(lines: { accessory_id: string; name: string; quantity: number }[]) {
  const merged = new Map<string, { accessory_id: string; name: string; quantity: number }>()
  for (const l of lines) {
    const seen = merged.get(l.accessory_id)
    merged.set(l.accessory_id, { accessory_id: l.accessory_id, name: l.name, quantity: (seen?.quantity ?? 0) + l.quantity })
  }
  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

function Figure({ src, caption, width, height }: { src: string; caption: string; width: number; height: number }) {
  return (
    <figure className="mb-6 break-inside-avoid">
      <img src={src} alt={caption} width={width} height={height} className="h-auto w-full rounded-md border border-slad/50 bg-white" />
      <figcaption className="mt-1 text-sm text-drewno-jasne">{caption}</figcaption>
    </figure>
  )
}

export default function QuoteOfferPage() {
  const { id } = useParams()
  const { refs, error: refsError } = useQuoteRefs()
  const [quote, setQuote] = useState<Quote | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [today] = useState(() => formatDate(new Date().toISOString()))
  const [company, setCompany] = useState<CompanyProfile | null>(null)
  const [companyError, setCompanyError] = useState(false)
  const grants = useGrants()
  const [print3d, setPrint3d] = useState(false)
  const [printAccessories, setPrintAccessories] = useState(false)
  const views = useRoomViews(print3d, quote, refs)

  useEffect(() => {
    if (id) getQuote(id).then(setQuote, (e: Error) => setLoadError(e.message))
  }, [id])

  useEffect(() => {
    getCompanyProfile().then(setCompany, () => setCompanyError(true))
  }, [])

  if (loadError) return <p className="text-blad">{loadError}</p>
  if (refsError) return <p className="text-blad">Nie udało się wczytać słowników. Odśwież stronę.</p>
  if (!quote || !refs) return <p className="text-drewno-jasne">Ładowanie…</p>
  if (!allows(grants, 'quotes.view_all') && !(allows(grants, 'quotes.print_own') && quote.author === grants.email)) return <NoPermission />

  const custom = quote.custom_cabinets ?? []
  const services = quote.services ?? []
  const t = totalsFor(quote, quote.items, refs, quote.frozen_prices, custom, services, quote.panels ?? [])
  const discount = quote.discount_pct ?? 0
  const commission = quote.architect_commission_pct ?? 0
  const client = clientPrice(t, discount, commission)
  const share = 1 + commission / 100
  const worktop = pricedWorktop(quote, refs, quote.frozen_prices)
  const byId = new Map(refs.cabinets.map((c) => [c.id, c]))
  const byFronts = quote.offer_mode === 'fronts' ? frontOfferFor(quote, quote.items, refs, quote.frozen_prices, custom, services, quote.panels ?? []) : null
  const joints = quote.worktop_joints ?? 0
  const worktopLabel = worktop?.name ?? 'Blat'
  const worktopQuantity = [worktop && quote.worktop_m > 0 && `${amount(quote.worktop_m)} mb`, joints > 0 && `pasówka ${joints} szt.`].filter(Boolean).join(' · ')
  const factor = quote.coefficient * share
  const worktopNet = t.worktop_net + t.worktop_joints_net
  const worktopGross = t.worktop_gross + t.worktop_joints_net * (1 + (quote.services_vat_rate ?? 23) / 100)
  const restNet = t.base_net - worktopNet - t.extra_services_net
  const cabinetGross = (net: number) => money((restNet > 0 ? (net * (t.base_gross - worktopGross - t.extra_services_gross)) / restNet : net) * factor)
  const target = clientPrice(t, 0, commission).gross
  const costLines = [
    t.groups.standard.cabinets > 0 && ['Szafki kuchenne wg projektu', `${t.groups.standard.cabinets} szt.`, cabinetGross(t.groups.standard.net)],
    t.groups.custom.cabinets > 0 && ['Elementy dodatkowe', `${t.groups.custom.cabinets} szt.`, cabinetGross(t.groups.custom.net)],
    ...t.extra_services.filter((s) => s.net > 0).map((s) => [s.name, serviceQuantity(s), money(s.net * (1 + s.vat_rate / 100) * factor)]),
    worktopQuantity && [worktopLabel, worktopQuantity, money(worktopGross * factor)],
  ].filter((l): l is [string, string, number] => !!l)
  // The first line takes the remainder, so the lines add up to the client gross exactly.
  if (costLines.length) costLines[0][2] = money(target - costLines.slice(1).reduce((s, l) => s + l[2], 0))
  const quantityOf = (label: string) => (label === worktopLabel ? worktopQuantity : `${t.groups.custom.cabinets} szt.`)
  const lines: [string, string, number][] = byFronts
    ? byFronts.lines.map((l) => [l.label, l.m2 !== null ? `${amount(l.m2)} m²` : (l.quantity ?? quantityOf(l.label)), l.gross])
    : costLines
  const total = byFronts ? { gross: money(byFronts.lines.reduce((s, l) => s + l.gross, 0)), due: byFronts.gross, net: byFronts.net_after_discount } : { gross: target, due: client.gross, net: client.net }
  const summary: [string, string][] = [
    ['Razem brutto', formatPrice(total.gross)],
    ...(discount > 0 ? ([[`Rabat ${String(discount).replace('.', ',')}%`, `−${formatPrice(money(total.gross - total.due))}`]] as [string, string][]) : []),
    ['Do zapłaty brutto', formatPrice(total.due)],
  ]
  const accessoryLines = printAccessories ? mergedAccessories(accessoriesFor(quote, quote.items, refs, quote.frozen_prices, custom)) : []

  return (
    <article className="mx-auto max-w-3xl rounded-xl bg-bez-jasny p-6 shadow-sm print:max-w-none print:rounded-none print:bg-white print:p-0 print:shadow-none">
      <div className="mb-4 flex items-center gap-3 print:hidden">
        <Link to={`/admin/projekty/${quote.id}`} className="mr-auto text-sm text-drewno-jasne hover:underline">← Wróć do projektu</Link>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={printAccessories} onChange={(e) => setPrintAccessories(e.target.checked)} />
          Drukuj akcesoria
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={print3d} onChange={(e) => setPrint3d(e.target.checked)} />
          Drukuj widoki 3D
        </label>
        <button onClick={() => window.print()} disabled={views?.status === 'loading'} className={`${buttonClass} disabled:opacity-50`}>Drukuj</button>
      </div>
      {views?.status === 'failed' && <p role="alert" className="mb-4 text-sm text-blad print:hidden">Nie udało się przygotować widoków 3D.</p>}
      {companyError && <p className="mb-4 text-sm text-blad print:hidden">Nie udało się wczytać danych firmy.</p>}
      {company && hasCompanyData(company) && <CompanyHeader company={company} />}
      <header className="mb-6 flex flex-wrap justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-bold">{`Oferta — ${quote.name}`}</h1>
          <p className="text-sm text-drewno-jasne">{`Data: ${today}`}</p>
          {quote.due_date && <p className="text-sm text-drewno-jasne">{`Termin realizacji: ${formatDay(quote.due_date)}`}</p>}
        </div>
        {(quote.client_name || quote.client_address || quote.client_phone || quote.client_email) && (
          <div className="text-sm">
            <p className="text-xs text-drewno-jasne">Klient</p>
            {quote.client_name && <p className="font-medium">{quote.client_name}</p>}
            {quote.client_address && <p className="whitespace-pre-line">{quote.client_address}</p>}
            {quote.client_phone && <p>{quote.client_phone}</p>}
            {quote.client_email && <p>{quote.client_email}</p>}
          </div>
        )}
      </header>

      <section className="mb-6">
        <Table label="Pozycje oferty" head={['Pozycja', 'Ilość', 'Wartość brutto']}>
          {lines.map(([name, qty, value], i) => (
            <tr key={`${i}-${name}`}>
              <td className={cell}>{name}</td>
              <td className={`${cell} tabular-nums`}>{qty}</td>
              <td className={`${cell} text-right tabular-nums`}>{formatPrice(money(value))}</td>
            </tr>
          ))}
        </Table>
      </section>

      <section className="mb-8 ml-auto max-w-sm">
        <Table label="Podsumowanie oferty">
          {summary.map(([label, value], i) => (
            <tr key={label} className={i === summary.length - 1 ? 'text-base font-semibold' : ''}>
              <td className={cell}>{label}</td>
              <td className={`${cell} text-right tabular-nums`}>{value}</td>
            </tr>
          ))}
          <tr>
            <td colSpan={2} className="px-2 py-1 text-right text-xs text-drewno-jasne tabular-nums">{`w tym netto ${formatPrice(total.net)} · VAT ${formatPrice(money(total.due - total.net))}`}</td>
          </tr>
        </Table>
      </section>

      <section>
        <h2 className="mb-2 font-serif text-lg font-bold">Specyfikacja</h2>
        <Table label="Specyfikacja szafek" head={['#', 'Szafka', 'Typ', 'Wymiary (mm)']}>
          {quote.items.map((item, i) => {
            const found = byId.get(item.cabinet_id)
            if (!found) return null
            const c = effectiveCabinet(found, item)
            return (
              <tr key={i}>
                <td className={`${cell} tabular-nums text-drewno-jasne`}>{i + 1}</td>
                <td className={cell}>{c.labels?.length ? `${c.name} (${c.labels.join(', ')})` : c.name}</td>
                <td className={cell}>{typeLabel(c.cabinet_type)}</td>
                <td className={`${cell} text-right tabular-nums`}>{`${c.width_mm} × ${c.depth_mm} × ${cabinetHeight({ ...c, item_height_mm: item.height_mm }, quote)}`}</td>
              </tr>
            )
          })}
          {custom.map((c, i) => (
            <tr key={`n${i}`}>
              <td className={`${cell} tabular-nums text-drewno-jasne`}>{`N${i + 1}`}</td>
              <td className={cell}>{c.name}</td>
              <td className={cell}>Element dodatkowy</td>
              <td className={`${cell} text-right`}>—</td>
            </tr>
          ))}
        </Table>
      </section>
      {printAccessories && (
        <section className="mt-6 break-inside-avoid">
          <h2 className="mb-2 font-serif text-lg font-bold">Akcesoria</h2>
          {accessoryLines.length ? (
            <Table label="Akcesoria" head={['Akcesorium', 'Ilość']}>
              {accessoryLines.map((a) => (
                <tr key={a.accessory_id}>
                  <td className={cell}>{a.name}</td>
                  <td className={`${cell} text-right tabular-nums`}>{`${a.quantity} szt.`}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-sm text-drewno-jasne">Brak akcesoriów.</p>
          )}
        </section>
      )}
      <p className="mt-6 text-xs text-drewno-jasne">Ceny w złotych. Brutto zawiera VAT według stawek obowiązujących dla poszczególnych materiałów.</p>
      {views && views.status !== 'failed' && (
        <section aria-label="Wizualizacja" className="mt-8 print:mt-0 print:break-before-page">
          <h2 className="mb-2 font-serif text-lg font-bold">Wizualizacja</h2>
          {views.status === 'loading' ? (
            <p className="text-sm text-drewno-jasne">Przygotowuję widoki…</p>
          ) : (
            <>
              <Figure src={views.views.overview} caption="Widok ogólny" width={1600} height={1000} />
              {views.views.walls.map(({ wall, src }) => (
                <Figure key={wall} src={src} caption={`Ściana ${WALL_LABELS[wall]}`} width={1600} height={900} />
              ))}
            </>
          )}
        </section>
      )}
    </article>
  )
}
