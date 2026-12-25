export type AdminCredentials = { email: string; password: string }

export function parseExtraAdmins(value: string | undefined): AdminCredentials[] {
  if (!value?.trim()) return []
  return value.split(',').map((entry) => {
    const trimmed = entry.trim()
    const separator = trimmed.indexOf(':')
    const email = separator === -1 ? trimmed : trimmed.slice(0, separator)
    const password = separator === -1 ? '' : trimmed.slice(separator + 1)
    if (!password) throw new Error(`EXTRA_ADMINS: brak hasła dla ${email}`)
    return { email, password }
  })
}
