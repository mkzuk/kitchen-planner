import type { CompanyProfile } from '../company/api'

export default function CompanyHeader({ company }: { company: CompanyProfile }) {
  const contact = [company.phone, company.email, company.website].filter((v) => v.trim())
  return (
    <section aria-label="Dane firmy" className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-slad pb-4 text-sm print:break-inside-avoid">
      {company.logo && <img src={company.logo} alt={`Logo ${company.company_name}`.trim()} className="max-h-16 max-w-56 object-contain print:max-h-14" />}
      <div>
        {company.company_name && <p className="font-serif text-base font-bold">{company.company_name}</p>}
        {company.owner_name && <p>{company.owner_name}</p>}
        {company.address && <p className="whitespace-pre-line">{company.address}</p>}
      </div>
      {(contact.length > 0 || company.nip) && (
        <div className="sm:ml-auto sm:text-right">
          {contact.map((v) => <p key={v}>{v}</p>)}
          {company.nip && <p>{`NIP ${company.nip}`}</p>}
        </div>
      )}
    </section>
  )
}
