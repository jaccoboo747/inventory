import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import {
  ErrorScreen,
  LoadingScreen,
  NoAccessScreen,
  SignInScreen,
  UnconfiguredScreen,
} from '../features/auth/AuthScreens';
import { InventoryPage } from '../features/inventory/InventoryPage';
import { ItemDetailPage } from '../features/inventory/ItemDetailPage';
import { AddItemPage } from '../features/add-item/AddItemPage';
import { EditItemPage } from '../features/add-item/EditItemPage';
import { CategoriesPage } from '../features/categories/CategoriesPage';
import { HistoryPage } from '../features/history/HistoryPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { CatalogPage } from '../features/catalog/CatalogPage';
import { SharedCatalogPage } from '../features/catalog/SharedCatalogPage';
import { ToastProvider } from '../ui/Toast';
import { ErrorPage, NotFoundPage } from './ErrorPage';
import { Layout } from './Layout';
import { useSession } from './session-context';
import { SessionProvider } from './SessionProvider';
import { StoreProvider } from './StoreProvider';
import { UpdatePrompt } from './UpdatePrompt';

// The scanner pulls in the ZXing WASM loader; load it on demand.
const ScanPage = lazy(() => import('../features/add-item/ScanPage'));

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <ErrorPage />,
    children: [
      { path: '/', element: <InventoryPage /> },
      { path: '/item/:id', element: <ItemDetailPage /> },
      { path: '/item/:id/edit', element: <EditItemPage /> },
      { path: '/add', element: <AddItemPage /> },
      {
        path: '/scan',
        element: (
          <Suspense fallback={<LoadingScreen />}>
            <ScanPage />
          </Suspense>
        ),
      },
      { path: '/categories', element: <CategoriesPage /> },
      { path: '/history', element: <HistoryPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '/catalog', element: <CatalogPage /> },
      { path: '/shared-catalog', element: <SharedCatalogPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

function Gate() {
  const { session, retry } = useSession();
  switch (session.status) {
    case 'unconfigured':
      return <UnconfiguredScreen />;
    case 'loading':
      return <LoadingScreen />;
    case 'signedOut':
      return <SignInScreen error={session.error} />;
    case 'denied':
      return <NoAccessScreen email={session.user.email} />;
    case 'error':
      return <ErrorScreen message={session.message} onRetry={retry} />;
    case 'ready':
      return (
        <StoreProvider key={session.hid}>
          <RouterProvider router={router} />
        </StoreProvider>
      );
  }
}

export function App() {
  return (
    <ToastProvider>
      <SessionProvider>
        <Gate />
      </SessionProvider>
      <UpdatePrompt />
    </ToastProvider>
  );
}
