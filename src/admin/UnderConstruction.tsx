export default function UnderConstruction({ title }: { title: string }) {
  return (
    <section>
      <h1 className="font-serif text-2xl font-bold">{title}</h1>
      <p className="mt-4 rounded-lg border border-dashed border-slad bg-bez-jasny p-8 text-center text-drewno-jasne">
        W budowie
      </p>
    </section>
  )
}
