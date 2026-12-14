import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { SettingsProvider } from './context/SettingsContext.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { CartProvider } from './context/CartContext.tsx';
import { OperationsProvider } from './context/OperationsContext.tsx';
import { AdminCrmProvider } from './context/AdminCrmContext.tsx';
import { CreditProvider } from './context/CreditContext.tsx';
import { PublicLayout } from './layouts/PublicLayout.tsx';
import { AdminLayout } from './layouts/AdminLayout.tsx';
import { HomePage } from './pages/public/HomePage.tsx';
import { CatalogPage } from './pages/public/CatalogPage.tsx';
import { ProductDetailPage } from './pages/public/ProductDetailPage.tsx';
import { GroupPoolPage } from './pages/public/GroupPoolPage.tsx';
import { GiftClaimPage } from './pages/public/GiftClaimPage.tsx';
import { PayForMePage } from './pages/public/PayForMePage.tsx';
import { VendorStorePage } from './pages/public/VendorStorePage.tsx';
import { AuthPage } from './pages/public/AuthPage.tsx';
import { OnboardingPage } from './pages/public/OnboardingPage.tsx';
import { CreditPage } from './pages/public/CreditPage.tsx';
import { LegalPage } from './pages/public/LegalPage.tsx';
import { PortalGuard } from './components/auth/PortalGuard.tsx';
import { AccountWalletPage } from './pages/app/AccountWalletPage.tsx';
import { VendorPortalPage } from './pages/vendor/VendorPortalPage.tsx';
import { RiderPortalPage } from './pages/rider/RiderPortalPage.tsx';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage.tsx';
import { AdminCrmPage } from './pages/admin/AdminCrmPage.tsx';
import { AdminMessagesPage } from './pages/admin/AdminMessagesPage.tsx';
import { AdminMarketingPage } from './pages/admin/AdminMarketingPage.tsx';
import { AdminCreditPage } from './pages/admin/AdminCreditPage.tsx';
import { AdminSecurityPage } from './pages/admin/AdminSecurityPage.tsx';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage.tsx';
import { AdminPaymentsPage } from './pages/admin/AdminPaymentsPage.tsx';
import { AdminLogisticsPage } from './pages/admin/AdminLogisticsPage.tsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export const App: React.FC = () => (
  <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SettingsProvider>
          <OperationsProvider>
            <AdminCrmProvider>
              <CreditProvider>
                <CartProvider>
                <BrowserRouter>
                  <Routes>
                    <Route element={<PublicLayout />}>
                      <Route path="/" element={<HomePage />} />
                    <Route path="/catalog" element={<CatalogPage />} />
                    <Route path="/catalog/:slug" element={<ProductDetailPage />} />
                    <Route path="/group" element={<GroupPoolPage />} />
                    <Route path="/group/:poolCode" element={<GroupPoolPage />} />
                    <Route path="/gift/:giftCode" element={<GiftClaimPage />} />
                    <Route path="/pay-for-me/:code" element={<PayForMePage />} />
                    <Route path="/store/:vendorSlug" element={<VendorStorePage />} />
                    <Route path="/join" element={<OnboardingPage />} />
                    <Route path="/finance" element={<CreditPage />} />
                    <Route path="/credit" element={<Navigate to="/finance" replace />} />
                    <Route path="/legal" element={<Navigate to="/legal/privacy" replace />} />
                    <Route path="/legal/:docType" element={<LegalPage />} />
                    <Route path="/sell" element={<Navigate to="/join?role=trader" replace />} />
                    <Route path="/auth" element={<AuthPage />} />
                    <Route path="/account" element={<AccountWalletPage />} />
                    <Route
                      path="/vendor"
                      element={
                        <PortalGuard requiredPortal="vendor">
                          <VendorPortalPage />
                        </PortalGuard>
                      }
                    />
                    <Route
                      path="/rider"
                      element={
                        <PortalGuard requiredPortal="rider">
                          <RiderPortalPage />
                        </PortalGuard>
                      }
                    />
                    <Route
                      path="/admin"
                      element={
                        <PortalGuard requiredPortal="admin">
                          <AdminLayout />
                        </PortalGuard>
                      }
                    >
                      <Route index element={<AdminDashboardPage />} />
                      <Route path="crm" element={<AdminCrmPage />} />
                      <Route path="messages" element={<AdminMessagesPage />} />
                      <Route path="marketing" element={<AdminMarketingPage />} />
                      <Route path="payments" element={<AdminPaymentsPage />} />
                      <Route path="credit" element={<AdminCreditPage />} />
                      <Route path="logistics" element={<AdminLogisticsPage />} />
                      <Route path="settings" element={<AdminSettingsPage />} />
                      <Route path="security" element={<AdminSecurityPage />} />
                    </Route>
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Routes>
              </BrowserRouter>
            </CartProvider>
            </CreditProvider>
          </AdminCrmProvider>
        </OperationsProvider>
        </SettingsProvider>
      </AuthProvider>
    </QueryClientProvider>
  </ThemeProvider>
);
