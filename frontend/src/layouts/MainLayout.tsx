import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import CartPanel from '../components/CartPanel';
import { useAuth } from '../hooks/useAuth';

interface MainLayoutProps {
  children: React.ReactNode;
}

export default function MainLayout({ children }: MainLayoutProps) {
  const { isAuthenticated, user } = useAuth();
  const isStaff = isAuthenticated && Boolean(user?.role) && user?.role !== 'customer';

  return (
    <div className="flex flex-col min-h-screen overflow-x-hidden">
      <Navbar />
      <main className={`flex-1 max-w-7xl mx-auto w-full px-4 ${isStaff ? 'py-4 md:py-6' : 'py-8 md:py-12'}`}>
        {children}
      </main>
      {!isStaff && <CartPanel />}
      {!isStaff && <Footer />}
    </div>
  );
}
