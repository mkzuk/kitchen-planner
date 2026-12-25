import { BrowserRouter, MemoryRouter, Navigate, Route, Routes, useParams } from 'react-router'
import AccessoriesPage from './admin/accessories/AccessoriesPage'
import AccessoryTypesPage from './admin/accessories/AccessoryTypesPage'
import AdminLayout from './admin/AdminLayout'
import DrawersPage from './admin/drawers/DrawersPage'
import UsersPage from './admin/users/UsersPage'
import { Allowed, PanelHome } from './admin/Allowed'
import { LEGACY_REDIRECTS, NEEDS } from './admin/menu'
import PermissionsPage from './admin/settings/PermissionsPage'
import QuoteSettingsPage from './admin/settings/QuoteSettingsPage'
import ClientsPage from './admin/clients/ClientsPage'
import CabinetsPage from './admin/cabinets/CabinetsPage'
import CompanyProfilePage from './admin/company/CompanyProfilePage'
import TrashPage from './admin/trash/TrashPage'
import ModulesPage from './admin/modules/ModulesPage'
import BackupsPage from './admin/backups/BackupsPage'
import QuoteEditorPage from './admin/quotes/QuoteEditorPage'
import QuoteOfferPage from './admin/quotes/QuoteOfferPage'
import QuotesListPage from './admin/quotes/QuotesListPage'
import ProductionPage from './admin/production/ProductionPage'
import GanttPage from './admin/production/GanttPage'
import CalendarPage from './admin/production/CalendarPage'
import ProductionsPage from './admin/production/ProductionsPage'
import NormsPage from './admin/production/NormsPage'
import UnderConstruction from './admin/UnderConstruction'
import SettingsPage from './admin/settings/SettingsPage'
import ServicesPage from './admin/services/ServicesPage'
import RequirePanel from './auth/RequirePanel'
import AdminLoginPage from './pages/AdminLoginPage'
import AccountPage from './pages/AccountPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import NewPasswordPage from './pages/NewPasswordPage'
import StartPage from './pages/StartPage'

type AppProps = { router?: 'browser' | 'memory'; initialPath?: string }

function RenamedSection({ to }: { to: string }) {
  const { '*': rest } = useParams()
  return <Navigate to={`/admin/${to}/${rest ?? ''}`} replace />
}

export default function App({ router = 'browser', initialPath = '/' }: AppProps) {
  const routes = (
    <Routes>
      <Route path="/" element={<StartPage />} />
      <Route path="/admin/logowanie" element={<AdminLoginPage />} />
      <Route path="/konto" element={<AccountPage />} />
      <Route path="/haslo/reset" element={<ForgotPasswordPage />} />
      <Route path="/haslo/nowe" element={<NewPasswordPage />} />
      <Route path="/admin" element={<RequirePanel />}>
        <Route element={<AdminLayout />}>
          <Route index element={<PanelHome />} />
          <Route element={<Allowed requires={NEEDS.quotes} />}>
            <Route path="projekty/aktualne" element={<QuotesListPage onlyActive />} />
            <Route path="projekty/wszystkie" element={<QuotesListPage />} />
            <Route path="projekty/:id" element={<QuoteEditorPage />} />
            <Route path="projekty/:id/oferta" element={<QuoteOfferPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.quotes} module="production" />}>
            <Route path="realizacje" element={<ProductionsPage />} />
            <Route path="realizacje/wszystkie" element={<ProductionsPage all />} />
            <Route path="realizacje/harmonogram" element={<GanttPage />} />
            <Route path="realizacje/kalendarz" element={<CalendarPage />} />
            <Route path="realizacje/:id" element={<ProductionPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.settings} module="production" />}>
            <Route path="realizacje/normy" element={<NormsPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.clients} />}>
            <Route path="klienci" element={<ClientsPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.quoteSettings} />}>
            <Route path="projekty/parametry" element={<QuoteSettingsPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.admin} />}>
            <Route path="uzytkownicy/managerowie" element={<UsersPage role="admin" />} />
            <Route path="uzytkownicy/administratorzy" element={<Navigate to="/admin/uzytkownicy/managerowie" replace />} />
            <Route path="uzytkownicy/klienci" element={<UnderConstruction title="Klienci zewnętrzni" />} />
            <Route path="uzytkownicy/uprawnienia" element={<PermissionsPage />} />
            <Route path="dane-firmy" element={<CompanyProfilePage />} />
            <Route path="kosz" element={<TrashPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.admin} module="backups" />}>
            <Route path="kopia-zapasowa" element={<BackupsPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.superuser} />}>
            <Route path="moduly" element={<ModulesPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.carpenters} />}>
            <Route path="uzytkownicy/stolarze" element={<UsersPage role="stolarz" />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.accessories} />}>
            <Route path="slowniki/akcesoria" element={<AccessoriesPage />} />
            <Route path="slowniki/typy-akcesoriow" element={<AccessoryTypesPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.cabinets} />}>
            <Route path="slowniki/meble" element={<CabinetsPage />} />
            <Route path="slowniki/szuflady" element={<DrawersPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.services} />}>
            <Route path="slowniki/uslugi" element={<ServicesPage />} />
          </Route>
          <Route element={<Allowed requires={NEEDS.settings} />}>
            <Route path="slowniki/parametry" element={<SettingsPage />} />
          </Route>
          <Route path="wyceny/*" element={<RenamedSection to="projekty" />} />
          {Object.entries(LEGACY_REDIRECTS).map(([from, to]) => (
            <Route key={from} path={from} element={<Navigate to={`/admin/${to}`} replace />} />
          ))}
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )

  return router === 'memory'
    ? <MemoryRouter initialEntries={[initialPath]}>{routes}</MemoryRouter>
    : <BrowserRouter>{routes}</BrowserRouter>
}
