import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router'
import AccountMenu from '../auth/AccountMenu'
import { COMPANY_PROFILE_SAVED, getCompanyProfile, type CompanyProfile } from './company/api'
import Sidebar from './Sidebar'

function useCompanyBrand() {
  const [company, setCompany] = useState<CompanyProfile | null>(null)
  useEffect(() => {
    let ignore = false
    const load = () => getCompanyProfile().then((p) => !ignore && setCompany(p), () => !ignore && setCompany(null))
    load()
    window.addEventListener(COMPANY_PROFILE_SAVED, load)
    return () => {
      ignore = true
      window.removeEventListener(COMPANY_PROFILE_SAVED, load)
    }
  }, [])
  return company
}

export default function AdminLayout() {
  const company = useCompanyBrand()
  return (
    <div className="min-h-screen">
      <header className="flex min-h-20 flex-wrap print:hidden items-center gap-x-4 gap-y-2 border-b border-slad bg-bez-jasny px-4 py-4">
        <NavLink to="/admin" end className="flex items-center gap-3 text-base font-bold uppercase tracking-[0.14em]">
          {company?.logo ? (
            <img src={company.logo} alt={`Logo ${company.company_name}`.trim()} className="max-h-12 max-w-48 object-contain dark:rounded-md dark:bg-white dark:p-1" />
          ) : (
            <span aria-hidden className="h-7 w-2.5 rounded-sm bg-akcent" />
          )}
          Konfigurator mebli
        </NavLink>
        <AccountMenu />
      </header>
      <div className="mx-auto flex max-w-[90rem] flex-col gap-6 p-4 md:flex-row print:p-0">
        <div className="contents print:hidden">
          <Sidebar />
        </div>
        <main className="min-w-0 flex-1"><Outlet /></main>
      </div>
    </div>
  )
}
