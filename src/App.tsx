import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { SettingsProvider } from './context/SettingsContext.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { CartProvider } from './context/CartContext.tsx';
import { ActiveBuyingRoomProvider } from './context/ActiveBuyingRoomContext.tsx';
import { OperationsProvider } from './context/OperationsContext.tsx';
import { AdminCrmProvider } from './context/AdminCrmContext.tsx';
import { CreditProvider } from './context/CreditContext.tsx';
import { PublicLayout } from './layouts/PublicLayout.tsx';
import { HomePage } from './pages/public/HomePage.tsx';
import { CatalogPage } from './pages/public/CatalogPage.tsx';
import { AuthPage } from './pages/public/AuthPage.tsx';
import { PortalGuard } from './components/auth/PortalGuard.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import { CookieConsentBanner } from './components/ui/CookieConsentBanner.tsx';

// Lazy-loaded secondary storefront pages (shrinks initial JS bundle for Nigerian mobile networks)
const ProductDetailPage = lazy(() =>
  import('./pages/public/ProductDetailPage.tsx').then((m) => ({ default: m.ProductDetailPage }))
);
const GroupPoolPage = lazy(() =>
  import('./pages/public/GroupPoolPage.tsx').then((m) => ({ default: m.GroupPoolPage }))
);
const BuyingGroupsPage = lazy(() =>
  import('./pages/public/BuyingGroupsPage.tsx').then((m) => ({ default: m.BuyingGroupsPage }))
);
const GiftClaimPage = lazy(() =>
  import('./pages/public/GiftClaimPage.tsx').then((m) => ({ default: m.GiftClaimPage }))
);
const PayForMePage = lazy(() =>
  import('./pages/public/PayForMePage.tsx').then((m) => ({ default: m.PayForMePage }))
);
const VendorStorePage = lazy(() =>
  import('./pages/public/VendorStorePage.tsx').then((m) => ({ default: m.VendorStorePage }))
);
const OnboardingPage = lazy(() =>
  import('./pages/public/OnboardingPage.tsx').then((m) => ({ default: m.OnboardingPage }))
);
const CreditPage = lazy(() =>
  import('./pages/public/CreditPage.tsx').then((m) => ({ default: m.CreditPage }))
);
const LegalPage = lazy(() =>
  import('./pages/public/LegalPage.tsx').then((m) => ({ default: m.LegalPage }))
);
const AppLayout = lazy(() =>
  import('./layouts/AppLayout.tsx').then((m) => ({ default: m.AppLayout }))
);
const AccountWalletPage = lazy(() =>
  import('./pages/app/AccountWalletPage.tsx').then((m) => ({ default: m.AccountWalletPage }))
);

// Lazy-loaded authenticated portals (public shoppers never download vendor/rider/admin bundles)
const VendorPortalPage = lazy(() =>
  import('./pages/vendor/VendorPortalPage.tsx').then((m) => ({ default: m.VendorPortalPage }))
);
const RiderPortalPage = lazy(() =>
  import('./pages/rider/RiderPortalPage.tsx').then((m) => ({ default: m.RiderPortalPage }))
);
const AdminLayout = lazy(() =>
  import('./layouts/AdminLayout.tsx').then((m) => ({ default: m.AdminLayout }))
);
const AdminDashboardPage = lazy(() =>
  import('./pages/admin/AdminDashboardPage.tsx').then((m) => ({ default: m.AdminDashboardPage }))
);
const AdminModerationPage = lazy(() =>
  import('./pages/admin/AdminModerationPage.tsx').then((m) => ({ default: m.AdminModerationPage }))
);
const AdminCrmPage = lazy(() =>
  import('./pages/admin/AdminCrmPage.tsx').then((m) => ({ default: m.AdminCrmPage }))
);
const AdminMessagesPage = lazy(() =>
  import('./pages/admin/AdminMessagesPage.tsx').then((m) => ({ default: m.AdminMessagesPage }))
);
const AdminMarketingPage = lazy(() =>
  import('./pages/admin/AdminMarketingPage.tsx').then((m) => ({ default: m.AdminMarketingPage }))
);
const AdminCreditPage = lazy(() =>
  import('./pages/admin/AdminCreditPage.tsx').then((m) => ({ default: m.AdminCreditPage }))
);
const AdminSecurityPage = lazy(() =>
  import('./pages/admin/AdminSecurityPage.tsx').then((m) => ({ default: m.AdminSecurityPage }))
);
const AdminSettingsPage = lazy(() =>
  import('./pages/admin/AdminSettingsPage.tsx').then((m) => ({ default: m.AdminSettingsPage }))
);
const AdminPaymentsPage = lazy(() =>
  import('./pages/admin/AdminPaymentsPage.tsx').then((m) => ({ default: m.AdminPaymentsPage }))
);
const AdminLogisticsPage = lazy(() =>
  import('./pages/admin/AdminLogisticsPage.tsx').then((m) => ({ default: m.AdminLogisticsPage }))
);

