import { Link } from 'react-router'
import { useSignOutToStart } from '../auth/useSignOutToStart'

export default function NoAccessPage() {
  const signOut = useSignOutToStart()

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
      <div className="rounded-xl bg-bez-jasny p-8 shadow-sm">
        <h1 className="font-serif text-2xl font-bold">Brak dostępu</h1>
        <p className="my-4 text-drewno-jasne">To konto nie ma dostępu do panelu.</p>
        <div className="flex flex-wrap items-center gap-4">
          <button onClick={signOut}
            className="rounded-md bg-akcent px-4 py-2 text-na-akcencie hover:brightness-110">
            Wyloguj
          </button>
          <Link to="/konto" className="text-sm text-drewno-jasne hover:text-akcent">Zmień hasło</Link>
        </div>
      </div>
    </main>
  )
}
