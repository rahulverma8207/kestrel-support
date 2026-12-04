import { useNavigate } from 'react-router-dom';
import { LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function ProfilePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const avatarSrc =
    user?.role === 'ADMIN'
      ? '/src/assets/images/avatar_admin_lead_1796294297281.jpg'
      : '/src/assets/images/avatar_support_specialist_1796294297472.jpg';

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold">Account Profile</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Your workspace identity, organization scope, and active role permissions.
        </p>
      </div>

      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-6">
        <img
          src={avatarSrc}
          alt={user?.name || 'User avatar'}
          referrerPolicy="no-referrer"
          className="w-20 h-20 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
        />
        <div className="space-y-1.5 flex-1">
          <div className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            {user?.name}
          </div>
          <div className="text-sm text-slate-600 dark:text-slate-400">{user?.email}</div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 pt-1">
            <ShieldCheck className="w-4 h-4" />
            <span>Role: {user?.role} · Organization: {user?.orgId}</span>
          </div>
        </div>
      </div>

      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold">Session Management</div>
          <div className="text-xs text-slate-500 mt-0.5">
            Tokens are stored strictly in application memory and cleared on sign out.
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            logout();
            navigate('/login');
          }}
          className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-2"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );
}
