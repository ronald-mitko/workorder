import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { Dashboard } from './pages/Dashboard';
import { CreateWorkOrder } from './pages/CreateWorkOrder';
import { WorkOrderDetail } from './pages/WorkOrderDetail';
import { EditWorkOrder } from './pages/EditWorkOrder';
import { MCCDashboard } from './pages/MCCDashboard';
import { MCCForm } from './pages/MCCForm';
import { NotFound } from './pages/NotFound';

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <ProtectedRoute>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/work-orders/new" element={<CreateWorkOrder />} />
                <Route path="/work-orders/:id" element={<WorkOrderDetail />} />
                <Route path="/work-orders/:id/edit" element={<EditWorkOrder />} />
                <Route path="/mcc" element={<MCCDashboard />} />
                <Route path="/mcc/new" element={<MCCForm />} />
                <Route path="/mcc/:id/edit" element={<MCCForm />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </ProtectedRoute>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
