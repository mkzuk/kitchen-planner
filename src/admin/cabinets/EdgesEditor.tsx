import { Fragment } from 'react'
import { bandingMetres, bandingRows, EDGE_ELEMENTS, MAX_EDGES, type CabinetModelEdges, type EdgeOverrides } from './model/edgeBanding'

const smallInput = 'rounded-md border border-slad bg-pole px-2 py-1 focus:outline-2 focus:outline-akcent'

export default function EdgesEditor({ model, edges, setEdges, defaultsHint = 'Domyślnie według typu szafki.' }: { model: CabinetModelEdges; edges: EdgeOverrides; setEdges: (edges: EdgeOverrides) => void; defaultsHint?: string }) {
  const rows = bandingRows(model, edges).filter((r, i, all) => all.findIndex((o) => o.key === r.key) === i)
  const metres = bandingMetres(model, edges)
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm text-drewno-jasne">Okleiny</legend>
      <p className="text-xs text-drewno-jasne">Liczba oklejonych krawędzi wzdłuż każdego wymiaru elementu (0–2). {defaultsHint}</p>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 text-sm">
        {rows.map((r) => (
          <Fragment key={r.key}>
            <span>{r.name}</span>
            {EDGE_ELEMENTS[r.key].dims.map((dim, i) => (
              <label key={dim} className="flex items-center gap-1 text-xs text-drewno-jasne">
                {dim}
                <select
                  aria-label={`${r.name} — ${dim}`}
                  value={r.edges[i]}
                  onChange={(e) => setEdges({ ...edges, [r.key]: r.edges.map((n, j) => (j === i ? Number(e.target.value) : n)) })}
                  className={smallInput}
                >
                  {Array.from({ length: MAX_EDGES + 1 }, (_, n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
            ))}
          </Fragment>
        ))}
      </div>
      <p className="text-sm">{`razem ${metres.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mb`}</p>
    </fieldset>
  )
}
