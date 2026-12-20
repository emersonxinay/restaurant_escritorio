import { useEffect, useState } from 'react';
import { Navigate, Routes, Route, Link, useLocation } from 'react-router-dom';
import MainLayout from '../layouts/MainLayout';
import api from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import AdminCategoryList from '../components/AdminCategoryList';
import AdminProductList from '../components/AdminProductList';
import AdminDiscountList from '../components/AdminDiscountList';
import AdminOrdersList from '../components/AdminOrdersList';
import AdminReservationsList from '../components/AdminReservationsList';
import AdminStationsList from '../components/AdminStationsList';
import AdminTablesList from '../components/AdminTablesList';
import AdminUsersList from '../components/AdminUsersList';
import AdminAuditLogs from '../components/AdminAuditLogs';
import AnalyticsDashboard from '../components/AnalyticsDashboard';
import AdminPrintersConfig from '../components/AdminPrintersConfig';
import AdminReports from './AdminReports';
import {
  LayoutDashboard,
  BarChart3,
  FolderTree,
  UtensilsCrossed,
  Percent,
  ShoppingBag,
  CalendarDays,
  Flame,
  Armchair,
  Users,
  Wallet,
  Printer,
  FileText,
  ArrowRight,
  Upload,
} from 'lucide-react';

interface DashboardStats {
  categories_count: number;
  products_count: number;
  reservations_count: number;
  users_count: number;
  active_discount?: {
    title: string;
    percentage: number;
  };
}