const PortalLoader: React.FC = () => (
  <div className="mx-auto max-w-6xl px-4 py-12">
    <div className="animate-pulse space-y-4">
      <div className="h-10 w-64 rounded-lg bg-surface-soft" />
      <div className="h-56 rounded-2xl border border-line bg-surface" />
    </div>
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export const App: React.FC = () => (
  <ErrorBoundary>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <SettingsProvider>
            <OperationsProvider>
              <AdminCrmProvider>
                <CreditProvider>
                  <CartProvider>
                    <ActiveBuyingRoomProvider>
                      <BrowserRouter>
                      <Suspense fallback={<PortalLoader />}>
                        <Routes>
                          {/* 1. Public Storefront & Unified Auth/Onboarding */}
                          <Route element={<PublicLayout />}>
                            <Route path="/" element={<HomePage />} />
                            <Route path="/catalog" element={<CatalogPage />} />
                            <Route path="/catalog/:slug" element={<ProductDetailPage />} />
                            <Route path="/group" element={<GroupPoolPage />} />
                            <Route path="/group/:poolCode" element={<GroupPoolPage />} />
                            <Route path="/rooms" element={<BuyingGroupsPage />} />
                            <Route path="/rooms/:inviteCode" element={<BuyingGroupsPage />} />
                            <Route path="/gift/:giftCode" element={<GiftClaimPage />} />
                            <Route path="/pay-for-me/:code" element={<PayForMePage />} />
                            <Route path="/store/:vendorSlug" element={<VendorStorePage />} />
                            <Route path="/auth" element={<AuthPage />} />
                            <Route path="/onboarding" element={<OnboardingPage />} />
                            <Route path="/join" element={<OnboardingPage />} />
                            <Route path="/finance" element={<CreditPage />} />
                            <Route path="/credit" element={<Navigate to="/finance" replace />} />
                            <Route path="/legal" element={<Navigate to="/legal/privacy" replace />} />
                            <Route path="/legal/:docType" element={<LegalPage />} />
                            <Route
                              path="/sell"
                              element={<Navigate to="/onboarding?role=trader" replace />}
                            />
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
                          </Route>

                          {/* 2. Dedicated Full-Height Buyer Account Workspace */}
                          <Route path="/account" element={<AppLayout />}>
                            <Route index element={<AccountWalletPage />} />
                          </Route>

                          {/* 3. Dedicated Full-Height Admin Console Workspace */}
                          <Route
                            path="/admin"
                            element={
                              <PortalGuard requiredPortal="admin">
                                <AdminLayout />
                              </PortalGuard>
                            }
                          >
                            <Route index element={<AdminDashboardPage />} />
                            <Route path="moderation" element={<AdminModerationPage />} />
                            <Route path="crm" element={<AdminCrmPage />} />
                            <Route path="messages" element={<AdminMessagesPage />} />
                            <Route path="marketing" element={<AdminMarketingPage />} />
                            <Route path="credit" element={<AdminCreditPage />} />
                            <Route path="payments" element={<AdminPaymentsPage />} />
                            <Route path="logistics" element={<AdminLogisticsPage />} />
                            <Route path="settings" element={<AdminSettingsPage />} />
                            <Route path="security" element={<AdminSecurityPage />} />
                          </Route>

                          <Route path="*" element={<Navigate to="/" replace />} />
                        </Routes>
                      </Suspense>
                      <CookieConsentBanner />
                    </BrowserRouter>
                    </ActiveBuyingRoomProvider>
                  </CartProvider>
                </CreditProvider>
              </AdminCrmProvider>
            </OperationsProvider>
          </SettingsProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </ErrorBoundary>
);
