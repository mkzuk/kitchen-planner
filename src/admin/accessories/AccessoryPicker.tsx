type Option = { id: string; name: string; is_active: boolean; type_id?: string; type_name?: string }

export type PickedAccessory = { type_id: string; accessory_id: string }

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pl')

const typeOfAccessory = (accessories: Option[], id: string) => accessories.find((a) => a.id === id)?.type_id ?? ''

// A type is picked first; the accessory list then offers only accessories of that type.
export default function AccessoryPicker({ n, accessories, value, onChange, className, ids, noun = 'akcesorium' }: {
  n: number
  accessories: Option[]
  value: PickedAccessory
  onChange: (value: PickedAccessory) => void
  className: string
  ids?: { type: string; accessory: string }
  noun?: string
}) {
  const types = [...new Map(accessories.filter((a) => a.type_id).map((a) => [a.type_id!, { id: a.type_id!, name: a.type_name ?? '—' }])).values()].sort(byName)
  const type = value.type_id || typeOfAccessory(accessories, value.accessory_id)
  const offered = accessories.filter((a) => a.type_id === type).sort(byName)
  return (
    <>
      <select
        id={ids?.type}
        aria-label={`Typ ${noun} ${n}`}
        value={type}
        onChange={(e) => onChange({ type_id: e.target.value, accessory_id: typeOfAccessory(accessories, value.accessory_id) === e.target.value ? value.accessory_id : '' })}
        className={`${className} max-w-40`}
      >
        <option value="">— typ —</option>
        {types.map((t) => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
      </select>
      <select id={ids?.accessory} aria-label={`${noun[0].toUpperCase()}${noun.slice(1)} ${n}`} value={value.accessory_id} disabled={!type} onChange={(e) => onChange({ type_id: type, accessory_id: e.target.value })} className={className}>
        <option value="">— wybierz —</option>
        {offered.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
    </>
  )
}
