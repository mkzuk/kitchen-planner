import type { ReactNode } from 'react'
import { Link } from 'react-router'

export default function PasswordLayout({ title, back, children }: { title: string; back: { to: string; label: string }; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
      <div className="rounded-xl bg-bez-jasny p-8 shadow-sm">
        <h1 className="mb-6 font-serif text-2xl font-bold">{title}</h1>
        {children}
        <Link to={back.to} className="mt-4 inline-block text-sm text-drewno-jasne hover:text-akcent">{back.label}</Link>
      </div>
    </main>
  )
}

export const fieldClass = 'mb-4 w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
export const labelClass = 'mb-1 block text-sm text-drewno-jasne'
export const submitClass = 'w-full rounded-md bg-akcent py-2 font-medium text-na-akcencie transition hover:brightness-110 disabled:opacity-60'
