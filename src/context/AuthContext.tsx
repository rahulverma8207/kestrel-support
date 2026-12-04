import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, setAuthToken } from '../services/api';
import { AuthUser } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  adminBootstrapped: boolean;
  refreshStatus: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  bootstrapAdmin: (params: {
    name: string;
    email: string;
    password: string;
    organizationName?: string;
  }) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [adminBootstrapped, setAdminBootstrapped] = useState(true);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await api.get('/auth/status');
      setAdminBootstrapped(Boolean(res.data.adminBootstrapped));
    } catch {
      // ignore transient startup
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const login = async (email: string, password: string) => {
    const res = await api.post('/auth/login', { email, password });
    setAuthToken(res.data.token);
    setUser(res.data.user);
  };

  const register = async (name: string, email: string, password: string) => {
    const res = await api.post('/auth/register', { name, email, password });
    setAuthToken(res.data.token);
    setUser(res.data.user);
  };

  const bootstrapAdmin = async (params: {
    name: string;
    email: string;
    password: string;
    organizationName?: string;
  }) => {
    const res = await api.post('/auth/bootstrap-admin', params);
    setAuthToken(res.data.token);
    setUser(res.data.user);
    setAdminBootstrapped(true);
  };

  const logout = () => {
    setAuthToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        adminBootstrapped,
        refreshStatus,
        login,
        register,
        bootstrapAdmin,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