function AdminDashboard({ stats, loading }: { stats: DashboardStats | null; loading: boolean }) {
  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-xl bg-gray-100 animate-pulse" />
        ))}
      </div>
    );
  }

  if (!stats) return null;

  const kpis = [
    { label: 'Categorías', value: stats.categories_count, to: '/admin/categories', icon: FolderTree, accent: 'text-blue-600 bg-blue-50' },
    { label: 'Productos en Carta', value: stats.products_count, to: '/admin/products', icon: UtensilsCrossed, accent: 'text-emerald-600 bg-emerald-50' },
    { label: 'Reservaciones', value: stats.reservations_count, to: '/admin/reservations', icon: CalendarDays, accent: 'text-violet-600 bg-violet-50' },
    { label: 'Usuarios / Equipo', value: stats.users_count, to: '/admin/users', icon: Users, accent: 'text-amber-600 bg-amber-50' },
  ];

  const quickActions = [
    { title: 'Importar Carta Excel', desc: 'Sube o actualiza platos y precios masivamente', to: '/admin/products', icon: Upload },
    { title: 'Configurar Impresoras', desc: 'IP 80mm/58mm para Caja, Cocina y Barra', to: '/admin/printers', icon: Printer },
    { title: 'Ir a Caja (POS)', desc: 'Apertura, cobros y cierre de turno', to: '/cashier', icon: Wallet },
    { title: 'Abrir Salón / Mesas', desc: 'Tomar pedidos y seguimiento Kanban', to: '/waiter', icon: Armchair },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const IconComp = kpi.icon;
          return (
            <Link
              key={kpi.label}
              to={kpi.to}
              className="group bg-white rounded-xl border border-gray-200 p-5 shadow-sm hover:border-orange-300 hover:shadow-md transition flex items-start justify-between"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{kpi.label}</p>
                <p className="text-3xl font-black text-gray-900 mt-2">{kpi.value}</p>
              </div>
              <div className={`p-2.5 rounded-lg ${kpi.accent}`}>
                <IconComp className="h-5 w-5" />
              </div>
            </Link>
          );
        })}
      </div>

      {stats.active_discount && (
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold uppercase text-orange-700">Promoción Activa</span>
            <p className="text-lg font-bold text-gray-900">
              {stats.active_discount.title} — <span className="text-orange-600">{stats.active_discount.percentage}% OFF</span>
            </p>
          </div>
          <Link to="/admin/discounts" className="text-sm font-semibold text-orange-700 hover:underline">
            Gestionar
          </Link>
        </div>
      )}

      <div>
        <h2 className="text-sm font-bold uppercase tracking-wide text-gray-500 mb-3">Accesos Rápidos</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {quickActions.map((act) => {
            const IconComp = act.icon;
            return (
              <Link
                key={act.title}
                to={act.to}
                className="group bg-white rounded-xl border border-gray-200 p-4 hover:border-orange-400 hover:shadow-sm transition flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5">
                  <div className="p-2.5 rounded-lg bg-gray-100 text-gray-700 group-hover:bg-orange-100 group-hover:text-orange-600 transition">
                    <IconComp className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-gray-900">{act.title}</div>
                    <div className="text-xs text-gray-500">{act.desc}</div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-gray-400 group-hover:text-orange-600 group-hover:translate-x-0.5 transition" />
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const NAV_GROUPS = [
  {
    title: 'General',
    items: [
      { path: '', label: 'Inicio', icon: LayoutDashboard },
      { path: 'analytics', label: 'Analítica', icon: BarChart3 },
      { path: 'reports', label: 'Finanzas y Caja', icon: Wallet },
    ],
  },
  {
    title: 'Carta y Salón',
    items: [
      { path: 'products', label: 'Productos', icon: UtensilsCrossed },
      { path: 'categories', label: 'Categorías', icon: FolderTree },
      { path: 'discounts', label: 'Descuentos', icon: Percent },
      { path: 'orders', label: 'Pedidos', icon: ShoppingBag },
      { path: 'tables', label: 'Mesas', icon: Armchair },
      { path: 'reservations', label: 'Reservas', icon: CalendarDays },
    ],
  },
  {
    title: 'Sistema',
    items: [
      { path: 'stations', label: 'Estaciones (KDS)', icon: Flame },
      { path: 'printers', label: 'Impresoras', icon: Printer },
      { path: 'users', label: 'Usuarios', icon: Users },
      { path: 'audit-logs', label: 'Auditoría', icon: FileText },
    ],
  },
];

export default function Admin() {
  const { isAdmin } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const location = useLocation();

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const response = await api.get('/admin/dashboard');
        setStats(response.data);
      } catch (error) {
        console.error('Error fetching stats:', error);
      } finally {
        setLoading(false);
      }
    };

    if (isAdmin) {
      fetchStats();
    }
  }, [isAdmin]);

  if (!isAdmin) {
    return <Navigate to="/" />;
  }

  const isActive = (path: string) => {
    if (path === '' && (location.pathname === '/admin' || location.pathname === '/admin/')) return true;
    if (path !== '' && location.pathname.startsWith(`/admin/${path}`)) return true;
    return false;
  };

  return (
    <MainLayout>
      <div className="flex flex-col lg:flex-row gap-6">
        <aside className="lg:w-60 flex-shrink-0">
          <div className="bg-white rounded-xl border border-gray-200 p-3 shadow-sm lg:sticky lg:top-20">
            <div className="px-2 pb-3 mb-2 border-b border-gray-100">
              <h1 className="text-base font-black text-gray-900">Panel Administrativo</h1>
              <p className="text-xs text-gray-500">Gestión integral del local</p>
            </div>

            <nav className="space-y-4">
              {NAV_GROUPS.map((group) => (
                <div key={group.title}>
                  <p className="px-2 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    {group.title}
                  </p>
                  <div className="flex lg:flex-col flex-wrap gap-1">
                    {group.items.map((item) => {
                      const IconComp = item.icon;
                      const active = isActive(item.path);
                      return (
                        <Link
                          key={item.path}
                          to={item.path ? `/admin/${item.path}` : '/admin'}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-semibold transition ${
                            active
                              ? 'bg-orange-600 text-white shadow-sm'
                              : 'text-gray-700 hover:bg-gray-100'
                          }`}
                        >
                          <IconComp className="h-4 w-4 flex-shrink-0" />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </div>
        </aside>

        <section className="flex-1 min-w-0">
          <Routes>
            <Route path="/" element={<AdminDashboard stats={stats} loading={loading} />} />
            <Route path="analytics" element={<AnalyticsDashboard />} />
            <Route path="categories" element={<AdminCategoryList />} />
            <Route path="products" element={<AdminProductList />} />
            <Route path="discounts" element={<AdminDiscountList />} />
            <Route path="orders" element={<AdminOrdersList />} />
            <Route path="reservations" element={<AdminReservationsList />} />
            <Route path="stations" element={<AdminStationsList />} />
            <Route path="tables" element={<AdminTablesList />} />
            <Route path="users" element={<AdminUsersList />} />
            <Route path="reports" element={<AdminReports />} />
            <Route path="printers" element={<AdminPrintersConfig />} />
            <Route path="audit-logs" element={<AdminAuditLogs />} />
          </Routes>
        </section>
      </div>
    </MainLayout>
  );
}
