'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setAccessToken } from './api';

interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
}
interface AuthCtx {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    fullName: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>(null as any);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const client = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const bootstrap = useCallback(async () => {
    try {
      // Try to mint a fresh access token from the refresh cookie.
      const res = await api.post<{ user: AuthUser; accessToken: string }>(
        '/v1/auth/refresh',
        {},
        false,
      );
      setAccessToken(res.accessToken);
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const start = setTimeout(bootstrap, 0);
    return () => clearTimeout(start);
  }, [bootstrap]);

  const login = async (email: string, password: string) => {
    const res = await api.post<{ user: AuthUser; accessToken: string }>(
      '/v1/auth/login',
      { email, password },
      false,
    );
    setAccessToken(res.accessToken);
    setUser(res.user);
  };

  const register = async (
    email: string,
    password: string,
    fullName: string,
  ) => {
    const res = await api.post<{ user: AuthUser; accessToken: string }>(
      '/v1/auth/register',
      { email, password, fullName },
      false,
    );
    setAccessToken(res.accessToken);
    setUser(res.user);
  };

  const logout = async () => {
    await api.post('/v1/auth/logout', {}).catch(() => {});
    client.clear();
    setAccessToken(null);
    setUser(null);
  };

  return (
    <Ctx.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </Ctx.Provider>
  );
}
