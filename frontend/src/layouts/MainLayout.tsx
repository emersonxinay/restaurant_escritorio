import { useEffect } from 'react';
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

  useEffect(() => {
    document.documentElement.classList.toggle('staff-ui', isStaff);
    return () => document.documentElement.classList.remove('staff-ui');
  }, [isStaff]);

  return (
    <div className="flex flex-col min-h-screen overflow-x-hidden">
      <Navbar />
      <main className={`flex-1 max-w-7xl mx-auto w-full ${isStaff ? 'staff-page px-2 sm:px-4 py-2 md:py-6' : 'px-4 py-8 md:py-12'}`}>
        {children}
      </main>
      {!isStaff && <CartPanel />}
      {!isStaff && <Footer />}
    </div>
  );
}
