import { Fragment, useState, type ReactNode } from 'react'
import { formatPrice, parsePrice } from '../accessories/price'
import { grossPrice } from '../dictionary/vat'
import { sheetsNeeded } from '../plates/sheet'
import type { PlateCategory } from '../plates/api'
import { plural } from '../production/model/stageView'
import type { CustomCabinet, FrozenPrices, QuoteFields, QuoteItem, QuotePanel, QuoteService } from './api'
import { clientPrice, withWaste, type MaterialLine } from './model/quoteTotals'
import { MATERIAL_ROLES, ROLE_LABELS, type MaterialRole } from './model/materials'
import { accessoriesFor, frontOfferFor, panelsFor, platePricesFor, pricedWorktop, serviceQuantity, totalsFor, type QuoteRefs } from './quoteRefs'
import { GROUP_LABELS } from './model/groups'
import PanelTitle from './PanelTitle'
import { panelBodyId } from './useCollapsedPanels'

const money = (v: number) => Math.round(v * 100) / 100
const sum = (lines: MaterialLine[], key: 'net' | 'gross') => lines.reduce((a, l) => a + l[key], 0)
const MISSING = {
  carcass: 'Nie wybrano płyty — wybierz ją w Ustawieniach projektu.',
  back: 'Nie wybrano materiału pleców — wybierz go w Ustawieniach projektu.',
  front: 'Nie wybrano materiału frontów — wybierz go w Ustawieniach projektu.',
  drawer: 'Nie wybrano płyty szuflad — wybierz ją w Ustawieniach projektu.',
}
const amount = (v: number, digits = 2) => v.toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: 2 })
const moneyCell = 'tabular-nums md:p-2 md:text-right'
const grossCell = `${moneyCell} font-semibold before:text-xs before:font-normal before:text-drewno-jasne before:content-['Brutto_'] md:before:content-none`
const netCell = `${moneyCell} text-right before:text-xs before:font-normal before:text-drewno-jasne before:content-['Netto_'] md:before:content-none`

function Row({ label, details, net, gross, strong = false }: { label: string; details: ReactNode; net: number; gross: number; strong?: boolean }) {
  return (
    <tr className={`grid grid-cols-2 gap-x-3 gap-y-1 border-b border-slad/50 py-2 md:table-row ${strong ? 'rounded-md bg-bez px-2 text-lg font-semibold md:px-0' : ''}`}>
      <th scope="row" className={`col-span-2 text-left md:p-2 ${strong ? '' : 'font-medium'}`}>{label}</th>
      <td className="col-span-2 text-sm md:p-2">{details}</td>
      <td className={grossCell}>{formatPrice(gross)}</td>
      <td className={netCell}>{formatPrice(net)}</td>
    </tr>
  )
}

function ProjectPrice({ name, value, placeholder, onChange }: { name: string; value: number | undefined; placeholder: number; onChange: (price: number | null) => void }) {
  const shown = value === undefined ? '' : value.toFixed(2).replace('.', ',')
  const [text, setText] = useState(shown)
  const [invalid, setInvalid] = useState(false)
  const commit = () => {
    if (!text.trim()) return (setInvalid(false), onChange(null))
    const price = parsePrice(text)
    setInvalid(price === null)
    if (price !== null) onChange(price)
  }
  return (
    <input
      aria-label={`Cena w projekcie: ${name}`}
      aria-invalid={invalid}
      inputMode="decimal"
      value={text}
      placeholder={placeholder.toFixed(2).replace('.', ',')}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      className={`w-24 rounded-md border bg-pole px-1 py-0.5 text-right tabular-nums ${invalid ? 'border-blad' : 'border-slad'}`}
    />
  )
}

