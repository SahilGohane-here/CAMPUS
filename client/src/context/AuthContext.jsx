import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { apiRequest, refreshAccessToken, setAccessToken, getAccessToken } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [noAuthMode, setNoAuthMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [socket, setSocket] = useState(null);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem('campus_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('campus_theme', darkMode ? 'dark' : 'light');
    } catch {}
  }, [darkMode]);

  const initSession = useCallback(async () => {
    setLoading(true);
    try {
      const refreshed = await refreshAccessToken();
      if (refreshed?.user) {
        setUser(refreshed.user);
        setNoAuthMode(false);
        return;
      }
      // If server has NO_AUTH=true enabled, automatically enter guest session without login screen
      try {
        const guest = await apiRequest('/auth/guest', { retryOnAuth: false });
        if (guest?.user) {
          setAccessToken(guest.accessToken);
          setUser(guest.user);
          setNoAuthMode(true);
          return;
        }
      } catch {
        // Normal auth mode active: fall through to AuthPage
      }
      setUser(null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    initSession();
  }, [initSession]);

  useEffect(() => {
    const token = getAccessToken();
    if (!user || !token) {
      if (socket) {
        socket.disconnect();
        setSocket(null);
      }
      return;
    }

    const socketUrl = import.meta.env.VITE_SOCKET_URL || window.location.origin;
    const s = io(socketUrl, {
      auth: { token },
      withCredentials: true,
      transports: ['polling', 'websocket'],
      reconnectionAttempts: 5,
    });
    setSocket(s);

    return () => {
      s.disconnect();
    };
  }, [user?.id]);

  const login = async (identifier, password) => {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: { identifier, password },
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  };

  const register = async (payload) => {
    const data = await apiRequest('/auth/register', {
      method: 'POST',
      body: payload,
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    await apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken(null);
    setUser(null);
  };

  const refreshProfile = async () => {
    const data = await apiRequest('/profile/me');
    setUser(data.user);
    return data.user;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        noAuthMode,
        loading,
        socket,
        darkMode,
        toggleDarkMode: () => setDarkMode((d) => !d),
        login,
        register,
        logout,
        refreshProfile,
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
