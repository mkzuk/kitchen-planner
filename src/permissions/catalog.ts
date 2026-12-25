export const PERMISSIONS = [
  { key: 'carpenters.manage', label: 'Zarządzanie kontami stolarzy', us: '1–4', carpenterDefault: false },
  { key: 'quotes.view_all', label: 'Podgląd i druk wszystkich projektów', us: '5, 6', carpenterDefault: false },
  { key: 'cabinets.edit', label: 'Edycja słownika szafek', us: '7, 8', carpenterDefault: false },
  { key: 'accessories.edit', label: 'Edycja słownika akcesoriów', us: '10', carpenterDefault: false },
  { key: 'services.edit', label: 'Edycja cennika usług', us: 'słownik', carpenterDefault: false },
  { key: 'settings.edit', label: 'Edycja parametrów systemu', us: '9', carpenterDefault: false },
  { key: 'settings.view', label: 'Podgląd parametrów systemu', us: '11', carpenterDefault: true },
  { key: 'quotes.own', label: 'Tworzenie i edycja własnych projektów', us: '13, 16, 18, 19', carpenterDefault: true },
  { key: 'quotes.custom_cabinet', label: 'Element dodatkowy w projekcie', us: '13.3', carpenterDefault: true },
  { key: 'quotes.extra_accessories', label: 'Zmiana akcesoriów szafki w projekcie', us: '13.4', carpenterDefault: true },
  { key: 'quotes.extra_services', label: 'Usługi dodatkowe w projekcie', us: 'cennik usług', carpenterDefault: false },
  { key: 'quotes.margin_discount', label: 'Zmiana marży / rabatu w projekcie', us: 'słownik', carpenterDefault: true },
  { key: 'quotes.print_own', label: 'Drukowanie własnego projektu', us: '17', carpenterDefault: true },
  { key: 'quotes.from_existing', label: 'Projekt na podstawie istniejącego', us: '14', carpenterDefault: false },
  { key: 'quotes.override_accessory_price', label: 'Zmiana ceny akcesorium w projekcie', us: '22', carpenterDefault: false },
  { key: 'settings.own', label: 'Własne parametry systemu', us: '12', carpenterDefault: false },
] as const

export type PermissionKey = (typeof PERMISSIONS)[number]['key']
