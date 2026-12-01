import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import AppShell from "./components/layout/AppShell.jsx";
import { useAuth } from "./context/AuthContext.jsx";
import { Logo } from "./components/ui/Logo.jsx";

import Landing from "./pages/Landing.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Medicines from "./pages/Medicines.jsx";
import MedicineForm from "./pages/MedicineForm.jsx";
import MedicineDetail from "./pages/MedicineDetail.jsx";
import Schedule from "./pages/Schedule.jsx";
import Stock from "./pages/Stock.jsx";
import Prescriptions from "./pages/Prescriptions.jsx";
import Activity from "./pages/Activity.jsx";
import Health from "./pages/Health.jsx";
import Reports from "./pages/Reports.jsx";
import Family from "./pages/Family.jsx";
import Care from "./pages/Care.jsx";
import Roadmap from "./pages/Roadmap.jsx";
import Settings from "./pages/Settings.jsx";
import NotFound from "./pages/NotFound.jsx";

function BootSplash() {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f6f8fc]">
      <div className="flex flex-col items-center gap-4">
        <div className="animate-pulse"><Logo size={44} /></div>
        <p className="text-xs font-medium text-navy-400">Restoring your session…</p>
      </div>
    </div>
  );
}

function RequireAuth({ children }) {
  const { isAuthenticated, booting } = useAuth();
  const location = useLocation();
  if (booting) return <BootSplash />;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

/** Signed-in users are sent to the app instead of seeing marketing or auth screens. */
function GuestOnly({ children }) {
  const { isAuthenticated, booting } = useAuth();
  if (booting) return <BootSplash />;
  if (isAuthenticated) return <Navigate to="/app" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
      <Route path="/forgot-password" element={<GuestOnly><ForgotPassword /></GuestOnly>} />

      <Route path="/app" element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="medicines" element={<Medicines />} />
        <Route path="medicines/new" element={<MedicineForm />} />
        <Route path="medicines/:id" element={<MedicineDetail />} />
        <Route path="medicines/:id/edit" element={<MedicineForm />} />
        <Route path="schedule" element={<Schedule />} />
        <Route path="stock" element={<Stock />} />
        <Route path="prescriptions" element={<Prescriptions />} />
        <Route path="activity" element={<Activity />} />
        <Route path="health" element={<Health />} />
        <Route path="reports" element={<Reports />} />
        <Route path="family" element={<Family />} />
        <Route path="care" element={<Care />} />
        <Route path="roadmap" element={<Roadmap />} />
        <Route path="settings" element={<Settings />} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
