import { Link } from 'react-router'

const tileBase = 'flex items-center gap-3 rounded-lg px-5 py-4 text-lg'

function InactiveTile({ icon, label }: { icon: string; label: string }) {
  return (
    <div data-role-tile className={`${tileBase} bg-bez text-drewno-jasne cursor-not-allowed`}>
      <span aria-hidden>{icon}</span>
      <span>{label}</span>
      <span className="ml-auto text-sm">wkrótce</span>
    </div>
  )
}

function ActiveTile({ icon, label }: { icon: string; label: string }) {
  return (
    <Link to="/admin/logowanie" data-role-tile className={`${tileBase} bg-akcent text-na-akcencie transition hover:brightness-110`}>
      <span aria-hidden>{icon}</span>
      <span>{label}</span>
    </Link>
  )
}

export default function StartPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
      <div className="rounded-xl bg-bez-jasny p-8 shadow-sm">
        <h1 className="font-serif text-3xl font-bold">Konfigurator mebli</h1>
        <p className="mb-6 mt-1 text-drewno-jasne">Kto korzysta?</p>
        <div className="flex flex-col gap-3">
          <ActiveTile icon="🔑" label="Manager" />
          <ActiveTile icon="🪚" label="Stolarz" />
          <InactiveTile icon="🏠" label="Klient" />
        </div>
      </div>
    </main>
  )
}
