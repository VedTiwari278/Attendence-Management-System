import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Grid,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ArrowForward from '@mui/icons-material/ArrowForward';
import Key from '@mui/icons-material/Key';
import Person from '@mui/icons-material/Person';
import Shield from '@mui/icons-material/Shield';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function AuthPage() {
  const { user, loginSuccess, refreshMe, logout } = useAuth();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [loginForm, setLoginForm] = useState({ org_slug: '', username: '', password: '' });
  const [pwdForm, setPwdForm] = useState({
    current_password: '',
    new_password: '',
    confirm_password: '',
  });

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(loginForm),
      });
      loginSuccess(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForceChangePassword = async (e) => {
    e.preventDefault();
    setError('');
    if (pwdForm.new_password !== pwdForm.confirm_password) {
      setError('New passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: pwdForm.current_password,
          new_password: pwdForm.new_password,
        }),
      });
      await refreshMe();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (user?.must_change_password) {
    return (
      <Box className="cyber-bg flex min-h-screen items-center justify-center p-4">
        <Paper sx={{ p: 4, width: '100%', maxWidth: 440, borderRadius: '6px' }}>
          <Stack spacing={2.5}>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Key color="primary" fontSize="large" />
              <Box>
                <Typography variant="h6">Set Your Personal Password</Typography>
                <Typography variant="caption" color="text.secondary">
                  First-time security step for @{user.username}
                </Typography>
              </Box>
            </Stack>

            {error && <Alert severity="error">{error}</Alert>}

            <Box component="form" onSubmit={handleForceChangePassword}>
              <Stack spacing={2}>
                <TextField
                  label="Temporary Password (from Admin)"
                  type="password"
                  required
                  fullWidth
                  value={pwdForm.current_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, current_password: e.target.value })}
                />
                <TextField
                  label="New Password"
                  type="password"
                  required
                  inputProps={{ minLength: 6 }}
                  fullWidth
                  value={pwdForm.new_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, new_password: e.target.value })}
                />
                <TextField
                  label="Confirm New Password"
                  type="password"
                  required
                  inputProps={{ minLength: 6 }}
                  fullWidth
                  value={pwdForm.confirm_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirm_password: e.target.value })}
                />
                <Stack direction="row" spacing={1.5}>
                  <Button variant="outlined" onClick={logout}>
                    Logout
                  </Button>
                  <Button type="submit" fullWidth variant="contained" disabled={loading}>
                    {loading ? 'Updating...' : 'Update & Continue'}
                  </Button>
                </Stack>
              </Stack>
            </Box>
          </Stack>
        </Paper>
      </Box>
    );
  }

  return (
    <Box className="cyber-bg flex min-h-screen w-full items-center justify-center px-2 py-4 sm:px-6 sm:py-8">
      <Grid container spacing={{ xs: 2.5, md: 4 }} sx={{ width: '100%' }} alignItems="center">
        <Grid item xs={12} md={5}>
          <Stack spacing={2}>
            <Chip
              icon={<Person sx={{ fontSize: 16 }} />}
              label="MEMBER BIOMETRIC PORTAL"
              sx={{
                alignSelf: 'flex-start',
                bgcolor: 'rgba(0, 229, 255, 0.12)',
                color: '#67e8f9',
                border: '1px solid rgba(0, 229, 255, 0.35)',
                fontWeight: 700,
              }}
            />
            <Typography
              variant="h3"
              sx={{
                fontWeight: 800,
                background: 'linear-gradient(90deg, #f8fafc 0%, #00e5ff 60%, #818cf8 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
              }}
            >
              OmniAttend AI
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.7 }}>
              Sign in with the <strong className="text-white">Organization Code, ID &amp; Password</strong> given by your organization to complete 5-angle facial scanning and mark AI biometric attendance.
            </Typography>
            <Paper sx={{ p: 2 }}>
              <Stack direction="row" spacing={1} alignItems="center">
                <Shield color="primary" fontSize="small" />
                <Typography variant="caption" color="primary" fontWeight={700}>
                  ADMIN / ORGANIZATION PORTAL
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, overflowWrap: 'anywhere' }}>
                Admins register &amp; manage teams at{' '}
                <span className="font-mono text-cyan-300">http://localhost:5174</span>
              </Typography>
            </Paper>
          </Stack>
        </Grid>

        <Grid item xs={12} md={7}>
          <Paper sx={{ p: { xs: 2, sm: 3, md: 4 }, borderRadius: '6px' }}>
            <Typography variant="h5" gutterBottom>
              Member Sign In
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 3 }}>
              Employee &bull; Student &bull; Coaching Learner &bull; Library Member
            </Typography>

            {error && (
              <Alert severity="error" sx={{ mb: 2.5 }}>
                {error}
              </Alert>
            )}

            <Box component="form" onSubmit={handleLogin}>
              <Stack spacing={2.5}>
                <TextField
                  label="Organization Code (Slug)"
                  placeholder="e.g. sunrise-public-school"
                  required
                  fullWidth
                  value={loginForm.org_slug}
                  onChange={(e) => setLoginForm({ ...loginForm, org_slug: e.target.value })}
                />
                <TextField
                  label="Member ID / Username"
                  placeholder="e.g. mem-0001"
                  required
                  fullWidth
                  value={loginForm.username}
                  onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                />
                <TextField
                  label="Password"
                  type="password"
                  required
                  fullWidth
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                />
                <Button
                  type="submit"
                  variant="contained"
                  size="large"
                  disabled={loading}
                  endIcon={<ArrowForward />}
                >
                  {loading ? 'Signing In...' : 'Enter Biometric Portal'}
                </Button>
              </Stack>
            </Box>
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
}
