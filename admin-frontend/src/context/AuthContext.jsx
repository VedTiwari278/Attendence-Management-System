import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, getToken, setToken } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshMe = async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setOrganization(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest('/api/auth/me');
      if (data.user.role !== 'org_admin' && data.user.role !== 'supervisor') {
        setToken(null);
        setUser(null);
        setOrganization(null);
      } else {
        setUser(data.user);
        setOrganization(data.organization);
      }
    } catch {
      setToken(null);
      setUser(null);
      setOrganization(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshMe();
  }, []);

  const loginSuccess = (authData) => {
    if (authData.user.role !== 'org_admin' && authData.user.role !== 'supervisor') {
      throw new Error(
        'Member/Student/Employee accounts must sign in on the User Portal (http://localhost:5173).'
      );
    }
    setToken(authData.access_token);
    setUser(authData.user);
    setOrganization(authData.organization);
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setOrganization(null);
  };

  const terms = organization?.terminology_config || {
    org_label: 'Organization',
    group_label: 'Group',
    group_plural: 'Groups',
    member_label: 'Member',
    member_plural: 'Members',
    id_label: 'Member ID',
    supervisor_label: 'Manager',
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        terms,
        loading,
        loginSuccess,
        logout,
        refreshMe,
        setOrganization,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