export default function Summary({ fields, items, custom = [], services = [], panels: extraPanels = [], refs, frozen, draft, setCoefficient, setDiscount, setCommission, priceLocked, readOnly, canOverridePrices = false, onAccessoryPrice, onReplaceAccessory, collapsed = false, onToggle }: {
  fields: QuoteFields
  items: Pick<QuoteItem, 'cabinet_id' | 'height_mm'>[]
  custom?: CustomCabinet[]
  services?: QuoteService[]
  panels?: QuotePanel[]
  refs: QuoteRefs
  frozen: FrozenPrices | null
  draft: { coefficient: string; discount_pct: string; architect_commission_pct: string }
  setCoefficient: (v: string) => void
  setDiscount: (v: string) => void
  setCommission: (v: string) => void
  priceLocked: boolean
  readOnly: boolean
  canOverridePrices?: boolean
  onAccessoryPrice?: (accessoryId: string, price: number | null) => void
  onReplaceAccessory?: (drawer: boolean, from: string, to: string) => void
  collapsed?: boolean
  onToggle?: () => void
}) {
  const [showAccessories, setShowAccessories] = useState(false)
  const [showPanels, setShowPanels] = useState(false)
  const [showGroups, setShowGroups] = useState(false)
  const t = totalsFor(fields, items, refs, frozen, custom, services, extraPanels)
  const accessories = accessoriesFor(fields, items, refs, frozen, custom)
  const overrides = fields.accessory_prices ?? {}
  const dictionaryPrice = new Map(accessoriesFor({ ...fields, accessory_prices: {} }, items, refs, frozen, custom).map((a) => [a.accessory_id, a.price]))
  const accessoryById = new Map(refs.accessories.map((a) => [a.id, a]))
  const replace = readOnly ? undefined : onReplaceAccessory
  const sameType = (id: string) => {
    const type = accessoryById.get(id)?.type_id
    return type ? refs.accessories.filter((a) => a.is_active && a.type_id === type && a.id !== id).sort((a, b) => a.name.localeCompare(b.name, 'pl')) : []
  }
  const panels = panelsFor(fields, items, refs, frozen, custom, extraPanels)
  const offer = fields.offer_mode === 'fronts' ? frontOfferFor(fields, items, refs, frozen, custom, services, extraPanels) : null
  const discountPct = fields.discount_pct ?? 0
  const commissionPct = fields.architect_commission_pct ?? 0
  const client = clientPrice(t, discountPct, commissionPct)
  const afterDiscount = { net: money(client.net - client.commission_net), gross: money(client.gross - client.commission_gross) }
  const pct = (v: number) => String(v).replace('.', ',')
  const minus = (v: number) => `−${formatPrice(v)}`
  const plateOf = (id: string) => refs.plates.find((p) => p.id === id)
  const prices = platePricesFor(fields, refs, frozen)
  const waste = fields.plate_waste_pct ?? 0
  const plateArea = (m2: number, price: number, toSize = false) =>
    `${amount(m2)} m²${waste > 0 && !toSize ? ` + ${pct(waste)} % zapasu = ${amount(withWaste(m2, waste))} m²` : ''} × ${formatPrice(price)}/m² netto`
  const sheets = (m2: number, plate: PlateCategory) => {
    const n = sheetsNeeded(withWaste(m2, waste), plate)
    return `≈ ${n} ${plural(n, 'arkusz', 'arkusze', 'arkuszy')} (${plate.sheet_length_mm} × ${plate.sheet_width_mm})`
  }
  const byRole = Object.fromEntries(MATERIAL_ROLES.map((r) => [r, t.materials.filter((l) => l.role === r)])) as Record<MaterialRole, MaterialLine[]>
  const materialLine = (l: MaterialLine) => {
    const found = l.plate_id ? plateOf(l.plate_id) : undefined
    const head = `${l.cut_count} szt. · ${amount(l.m2)} m²`
    if (!found) {
      return <span key={`${l.role}-none`} className="block">{head} <span className="block text-blad">{MISSING[l.role]}</span></span>
    }
    return (
      <span key={`${l.role}-${found.id}`} className="block">
        {`${l.cut_count} szt. · ${plateArea(l.m2, prices[found.id].price, found.no_banding)}`}{' '}
        <span className={muted}>{`${found.name} · ${found.no_banding ? 'na wymiar' : sheets(l.m2, found)}`}</span>
      </span>
    )
  }
  const worktop = pricedWorktop(fields, refs, frozen)
  const pieces = accessories.reduce((sum, a) => sum + a.quantity, 0)
  const muted = 'block text-xs text-drewno-jasne'
  return (
    <section aria-label="Podsumowanie" className="flex flex-col gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
      {onToggle ? (
        <PanelTitle id="summary" name="Podsumowanie" collapsed={collapsed} onToggle={onToggle} hint={`Cena dla klienta: ${formatPrice(client.gross)} brutto`} />
      ) : (
        <h2 className="font-serif text-xl font-bold">Podsumowanie</h2>
      )}
      <div id={panelBodyId('summary')} hidden={collapsed} className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table aria-label="Podsumowanie projektu" className="block w-full text-left md:table">
          <thead className="hidden border-b border-slad text-sm text-drewno-jasne md:table-header-group">
            <tr>
              <th className="p-2 font-normal">Pozycja</th>
              <th className="p-2 font-normal">Szczegóły</th>
              <th className="p-2 text-right font-normal">Brutto</th>
              <th className="p-2 text-right font-normal">Netto</th>
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            <Row
              label="Korpus"
              net={money(sum(byRole.carcass, 'net') + t.custom_plates.reduce((a, cp) => a + cp.net, 0))}
              gross={money(sum(byRole.carcass, 'gross') + t.custom_plates.reduce((a, cp) => a + cp.gross, 0))}
              details={
                <>
                  {byRole.carcass.map(materialLine)}
                  {!fields.plate_category_id && byRole.carcass.length === 0 && <span className="block text-blad">{MISSING.carcass}</span>}
                  {t.custom_plates.map((cp) => {
                    const found = plateOf(cp.plate_id)
                    return (
                      <span key={cp.plate_id} className={muted}>
                        {`Elementy dodatkowe: ${cp.cut_count} szt. · ${plateArea(cp.plate_m2, prices[cp.plate_id]?.price ?? 0)} · ${found ? `${found.name} · ${sheets(cp.plate_m2, found)}` : '—'}`}
                      </span>
                    )
                  })}{' '}
                  {panels.length > 0 && (
                    <button onClick={() => setShowPanels((v) => !v)} aria-expanded={showPanels} className="block text-xs text-akcent hover:underline">
                      {showPanels ? 'Ukryj formatki' : 'Pokaż formatki'}
                    </button>
                  )}
                </>
              }
            />
            {byRole.back.length > 0 && <Row label={ROLE_LABELS.back} net={money(sum(byRole.back, 'net'))} gross={money(sum(byRole.back, 'gross'))} details={<>{byRole.back.map(materialLine)}</>} />}
            {byRole.front.length > 0 && <Row label={ROLE_LABELS.front} net={money(sum(byRole.front, 'net'))} gross={money(sum(byRole.front, 'gross'))} details={<>{byRole.front.map(materialLine)}</>} />}
            {byRole.drawer.length > 0 && <Row label={ROLE_LABELS.drawer} net={money(sum(byRole.drawer, 'net'))} gross={money(sum(byRole.drawer, 'gross'))} details={<>{byRole.drawer.map(materialLine)}</>} />}
            {showPanels && (
              <tr className="block md:table-row">
                <td colSpan={4} className="block overflow-x-auto bg-bez/40 p-2 md:table-cell">
                  <table aria-label="Formatki w projekcie" className="w-full text-left text-sm">
                    <thead className="text-xs text-drewno-jasne">
                      <tr>
                        <th className="p-1 font-normal">Formatka</th>
                        <th className="p-1 font-normal">Wymiar (mm)</th>
                        <th className="p-1 text-right font-normal">Gr.</th>
                        <th className="p-1 text-right font-normal">Szt.</th>
                        <th className="p-1 text-right font-normal">m²</th>
                        <th className="p-1 font-normal">Szafki</th>
                        <th className="p-1 text-right font-normal">Brutto</th>
                        <th className="p-1 text-right font-normal">Netto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {panels.map((p, i) => (
                        <tr key={i} className={`border-t border-slad/30 ${p.plate ? '' : 'text-drewno-jasne'}`}>
                          <td className="p-1">{p.name}</td>
                          <td className="whitespace-nowrap p-1 tabular-nums">{`${amount(p.a, 0)} × ${amount(p.b, 0)}`}</td>
                          <td className="p-1 text-right tabular-nums">{p.thickness ?? '—'}</td>
                          <td className="p-1 text-right tabular-nums">{p.quantity}</td>
                          <td className="p-1 text-right tabular-nums">{amount(p.m2)}</td>
                          <td className="p-1 tabular-nums">{p.cabinets.join(', ')}</td>
                          <td className="whitespace-nowrap p-1 text-right font-medium tabular-nums">{p.gross === null ? '—' : formatPrice(p.gross)}</td>
                          <td className="whitespace-nowrap p-1 text-right tabular-nums">{p.net === null ? '—' : formatPrice(p.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-1 text-xs text-drewno-jasne">Szafki: numery z tabeli szafek. Płyty cieńsze niż 16 mm (np. HDF) nie są liczone do ceny płyty. Cena w wierszu Formatki liczy się z łącznej powierzchni zaokrąglonej do 0,01 m², więc może różnić się od sumy wierszy o kilka groszy.{waste > 0 ? ` Ceny formatek są bez zapasu płyty; wiersze Korpus, Plecy i Fronty doliczają ${pct(waste)} % zapasu.` : ''}</p>
                </td>
              </tr>
            )}
            <Row
              label="Akcesoria"
              net={t.accessories_net}
              gross={t.accessories_gross}
              details={
                <>
                  <span>{`Pozycji: ${accessories.length} · sztuk: ${pieces} · w tym akcesoria szuflad: ${formatPrice(t.drawer_accessories_net)} netto`}</span>{' '}
                  {accessories.length > 0 && (
                    <button onClick={() => setShowAccessories((v) => !v)} aria-expanded={showAccessories} className="block text-xs text-akcent hover:underline">
                      {showAccessories ? 'Ukryj akcesoria' : 'Pokaż akcesoria'}
                    </button>
                  )}
                </>
              }
            />
            {showAccessories && (
              <tr className="block md:table-row">
                <td colSpan={4} className="block overflow-x-auto bg-bez/40 p-2 md:table-cell">
                  <table aria-label="Akcesoria w projekcie" className="w-full text-left text-sm">
                    <thead className="text-xs text-drewno-jasne">
                      <tr>
                        <th className="p-1 font-normal">Akcesorium</th>
                        <th className="p-1 font-normal">Typ</th>
                        <th className="p-1 font-normal">Szafki</th>
                        <th className="p-1 text-right font-normal">Ilość</th>
                        <th className="p-1 text-right font-normal">Cena jedn.</th>
                        <th className="p-1 text-right font-normal">Brutto</th>
                        <th className="p-1 text-right font-normal">Netto</th>
                        {replace && <th className="p-1 font-normal">Zamiana</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {accessories.map((a) => {
                        const unitGross = formatPrice(grossPrice(a.price, accessoryById.get(a.accessory_id)?.vat_rate ?? 23))
                        return (
                        <tr key={`${a.drawer}:${a.accessory_id}`} className="border-t border-slad/30">
                          <td className="p-1">
                            {a.name}
                            {a.drawer && (
                              <>
                                {' '}
                                <span className="rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">szuflady</span>
                              </>
                            )}
                          </td>
                          <td className="p-1">{accessoryById.get(a.accessory_id)?.type_name ?? '—'}</td>
                          <td className="p-1 tabular-nums">{a.cabinets.join(', ')}</td>
                          <td className="p-1 text-right tabular-nums">{a.quantity}</td>
                          <td className="p-1 text-right tabular-nums">
                            {canOverridePrices && !readOnly && onAccessoryPrice ? (
                              <>
                                <ProjectPrice key={overrides[a.accessory_id] ?? ''} name={a.name} value={overrides[a.accessory_id]} placeholder={dictionaryPrice.get(a.accessory_id) ?? a.price} onChange={(price) => onAccessoryPrice(a.accessory_id, price)} />
                                <span className="block text-xs text-drewno-jasne">{`brutto ${unitGross}`}</span>
                              </>
                            ) : (
                              <>
                                {overrides[a.accessory_id] !== undefined && <span className="mr-1 rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">cena projektu</span>}
                                <span className="font-medium">{unitGross}</span>{' '}
                                <span className="block text-xs text-drewno-jasne">{`netto ${formatPrice(a.price)}`}</span>
                              </>
                            )}
                          </td>
                          <td className="p-1 text-right font-medium tabular-nums">{formatPrice(a.gross)}</td>
                          <td className="p-1 text-right tabular-nums">{formatPrice(a.net)}</td>
                          {replace && (
                            <td className="p-1">
                              {sameType(a.accessory_id).length > 0 && (
                                <select
                                  aria-label={`Zamień akcesorium ${a.drawer ? 'szuflad ' : ''}${a.name}`}
                                  value=""
                                  onChange={(e) => e.target.value && replace(a.drawer, a.accessory_id, e.target.value)}
                                  className="w-56 rounded-md border border-slad bg-pole px-1 py-0.5"
                                >
                                  <option value="">Zamień na…</option>
                                  {sameType(a.accessory_id).map((o) => (
                                    <option key={o.id} value={o.id}>{o.name}</option>
                                  ))}
                                </select>
                              )}
                            </td>
                          )}
                        </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </td>
              </tr>
            )}
            {t.plinth_m2 > 0 && (
              <Row
                label="Cokół"
                net={t.plinth_net}
                gross={t.plinth_gross}
                details={
                  <>
                    {`${amount(t.plinth_length_m, 0)} mb × ${fields.plinth_height_mm} mm = ${amount(t.plinth_m2)} m²${fields.front_plate_id ? `${waste > 0 ? ` (płyta + ${pct(waste)} % zapasu = ${amount(withWaste(t.plinth_m2, waste))} m²)` : ''} · płyta frontów` : ''}`}
                    {!fields.front_plate_id && <span className="block text-blad">{MISSING.front}</span>}
                  </>
                }
              />
            )}
            <Row
              label="Oklejanie"
              net={t.banding_net}
              gross={t.banding_gross}
              details={`${amount(t.banding_m)} mb × (${amount(fields.edge_banding_price ?? 0)} + ${amount(fields.pvc_edge_price ?? 0)}) zł/mb netto`}
            />
            <Row label="Cięcie" net={t.cutting_net} gross={t.cutting_gross} details={`${t.cutting_count} szt. × ${amount(fields.panel_cutting_price ?? 0)} zł netto`} />
            {(fields.thick_banding_m ?? 0) > 0 && (
              <Row
                label="Oklejanie 36 mm"
                net={t.thick_banding_net}
                gross={money(t.thick_banding_net * (1 + (fields.services_vat_rate ?? 23) / 100))}
                details={`${amount(fields.thick_banding_m ?? 0)} mb × ${amount(fields.thick_banding_price ?? 0)} zł/mb netto`}
              />
            )}
            {(fields.panel_gluing_m2 ?? 0) > 0 && (
              <Row
                label="Sklejanie formatek"
                net={t.gluing_net}
                gross={money(t.gluing_net * (1 + (fields.services_vat_rate ?? 23) / 100))}
                details={`${amount(fields.panel_gluing_m2 ?? 0)} m² × ${amount(fields.panel_gluing_price ?? 0)} zł/m² netto`}
              />
            )}
            {(fields.worktop_joints ?? 0) > 0 && (
              <Row
                label="Łączenie blatów (pasówka)"
                net={t.worktop_joints_net}
                gross={money(t.worktop_joints_net * (1 + (fields.services_vat_rate ?? 23) / 100))}
                details={`${fields.worktop_joints} szt. × ${amount(fields.worktop_joint_price ?? 0)} zł netto`}
              />
            )}
            {t.extra_services.map((s, i) => (
              <Row
                key={`${i}-${s.service_id}`}
                label={s.name}
                net={s.net}
                gross={s.gross}
                details={
                  <>
                    {`${serviceQuantity(s)} × ${formatPrice(s.price)} netto`}
                    {s.note && <> <span className={muted}>{s.note}</span></>}
                  </>
                }
              />
            ))}
            <Row
              label="Blat"
              net={t.worktop_net}
              gross={t.worktop_gross}
              details={
                worktop ? (
                  `${worktop.name} · ${amount(fields.worktop_m, 0)} mb × ${formatPrice(worktop.price)}/mb netto`
                ) : (
                  <span className="text-blad">Nie wybrano blatu.</span>
                )
              }
            />
            <Row label="Suma kosztów" net={t.base_net} gross={t.base_gross} details={<span className="text-drewno-jasne">przed współczynnikiem</span>} />
            <Row
              label="Cena dla klienta (× współczynnik)"
              net={t.net}
              gross={t.gross}
              strong={discountPct === 0 && commissionPct === 0}
              details={
                <span className="flex flex-col items-start gap-2 text-base font-normal">
                  <span className="flex items-center gap-2 whitespace-nowrap">
                  <label htmlFor="quote-coefficient" className="text-sm text-drewno-jasne">Współczynnik projektu</label>
                  <input
                    id="quote-coefficient"
                    inputMode="decimal"
                    value={draft.coefficient}
                    disabled={readOnly || priceLocked}
                    onChange={(e) => setCoefficient(e.target.value)}
                    className="w-24 rounded-md border border-slad bg-pole px-3 py-1 focus:outline-2 focus:outline-akcent disabled:opacity-70"
                  />
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                  <span className="flex items-center gap-2 whitespace-nowrap">
                  <label htmlFor="quote-discount" className="text-sm text-drewno-jasne">Rabat dla klienta (%)</label>
                  <input
                    id="quote-discount"
                    inputMode="decimal"
                    value={draft.discount_pct}
                    disabled={readOnly || priceLocked}
                    onChange={(e) => setDiscount(e.target.value)}
                    className="w-20 rounded-md border border-slad bg-pole px-3 py-1 focus:outline-2 focus:outline-akcent disabled:opacity-70"
                  />
                  </span>
                  <span className="flex items-center gap-2 whitespace-nowrap">
                  <label htmlFor="quote-commission" className="text-sm text-drewno-jasne">Prowizja architekta (%)</label>
                  <input
                    id="quote-commission"
                    inputMode="decimal"
                    value={draft.architect_commission_pct}
                    disabled={readOnly || priceLocked}
                    onChange={(e) => setCommission(e.target.value)}
                    className="w-20 rounded-md border border-slad bg-pole px-3 py-1 focus:outline-2 focus:outline-akcent disabled:opacity-70"
                  />
                  </span>
                  </span>
                </span>
              }
            />
            {discountPct > 0 && (
              <>
                <tr className="grid grid-cols-2 gap-x-3 gap-y-1 border-b border-slad/50 py-2 md:table-row">
                  <th scope="row" className="col-span-2 text-left font-medium md:p-2">{`Rabat ${String(discountPct).replace('.', ',')}%`}</th>
                  <td className="col-span-2 text-sm text-drewno-jasne md:p-2">od ceny dla klienta</td>
                  <td className={grossCell}>{minus(client.discount_gross)}</td>
                  <td className={netCell}>{minus(client.discount_net)}</td>
                </tr>
                <Row label="Cena po rabacie" net={afterDiscount.net} gross={afterDiscount.gross} strong={commissionPct === 0} details={<span className="text-drewno-jasne">dla klienta</span>} />
              </>
            )}
            {commissionPct > 0 && (
              <>
                <Row label={`Prowizja architekta (${pct(commissionPct)}%)`} net={client.commission_net} gross={client.commission_gross} details={<span className="text-drewno-jasne">{discountPct > 0 ? 'od ceny po rabacie' : 'od ceny dla klienta'}</span>} />
                <Row label="Cena dla klienta z prowizją" net={client.net} gross={client.gross} strong details={<span className="text-drewno-jasne">w ofercie</span>} />
              </>
            )}
            {fields.offer_mode === 'fronts' && offer && (
              <Row
                label="Oferta z cennika frontów"
                strong
                net={offer.net_after_discount}
                gross={offer.gross}
                details={
                  <>
                    {offer.lines.map((l) => (
                      <span key={l.label} className="block">
                        {l.m2 !== null ? `${l.label}: ${amount(l.m2)} m² × ${formatPrice(l.price!)}/m² netto` : `${l.label}: ${formatPrice(money(l.net / fields.coefficient))} × ${pct(fields.coefficient)}`}
                      </span>
                    ))}
                    {offer.discount_net > 0 && <span className="block">{`Rabat ${pct(discountPct)}%: −${formatPrice(offer.discount_net)} netto`}</span>}
                    {offer.missing.length > 0 && <span className="block text-blad">{`Wybierz rodzaj frontu dla grup: ${offer.missing.map((g) => GROUP_LABELS[g]).join(', ')}`}</span>}
                    {t.base_net > 0 && (
                      <span className="block text-drewno-jasne">{`koszt netto ${formatPrice(t.base_net)} · efektywny współczynnik ${(offer.net_after_discount / t.base_net).toFixed(2).replace('.', ',')}`}</span>
                    )}
                  </>
                }
              />
            )}
          </tbody>
        </table>
      </div>
      <div>
        <button onClick={() => setShowGroups((v) => !v)} aria-expanded={showGroups} className="text-sm text-akcent hover:underline">
          {showGroups ? 'Ukryj szafki' : 'Pokaż szafki'}
        </button>
        {showGroups && (
          <div className="mt-2 overflow-x-auto rounded-md bg-bez/40 p-2">
            <table aria-label="Szafki w projekcie — podsumowanie" className="w-full text-left text-sm">
              <thead className="text-xs text-drewno-jasne">
                <tr>
                  <th className="p-1 font-normal">Szafki</th>
                  <th className="p-1 text-right font-normal">Liczba</th>
                  <th className="p-1 text-right font-normal">Formatki (szt.)</th>
                  <th className="p-1 text-right font-normal">Płyta (m²)</th>
                  <th className="p-1 text-right font-normal">Akcesoria netto</th>
                  <th className="p-1 text-right font-normal">Płyta netto</th>
                  <th className="p-1 text-right font-normal">Razem netto</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['Standardowe', t.groups.standard],
                    ['Elementy dodatkowe', t.groups.custom],
                  ] as const
                ).map(([label, g]) => (
                  <Fragment key={label}>
                    <tr className="border-t border-slad/30">
                      <td className="p-1">{label}</td>
                      <td className="p-1 text-right tabular-nums">{g.cabinets}</td>
                      <td className="p-1 text-right tabular-nums">{g.cut_count}</td>
                      <td className="p-1 text-right tabular-nums">{amount(g.plate_m2)}</td>
                      <td className="whitespace-nowrap p-1 text-right tabular-nums">{formatPrice(g.accessories_net)}</td>
                      <td className="whitespace-nowrap p-1 text-right tabular-nums">{formatPrice(g.plate_net)}</td>
                      <td className="whitespace-nowrap p-1 text-right font-medium tabular-nums">{formatPrice(g.net)}</td>
                    </tr>
                    {g.plates.length > 1 &&
                      g.plates.map((p) => (
                        <tr key={`${label}-${p.plate_id}`} className="text-xs text-drewno-jasne">
                          <td className="p-1 pl-4" colSpan={3}>{`↳ ${plateOf(p.plate_id === 'project' ? (fields.plate_category_id ?? '') : p.plate_id)?.name ?? '—'}`}</td>
                          <td className="p-1 text-right tabular-nums">{`${amount(p.m2)} m²`}</td>
                          <td className="p-1" />
                          <td className="whitespace-nowrap p-1 text-right tabular-nums">{formatPrice(p.net)}</td>
                          <td className="p-1" />
                        </tr>
                      ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-drewno-jasne">Standardowe: ze słownika i utworzone w projekcie. Elementy dodatkowe: dowolne akcesoria, szuflady i formatki. Blat liczy się osobno.</p>
          </div>
        )}
      </div>
      <p className="text-xs text-drewno-jasne">
        {`Ceny z dnia ${fields.price_date.split('-').reverse().join('.')}. Cena dla klienta = suma kosztów × współczynnik. Brutto wg stawek VAT pozycji słownika.`}
      </p>
      </div>
    </section>
  )
}
