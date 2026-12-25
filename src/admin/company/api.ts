import { db } from '../../lib/db'

export type CompanyProfile = {
  company_name: string
  owner_name: string
  address: string
  phone: string
  email: string
  nip: string
  website: string
  logo: string | null
}

export const EMPTY_COMPANY: CompanyProfile = { company_name: '', owner_name: '', address: '', phone: '', email: '', nip: '', website: '', logo: null }
export const TEXT_FIELDS = ['company_name', 'owner_name', 'address', 'phone', 'email', 'nip', 'website'] as const
const COLUMNS = ['logo', ...TEXT_FIELDS].join(', ')

export const MAX_LOGO_BYTES = 300 * 1024
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']

export const hasCompanyData = (p: CompanyProfile | null) => !!p && (!!p.logo || TEXT_FIELDS.some((k) => p[k].trim() !== ''))

export async function getCompanyProfile(): Promise<CompanyProfile> {
  const { data, error } = await db.from('company_profile').select(COLUMNS).maybeSingle<CompanyProfile>()
  if (error) throw new Error('Nie udało się wczytać danych firmy.')
  return data ?? EMPTY_COMPANY
}

export const COMPANY_PROFILE_SAVED = 'company-profile-saved'

export async function updateCompanyProfile(profile: CompanyProfile): Promise<CompanyProfile> {
  const { data, error } = await db.from('company_profile').update(profile).eq('id', true).select(COLUMNS).single<CompanyProfile>()
  if (error) throw new Error(error.code === '23514' ? 'Logo jest za duże albo ma nieobsługiwany format.' : 'Nie udało się zapisać danych firmy. Spróbuj ponownie.')
  window.dispatchEvent(new Event(COMPANY_PROFILE_SAVED))
  return data
}

export function readLogo(file: File): Promise<string> {
  if (!LOGO_TYPES.includes(file.type)) return Promise.reject(new Error('Logo musi być obrazem PNG, JPG, WebP lub SVG.'))
  if (file.size > MAX_LOGO_BYTES) return Promise.reject(new Error('Logo może mieć najwyżej 300 KB.'))
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('Nie udało się odczytać pliku.'))
    reader.readAsDataURL(file)
  })
}
