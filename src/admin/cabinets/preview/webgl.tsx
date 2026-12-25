import { Component, type ReactNode } from 'react'

export function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'))
  } catch {
    return false
  }
}

const STALE_CHUNK = /dynamically imported module|Importing a module script failed|not a valid JavaScript MIME type/i

export class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean; stale: boolean }> {
  state = { failed: false, stale: false }
  static getDerivedStateFromError(error: unknown) {
    return { failed: true, stale: STALE_CHUNK.test(String((error as Error)?.message ?? error)) }
  }
  render() {
    if (!this.state.failed) return this.props.children
    if (!this.state.stale) return this.props.fallback
    return (
      <div role="alert" className="flex flex-col items-start gap-2 p-6 text-sm">
        <p>Aplikacja została zaktualizowana — zapisz zmiany i odśwież stronę, aby wczytać widok 3D.</p>
        <button onClick={() => window.location.reload()} className="rounded-md border border-slad px-3 py-1 hover:bg-bez">
          Odśwież stronę
        </button>
      </div>
    )
  }
}
