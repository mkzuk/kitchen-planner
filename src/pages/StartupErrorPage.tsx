export default function StartupErrorPage({ onRetry = () => window.location.reload() }: { onRetry?: () => void }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
      <div role="alert" className="rounded-xl bg-bez-jasny p-8 shadow-sm">
        <h1 className="font-serif text-2xl font-bold">Nie udało się uruchomić aplikacji</h1>
        <p className="mb-6 mt-2 text-drewno-jasne">Brak połączenia z serwerem lub serwer nie jest jeszcze skonfigurowany. Spróbuj ponownie za chwilę.</p>
        <button type="button" onClick={onRetry} className="rounded-lg bg-akcent px-5 py-3 text-na-akcencie transition hover:brightness-110">
          Spróbuj ponownie
        </button>
      </div>
    </main>
  )
}
