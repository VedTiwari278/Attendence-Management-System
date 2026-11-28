import React from 'react';
import { Box, CssBaseline, ThemeProvider } from '@mui/material';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthPage from './pages/AuthPage';
import MemberPortal from './pages/MemberPortal';
import cyberTheme from './theme';

function PortalRouter() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <Box className="cyber-bg flex min-h-screen items-center justify-center text-sm text-cyan-200">
        Loading User Biometric Portal...
      </Box>
    );
  }

  if (!user || user.must_change_password) {
    return <AuthPage />;
  }

  return <MemberPortal />;
}

export default function App() {
  return (
    <ThemeProvider theme={cyberTheme}>
      <CssBaseline />
      <AuthProvider>
        <PortalRouter />
      </AuthProvider>
    </ThemeProvider>
  );
}
