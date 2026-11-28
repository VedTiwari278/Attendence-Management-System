import React from 'react';
import { Box, CssBaseline, ThemeProvider } from '@mui/material';
import { AuthProvider, useAuth } from './context/AuthContext';
import AdminAuthPage from './pages/AdminAuthPage';
import AdminPortal from './pages/AdminPortal';
import cyberTheme from './theme';

function AdminRouter() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <Box className="cyber-bg flex min-h-screen items-center justify-center text-sm text-cyan-200">
        Initializing Admin Console...
      </Box>
    );
  }

  return user ? <AdminPortal /> : <AdminAuthPage />;
}

export default function App() {
  return (
    <ThemeProvider theme={cyberTheme}>
      <CssBaseline />
      <AuthProvider>
        <AdminRouter />
      </AuthProvider>
    </ThemeProvider>
  );
}
