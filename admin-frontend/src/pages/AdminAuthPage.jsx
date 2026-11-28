import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Grid,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import AdminPanelSettings from '@mui/icons-material/AdminPanelSettings';
import ArrowForward from '@mui/icons-material/ArrowForward';
import Business from '@mui/icons-material/Business';
import Layers from '@mui/icons-material/Layers';
import MenuBook from '@mui/icons-material/MenuBook';
import School from '@mui/icons-material/School';
import Shield from '@mui/icons-material/Shield';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';

const PRESET_ICONS = {
  company: Business,
  school: School,
  coaching: MenuBook,
  library: Layers,
  custom: AdminPanelSettings,
};

const DEFAULT_PRESETS = [
  {
    key: 'company',
    display_name: 'Company / Corporate',
    terminology: { group_label: 'Team / Department', member_label: 'Employee', id_label: 'Employee ID' },
  },
  {
    key: 'school',
    display_name: 'School / College',
    terminology: { group_label: 'Class / Section', member_label: 'Student', id_label: 'Admission / Roll No' },
  },
  {
    key: 'coaching',
    display_name: 'Coaching Institute',
    terminology: { group_label: 'Batch / Course', member_label: 'Student', id_label: 'Enrollment ID' },
  },
  {
    key: 'library',
    display_name: 'Library / Study Hall',
    terminology: { group_label: 'Shift / Zone', member_label: 'Member', id_label: 'Library Card ID' },
  },
  {
    key: 'custom',
    display_name: 'Custom Business / Organization',
    terminology: { group_label: 'Group', member_label: 'Member', id_label: 'Member ID' },
  },
];

export default function AdminAuthPage() {
  const { loginSuccess } = useAuth();
  const [tab, setTab] = useState(0); // 0 = Admin Login, 1 = Register Organization
  const [presets, setPresets] = useState(DEFAULT_PRESETS);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [loginForm, setLoginForm] = useState({ org_slug: '', username: '', password: '' });
  const [regForm, setRegForm] = useState({
    org_name: '',
    org_slug: '',
    org_type: 'company',
    admin_name: '',
    admin_username: 'admin',
    admin_email: '',
    password: '',
  });

  useEffect(() => {
    apiRequest('/api/org/presets')
      .then((d) => {
        if (Array.isArray(d.presets) && d.presets.length > 0) {
          setPresets(d.presets);
        }
      })
      .catch(() => {});
  }, []);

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

  const handleRegisterOrg = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/register-org', {
        method: 'POST',
        body: JSON.stringify(regForm),
      });
      loginSuccess(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const activePreset = presets.find((p) => p.key === regForm.org_type);

  return (
    <Box className="cyber-bg flex min-h-screen w-full items-center justify-center px-2 py-4 sm:px-6 sm:py-8">
      <Grid container spacing={{ xs: 2.5, md: 4 }} sx={{ width: '100%' }} alignItems="center">
        <Grid item xs={12} md={5}>
          <Stack spacing={2}>
            <Chip
              icon={<Shield sx={{ fontSize: 16 }} />}
              label="ORGANIZATION & ADMIN CONSOLE"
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
              Dedicated multi-tenant Admin Portal for <strong className="text-white">Companies, Schools, Coaching Centers,</strong> and{' '}
              <strong className="text-white">Libraries</strong>. Manage teams/classes, issue member credentials, enroll 5-angle facial biometrics, and run the holographic Entry Gate Kiosk.
            </Typography>
            <Paper sx={{ p: 2 }}>
              <Typography variant="caption" color="primary" sx={{ fontWeight: 700, display: 'block' }}>
                SEPARATE USER PORTAL
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                Employees / Students / Members sign in separately at{' '}
                <span className="font-mono text-cyan-300">http://localhost:5173</span>
              </Typography>
            </Paper>
          </Stack>
        </Grid>

        <Grid item xs={12} md={7}>
          <Paper sx={{ p: { xs: 2, sm: 3, md: 4 }, borderRadius: '6px' }}>
            <Tabs
              value={tab}
              onChange={(_, v) => {
                setTab(v);
                setError('');
              }}
              variant="fullWidth"
              sx={{ mb: 3, borderBottom: '1px solid rgba(34,211,238,0.2)' }}
            >
              <Tab label="Admin Sign In" />
              <Tab label="Register Organization" />
            </Tabs>

            {error && (
              <Alert severity="error" sx={{ mb: 2.5, borderRadius: '6px' }}>
                {error}
              </Alert>
            )}

            {tab === 0 ? (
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
                    label="Admin Username or Email"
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
                    {loading ? 'Authenticating...' : 'Sign In to Admin Console'}
                  </Button>
                </Stack>
              </Box>
            ) : (
              <Box component="form" onSubmit={handleRegisterOrg}>
                <Stack spacing={2.2}>
                  <TextField
                    select
                    label="Business / Organization Type"
                    value={regForm.org_type}
                    onChange={(e) => setRegForm({ ...regForm, org_type: e.target.value })}
                    fullWidth
                  >
                    {presets.map((p) => {
                      const Icon = PRESET_ICONS[p.key] || Business;
                      return (
                        <MenuItem key={p.key} value={p.key}>
                          <Stack direction="row" spacing={1} alignItems="center">
                            <Icon fontSize="small" color="primary" />
                            <span>{p.display_name}</span>
                          </Stack>
                        </MenuItem>
                      );
                    })}
                  </TextField>

                  {activePreset && (
                    <Alert severity="info" variant="outlined" sx={{ py: 0.5, fontSize: 12 }}>
                      Labels: <strong>{activePreset.terminology.group_label}</strong> &bull;{' '}
                      <strong>{activePreset.terminology.member_label}</strong> &bull;{' '}
                      <strong>{activePreset.terminology.id_label}</strong>
                    </Alert>
                  )}

                  <Grid container spacing={2}>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Organization Name"
                        required
                        fullWidth
                        value={regForm.org_name}
                        onChange={(e) => setRegForm({ ...regForm, org_name: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Custom Org Code (Optional)"
                        placeholder="auto-generated"
                        fullWidth
                        value={regForm.org_slug}
                        onChange={(e) => setRegForm({ ...regForm, org_slug: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Admin Full Name"
                        required
                        fullWidth
                        value={regForm.admin_name}
                        onChange={(e) => setRegForm({ ...regForm, admin_name: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Admin Username"
                        required
                        fullWidth
                        value={regForm.admin_username}
                        onChange={(e) => setRegForm({ ...regForm, admin_username: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Admin Email (Optional)"
                        type="email"
                        fullWidth
                        value={regForm.admin_email}
                        onChange={(e) => setRegForm({ ...regForm, admin_email: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Password"
                        type="password"
                        required
                        inputProps={{ minLength: 6 }}
                        fullWidth
                        value={regForm.password}
                        onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                      />
                    </Grid>
                  </Grid>

                  <Button type="submit" variant="contained" size="large" disabled={loading}>
                    {loading ? 'Provisioning Tenant...' : 'Create Organization Workspace'}
                  </Button>
                </Stack>
              </Box>
            )}
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
}
