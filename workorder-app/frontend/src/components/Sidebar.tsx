import { NavLink } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';

const navItems = [
  { to: '/', label: 'Dashboard', icon: '□' },
  { to: '/work-orders/new', label: 'New Work Order', icon: '+' },
  { to: '/mcc', label: 'MCC', icon: '⇪' },
];

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();

  return (
    <aside className="w-64 bg-green-4 text-cream min-h-screen flex flex-col">
      {/* Logo area */}
      <div className="p-6 border-b border-green-3/30">
        <img src="/logo.png" alt="Advantage Solutions" className="h-10 brightness-0 invert" />
        <p className="text-xs text-green-2 mt-1">Work Order Platform</p>
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-4 space-y-1">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-green-3 text-cream'
                  : 'text-green-1/80 hover:bg-green-3/50 hover:text-cream'
              }`
            }
          >
            <span className="text-base">{item.icon}</span>
            {item.label}
          </NavLink>
        ))}
      </nav>

      {/* User info */}
      {user && (
        <div className="p-4 border-t border-green-3/30">
          <p className="text-sm font-medium truncate">{user.name}</p>
          <p className="text-xs text-green-2 truncate">{user.email}</p>
        </div>
      )}
    </aside>
  );
}
