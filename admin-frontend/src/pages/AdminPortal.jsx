import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AccountCircle from '@mui/icons-material/AccountCircle';
import Add from '@mui/icons-material/Add';
import Assessment from '@mui/icons-material/Assessment';
import CameraAlt from '@mui/icons-material/CameraAlt';
import CheckCircle from '@mui/icons-material/CheckCircle';
import ContentCopy from '@mui/icons-material/ContentCopy';
import Dashboard from '@mui/icons-material/Dashboard';
import Delete from '@mui/icons-material/Delete';
import Download from '@mui/icons-material/Download';
import FactCheck from '@mui/icons-material/FactCheck';
import Groups from '@mui/icons-material/Groups';
import Key from '@mui/icons-material/Key';
import Layers from '@mui/icons-material/Layers';
import Logout from '@mui/icons-material/Logout';
import Monitor from '@mui/icons-material/Monitor';
import PersonAdd from '@mui/icons-material/PersonAdd';
import Settings from '@mui/icons-material/Settings';
import { API_BASE, apiRequest, getToken } from '../api/client';
import BiometricScanner from '../components/BiometricScanner';
import TimePicker12h from '../components/TimePicker12h';
import { useAuth } from '../context/AuthContext';
import {
  formatDisplayDate,
  formatTime12h,
  formatTimestamp12h,
  getLocalDateISO,
  getLocalTime24,
} from '../utils/datetime';

export default function AdminPortal() {
  const { user, organization, terms, logout, setOrganization } = useAuth();
  const [section, setSection] = useState('dashboard');

  const [stats, setStats] = useState(null);
  const [groups, setGroups] = useState([]);
  const [members, setMembers] = useState([]);
  const [logs, setLogs] = useState([]);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterGroup, setFilterGroup] = useState('');
  const [filterDate, setFilterDate] = useState(() => getLocalDateISO());

  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });
  const [credentialsModal, setCredentialsModal] = useState(null);
  const [enrollTarget, setEnrollTarget] = useState(null);
  const [showAddMember, setShowAddMember] = useState(false);
  const [profileModal, setProfileModal] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [kioskResult, setKioskResult] = useState(null);
  const [hudRefresh, setHudRefresh] = useState(0);

  const [groupForm, setGroupForm] = useState({
    name: '',
    schedule_start: '09:00',
    schedule_end: '18:00',
  });
  const [memberForm, setMemberForm] = useState({
    full_name: '',
    member_code: '',
    group_id: '',
    email: '',
    phone: '',
    username: '',
    password: '',
    valid_until: '',
    custom_data: {},
  });
  const [settingsForm, setSettingsForm] = useState({
    name: organization?.name || '',
    terminology_config: organization?.terminology_config || {},
    attendance_policy: organization?.attendance_policy || {},
  });

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });

  const loadAll = async () => {
    try {
      const [dRes, gRes, mRes, lRes] = await Promise.all([
        apiRequest(`/api/org/dashboard?date=${filterDate}`),
        apiRequest('/api/groups'),
        apiRequest('/api/members'),
        apiRequest(`/api/attendance/logs?date=${filterDate}`),
      ]);
      setStats(dRes);
      setGroups(gRes.groups || []);
      setMembers(mRes.members || []);
      setLogs(lRes.logs || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, [filterDate]);

  useEffect(() => {
    if (organization) {
      setSettingsForm({
        name: organization.name,
        terminology_config: { ...organization.terminology_config },
        attendance_policy: { ...organization.attendance_policy },
      });
    }
  }, [organization]);

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/groups', { method: 'POST', body: JSON.stringify(groupForm) });
      setGroupForm({ name: '', schedule_start: '09:00', schedule_end: '18:00' });
      notify(`${terms.group_label} created.`);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteGroup = async (id) => {
    try {
      await apiRequest(`/api/groups/${id}`, { method: 'DELETE' });
      notify(`${terms.group_label} deleted.`);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleCreateMember = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/members', {
        method: 'POST',
        body: JSON.stringify({
          ...memberForm,
          group_id: memberForm.group_id || null,
          valid_until: memberForm.valid_until || null,
        }),
      });
      setShowAddMember(false);
      setMemberForm({
        full_name: '',
        member_code: '',
        group_id: '',
        email: '',
        phone: '',
        username: '',
        password: '',
        valid_until: '',
        custom_data: {},
      });
      setCredentialsModal({ member: res.member, credentials: res.credentials });
      notify(`${terms.member_label} created with credentials.`);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (member) => {
    try {
      const res = await apiRequest(`/api/members/${member.id}/reset-password`, { method: 'POST' });
      setCredentialsModal({ member, credentials: res.credentials });
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteMember = async (id) => {
    try {
      await apiRequest(`/api/members/${id}`, { method: 'DELETE' });
      notify(`${terms.member_label} removed.`);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleEnrollFrames = async (frames) => {
    if (!enrollTarget) return;
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/faces/enroll', {
        method: 'POST',
        body: JSON.stringify({ member_id: enrollTarget.id, frames }),
      });
      notify(`Enrolled ${res.enrolled_angles.length} angles for ${res.full_name}.`);
      setEnrollTarget(null);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleKioskCapture = async ({ image_base64, liveness_verified_client, action }) => {
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/attendance/mark', {
        method: 'POST',
        body: JSON.stringify({
          image_base64,
          capture_mode: 'kiosk',
          action: action || 'auto',
          liveness_verified_client,
          local_date: getLocalDateISO(),
          local_time: getLocalTime24(),
        }),
      });
      setKioskResult({ ok: true, ...res });
      setHudRefresh((n) => n + 1);
      loadAll();
    } catch (err) {
      setKioskResult({ ok: false, message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      const updated = await apiRequest('/api/org/settings', {
        method: 'PATCH',
        body: JSON.stringify(settingsForm),
      });
      setOrganization(updated);
      notify('Organization settings updated.');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleExportCsv = async () => {
    const res = await fetch(`${API_BASE}/api/attendance/export?date=${filterDate}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance_${organization?.slug}_${filterDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredMembers = members.filter((m) => {
    const matchesGroup = !filterGroup || m.group_id === filterGroup;
    const q = searchTerm.trim().toLowerCase();
    const matchesQuery =
      !q ||
      m.full_name.toLowerCase().includes(q) ||
      m.member_code.toLowerCase().includes(q) ||
      (m.username && m.username.toLowerCase().includes(q));
    return matchesGroup && matchesQuery;
  });

  const openMemberProfile = async (member, from = '', to = '') => {
    setProfileModal({
      member,
      logs: [],
      summary: null,
      fromDate: from,
      toDate: to,
      loading: true,
    });
    try {
      const params = new URLSearchParams();
      if (from) params.set('from_date', from);
      if (to) params.set('to_date', to);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await apiRequest(`/api/attendance/member/${member.id}${qs}`);
      setProfileModal({
        member: res.member,
        logs: res.logs || [],
        summary: res.summary || null,
        fromDate: from,
        toDate: to,
        loading: false,
      });
    } catch (err) {
      notify(err.message, 'error');
      setProfileModal(null);
    }
  };

  const navItems = [
    { key: 'dashboard', label: 'Dashboard', icon: Dashboard },
    { key: 'groups', label: terms.group_plural, icon: Layers },
    { key: 'members', label: terms.member_plural, icon: Groups },
    { key: 'kiosk', label: 'Biometric Kiosk', icon: Monitor },
    { key: 'logs', label: 'Attendance Logs', icon: FactCheck },
    { key: 'settings', label: 'Org Settings', icon: Settings },
    { key: 'profile', label: 'My Profile', icon: AccountCircle },
  ];

  return (
    <Box className="cyber-bg flex min-h-screen w-full flex-col lg:flex-row">
      {/* Glass Sidebar */}
      <Paper
        square
        sx={{
          width: { xs: '100%', lg: 260 },
          flexShrink: 0,
          p: { xs: 1.5, sm: 2.5 },
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          borderRight: { lg: '1px solid rgba(34, 211, 238, 0.25)' },
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="caption" color="primary" sx={{ fontWeight: 700, letterSpacing: '0.1em' }}>
            {terms.org_label.toUpperCase()} ADMIN
          </Typography>
          <Typography variant="h6" noWrap sx={{ color: '#fff', mt: 0.3 }}>
            {organization?.name}
          </Typography>
          <Chip
            size="small"
            icon={<ContentCopy sx={{ fontSize: 13 }} />}
            label={`Code: ${organization?.slug}`}
            onClick={() => {
              navigator.clipboard?.writeText(organization?.slug || '');
              notify(`Org Code "${organization?.slug}" copied!`);
            }}
            sx={{ mt: 1, mb: { xs: 1.5, lg: 3 }, fontFamily: 'monospace', cursor: 'pointer', maxWidth: '100%' }}
          />

          <Stack direction={{ xs: 'row', lg: 'column' }} gap={1} flexWrap="wrap">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.key;
              return (
                <Button
                  key={item.key}
                  startIcon={<Icon />}
                  variant={active ? 'contained' : 'text'}
                  onClick={() => setSection(item.key)}
                  sx={{
                    justifyContent: 'flex-start',
                    color: active ? '#fff' : '#cbd5e1',
                    px: 2,
                    py: 1.1,
                  }}
                >
                  {item.label}
                </Button>
              );
            })}
          </Stack>
        </Box>

        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ mt: 3, pt: 2, borderTop: '1px solid rgba(34,211,238,0.18)' }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" noWrap fontWeight={600}>
              {user?.full_name}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              @{user?.username}
            </Typography>
          </Box>
          <IconButton onClick={logout} color="primary" title="Sign Out">
            <Logout fontSize="small" />
          </IconButton>
        </Stack>
      </Paper>

      {/* Main Content */}
      <Box component="main" sx={{ flex: 1, minWidth: 0, width: '100%', p: { xs: 1.5, sm: 2.5, md: 3 } }}>
        {section === 'dashboard' && stats && (
          <Stack spacing={3}>
            <Stack direction="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" gap={2}>
              <Box>
                <Typography variant="h4">Organization Overview</Typography>
                <Typography variant="caption" color="text.secondary">
                  AI Engine: <span className="font-mono text-cyan-300">{stats.ai_model}</span> &bull; Multi-Tenant Isolated
                </Typography>
              </Box>
              <TextField
                type="date"
                size="small"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
              />
            </Stack>

            <Grid container spacing={2.5}>
              {[
                { label: `Total ${terms.member_plural}`, val: stats.total_members },
                { label: 'Faces Enrolled', val: `${stats.enrolled_faces} / ${stats.total_members}` },
                { label: 'Present Today', val: stats.present_today },
                { label: 'Late / Absent', val: `${stats.late_today} / ${stats.absent_today}` },
              ].map((s) => (
                <Grid item xs={12} sm={6} xl={3} key={s.label}>
                  <Card>
                    <CardContent>
                      <Typography variant="caption" color="primary" sx={{ fontWeight: 700, textTransform: 'uppercase' }}>
                        {s.label}
                      </Typography>
                      <Typography variant="h4" sx={{ mt: 1 }}>
                        {s.val}
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
              ))}
            </Grid>

            <Grid container spacing={2.5}>
              <Grid item xs={12} md={6}>
                <Paper sx={{ p: 3 }}>
                  <Typography variant="h6" gutterBottom>
                    Onboarding Workflow
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                    1. Create {terms.group_plural} (Teams, Classes, Batches, Shifts).
                    <br />
                    2. Add {terms.member_plural} — system auto-generates ID &amp; temporary password.
                    <br />
                    3. Enroll 5 face angles directly here OR share User Portal link (
                    <span className="font-mono text-cyan-300">http://localhost:5173</span>) for self-scan.
                    <br />
                    4. Open <strong>Biometric Kiosk</strong> for gate check-in/out with live moving HUD.
                  </Typography>
                </Paper>
              </Grid>
              <Grid item xs={12} md={6}>
                <Paper sx={{ p: 3 }}>
                  <Typography variant="h6" gutterBottom>
                    User Portal Login Details
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                    Share these credentials with your {terms.member_plural.toLowerCase()}:
                  </Typography>
                  <Paper variant="outlined" sx={{ p: 2, fontFamily: 'monospace', fontSize: 13 }}>
                    User Portal URL: <span className="text-cyan-300">http://localhost:5173</span>
                    <br />
                    Org Code: <span className="text-cyan-300">{organization?.slug}</span>
                  </Paper>
                </Paper>
              </Grid>
            </Grid>
          </Stack>
        )}

        {section === 'groups' && (
          <Stack spacing={3}>
            <Typography variant="h4">Manage {terms.group_plural}</Typography>
            <Paper component="form" onSubmit={handleCreateGroup} sx={{ p: 2.5 }}>
              <Grid container spacing={2} alignItems="flex-end">
                <Grid item xs={12} md={4}>
                  <TextField
                    label={`${terms.group_label} Name`}
                    required
                    fullWidth
                    size="small"
                    value={groupForm.name}
                    onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
                  />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <TimePicker12h
                    label="Start Time (12h)"
                    value={groupForm.schedule_start}
                    onChange={(val) => setGroupForm({ ...groupForm, schedule_start: val })}
                  />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <TimePicker12h
                    label="End Time (12h)"
                    value={groupForm.schedule_end}
                    onChange={(val) => setGroupForm({ ...groupForm, schedule_end: val })}
                  />
                </Grid>
                <Grid item xs={12} md={2}>
                  <Button type="submit" fullWidth variant="contained" startIcon={<Add />} sx={{ height: 40 }}>
                    Add
                  </Button>
                </Grid>
              </Grid>
            </Paper>

            <Grid container spacing={2}>
              {groups.map((g) => (
                <Grid item xs={12} sm={6} md={4} key={g.id}>
                  <Card>
                    <CardContent sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Box>
                        <Typography fontWeight={700}>{g.name}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {formatTime12h(g.schedule_start)} – {formatTime12h(g.schedule_end)} &bull; {g.member_count}{' '}
                          {terms.member_plural}
                        </Typography>
                      </Box>
                      <IconButton color="error" onClick={() => handleDeleteGroup(g.id)}>
                        <Delete fontSize="small" />
                      </IconButton>
                    </CardContent>
                  </Card>
                </Grid>
              ))}
            </Grid>
          </Stack>
        )}

        {section === 'members' && (
          <Stack spacing={2.5}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={2}>
              <Typography variant="h4">{terms.member_plural} Directory</Typography>
              <Button variant="contained" startIcon={<PersonAdd />} onClick={() => setShowAddMember(true)}>
                Add {terms.member_label}
              </Button>
            </Stack>

            <Stack direction="row" gap={1.5} flexWrap="wrap">
              <TextField
                size="small"
                placeholder={`Search name, ${terms.id_label}, username...`}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                sx={{ flex: 1, minWidth: { xs: '100%', sm: 240 } }}
              />
              <TextField
                select
                size="small"
                label={`Filter ${terms.group_label}`}
                value={filterGroup}
                onChange={(e) => setFilterGroup(e.target.value)}
                sx={{ minWidth: { xs: '100%', sm: 200 } }}
              >
                <MenuItem value="">All {terms.group_plural}</MenuItem>
                {groups.map((g) => (
                  <MenuItem key={g.id} value={g.id}>
                    {g.name}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>

            <TableContainer component={Paper} sx={{ overflowX: 'auto', width: '100%' }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{terms.id_label}</TableCell>
                    <TableCell>Name &amp; Login</TableCell>
                    <TableCell>{terms.group_label}</TableCell>
                    <TableCell>Details</TableCell>
                    <TableCell>Face Biometrics</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredMembers.map((m) => (
                    <TableRow key={m.id} hover>
                      <TableCell sx={{ fontFamily: 'monospace', color: '#67e8f9' }}>{m.member_code}</TableCell>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {m.full_name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          @{m.username}
                        </Typography>
                      </TableCell>
                      <TableCell>{m.group_name || '—'}</TableCell>
                      <TableCell sx={{ fontSize: 12, color: '#94a3b8' }}>
                        {Object.entries(m.custom_data || {})
                          .filter(([, v]) => v)
                          .slice(0, 2)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(' | ') || m.phone || '—'}
                      </TableCell>
                      <TableCell>
                        {m.is_face_enrolled ? (
                          <Chip
                            size="small"
                            color="success"
                            variant="outlined"
                            icon={<CheckCircle />}
                            label={`${m.enrolled_angles.length} angles`}
                          />
                        ) : (
                          <Chip size="small" color="warning" variant="outlined" label="Pending" />
                        )}
                      </TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={1} justifyContent="flex-end">
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<Assessment />}
                            onClick={() => openMemberProfile(m)}
                          >
                            Profile &amp; Report
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<CameraAlt />}
                            onClick={() => setEnrollTarget(m)}
                          >
                            {m.is_face_enrolled ? 'Re-Scan' : 'Scan Face'}
                          </Button>
                          <IconButton size="small" onClick={() => handleResetPassword(m)} title="Reset Password">
                            <Key fontSize="small" />
                          </IconButton>
                          <IconButton size="small" color="error" onClick={() => handleDeleteMember(m.id)}>
                            <Delete fontSize="small" />
                          </IconButton>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))}
                  {filteredMembers.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} align="center" sx={{ py: 4, color: '#94a3b8' }}>
                        No {terms.member_plural.toLowerCase()} found.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Stack>
        )}

        {section === 'kiosk' && (
          <Stack spacing={2.5} sx={{ width: '100%' }}>
            {kioskResult && (
              <Alert severity={kioskResult.ok ? 'success' : 'error'} variant="filled">
                <strong>{kioskResult.message}</strong>
                {kioskResult.ok &&
                  ` — Confidence: ${(kioskResult.confidence * 100).toFixed(1)}% (${kioskResult.matched_angle})`}
              </Alert>
            )}
            <BiometricScanner
              mode="attendance"
              identifyMode="kiosk"
              refreshTrigger={hudRefresh}
              headerTitle="FACE RECOGNITION"
              onCaptureAttendance={handleKioskCapture}
              onBack={() => setSection('dashboard')}
              submitting={submitting}
            />
          </Stack>
        )}

        {section === 'logs' && (
          <Stack spacing={2.5}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={2}>
              <Typography variant="h4">Attendance Logs</Typography>
              <Stack direction="row" spacing={1.5}>
                <TextField
                  type="date"
                  size="small"
                  value={filterDate}
                  onChange={(e) => setFilterDate(e.target.value)}
                />
                <Button variant="outlined" startIcon={<Download />} onClick={handleExportCsv}>
                  Export CSV
                </Button>
              </Stack>
            </Stack>

            <TableContainer component={Paper} sx={{ overflowX: 'auto', width: '100%' }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>{terms.id_label}</TableCell>
                    <TableCell>Name</TableCell>
                    <TableCell>{terms.group_label}</TableCell>
                    <TableCell>Check In</TableCell>
                    <TableCell>Check Out</TableCell>
                    <TableCell>Available</TableCell>
                    <TableCell>Timing Flags</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Confidence</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {logs.map((l) => {
                    const chipColor =
                      l.status === 'present'
                        ? 'success'
                        : l.status === 'short_attendance'
                        ? 'error'
                        : 'warning';
                    return (
                      <TableRow key={l.id} hover>
                        <TableCell>{formatDisplayDate(l.attendance_date)}</TableCell>
                        <TableCell sx={{ fontFamily: 'monospace', color: '#67e8f9' }}>{l.member_code}</TableCell>
                        <TableCell>{l.member_name}</TableCell>
                        <TableCell>{l.group_name || '—'}</TableCell>
                        <TableCell>{formatTimestamp12h(l.check_in_at)}</TableCell>
                        <TableCell>{formatTimestamp12h(l.check_out_at)}</TableCell>
                        <TableCell>
                          {l.duration_formatted
                            ? `${l.duration_formatted} (${Math.round((l.attendance_credit ?? 1) * 100)}%)`
                            : 'Active'}
                        </TableCell>
                        <TableCell sx={{ fontSize: 12 }}>
                          {l.late_minutes > 0 && <span className="text-amber-300">Late {l.late_minutes}m </span>}
                          {l.early_leave_minutes > 0 && (
                            <span className="text-rose-300">Early {l.early_leave_minutes}m</span>
                          )}
                          {!l.late_minutes && !l.early_leave_minutes && (
                            <span className="text-emerald-300">On Time</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={l.status.replace(/_/g, ' ')}
                            color={chipColor}
                            variant="outlined"
                          />
                        </TableCell>
                        <TableCell>
                          {(l.confidence_score * 100).toFixed(1)}% ({l.capture_mode})
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {logs.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={10} align="center" sx={{ py: 4, color: '#94a3b8' }}>
                        No logs for {formatDisplayDate(filterDate)}.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Stack>
        )}

        {section === 'settings' && (
          <Box component="form" onSubmit={handleSaveSettings} maxWidth="md">
            <Stack spacing={3}>
              <Typography variant="h4">Organization &amp; Policy Settings</Typography>
              <Paper sx={{ p: 3 }}>
                <Typography variant="h6" gutterBottom>
                  Terminology Labels
                </Typography>
                <Grid container spacing={2}>
                  {['group_label', 'group_plural', 'member_label', 'member_plural', 'id_label'].map((k) => (
                    <Grid item xs={12} sm={6} key={k}>
                      <TextField
                        fullWidth
                        size="small"
                        label={k.replace('_', ' ')}
                        value={settingsForm.terminology_config[k] || ''}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            terminology_config: { ...settingsForm.terminology_config, [k]: e.target.value },
                          })
                        }
                      />
                    </Grid>
                  ))}
                </Grid>
              </Paper>

              <Paper sx={{ p: 3 }}>
                <Typography variant="h6" gutterBottom>
                  Attendance Rules
                </Typography>
                <Grid container spacing={2} alignItems="flex-end">
                  <Grid item xs={12} sm={4}>
                    <TextField
                      select
                      fullWidth
                      size="small"
                      label="Attendance Mode"
                      value={settingsForm.attendance_policy.mode || 'check_in_out'}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          attendance_policy: { ...settingsForm.attendance_policy, mode: e.target.value },
                        })
                      }
                    >
                      <MenuItem value="check_in_out">Check-In &amp; Check-Out (Company / Library)</MenuItem>
                      <MenuItem value="daily_mark">Single Daily Mark (School)</MenuItem>
                      <MenuItem value="session_based">Multi-Session / Batch Wise (Coaching)</MenuItem>
                    </TextField>
                  </Grid>
                  <Grid item xs={12} sm={5}>
                    <TimePicker12h
                      label="Default Late After Time (if no group schedule)"
                      value={settingsForm.attendance_policy.late_after_time || '09:30'}
                      onChange={(val) =>
                        setSettingsForm({
                          ...settingsForm,
                          attendance_policy: { ...settingsForm.attendance_policy, late_after_time: val },
                        })
                      }
                    />
                  </Grid>
                  <Grid item xs={12} sm={3}>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Late Grace (min)"
                      inputProps={{ min: 0, max: 120 }}
                      value={settingsForm.attendance_policy.late_grace_minutes ?? 15}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          attendance_policy: {
                            ...settingsForm.attendance_policy,
                            late_grace_minutes: Number(e.target.value) || 0,
                          },
                        })
                      }
                    />
                  </Grid>
                  <Grid item xs={12} sm={3}>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Early Leave Grace (min)"
                      inputProps={{ min: 0, max: 120 }}
                      value={settingsForm.attendance_policy.early_leave_grace_minutes ?? 15}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          attendance_policy: {
                            ...settingsForm.attendance_policy,
                            early_leave_grace_minutes: Number(e.target.value) || 0,
                          },
                        })
                      }
                    />
                  </Grid>
                  <Grid item xs={12} sm={3}>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Full Day Min %"
                      inputProps={{ min: 10, max: 100 }}
                      value={settingsForm.attendance_policy.min_full_day_pct ?? 75}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          attendance_policy: {
                            ...settingsForm.attendance_policy,
                            min_full_day_pct: Number(e.target.value) || 75,
                          },
                        })
                      }
                    />
                  </Grid>
                  <Grid item xs={12} sm={3}>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Half Day Min %"
                      inputProps={{ min: 5, max: 90 }}
                      value={settingsForm.attendance_policy.min_half_day_pct ?? 50}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          attendance_policy: {
                            ...settingsForm.attendance_policy,
                            min_half_day_pct: Number(e.target.value) || 50,
                          },
                        })
                      }
                    />
                  </Grid>
                  <Grid item xs={12} sm={3}>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Auto-Scan Cooldown (sec)"
                      inputProps={{ min: 0, max: 600 }}
                      value={settingsForm.attendance_policy.checkout_cooldown_seconds ?? 30}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          attendance_policy: {
                            ...settingsForm.attendance_policy,
                            checkout_cooldown_seconds: Number(e.target.value) || 0,
                          },
                        })
                      }
                    />
                  </Grid>
                </Grid>

                <Divider sx={{ my: 2 }} />
                <Grid container spacing={1}>
                  {[
                    ['enable_late_marking', 'Mark arrivals as Late after group/default cutoff'],
                    ['allow_self_enroll', `Allow ${terms.member_plural} to self-scan faces on User Portal`],
                    ['allow_self_attendance', `Allow ${terms.member_plural} self attendance on User Portal`],
                    ['require_liveness', 'Require blink liveness check (Anti-Spoofing)'],
                    ['check_validity_on_scan', 'Block scan if membership / valid-until expired'],
                  ].map(([field, label]) => (
                    <Grid item xs={12} sm={6} key={field}>
                      <FormControlLabel
                        control={
                          <Checkbox
                            checked={Boolean(settingsForm.attendance_policy[field])}
                            onChange={(e) =>
                              setSettingsForm({
                                ...settingsForm,
                                attendance_policy: { ...settingsForm.attendance_policy, [field]: e.target.checked },
                              })
                            }
                          />
                        }
                        label={<Typography variant="caption">{label}</Typography>}
                      />
                    </Grid>
                  ))}
                </Grid>
              </Paper>

              <Button type="submit" variant="contained" sx={{ alignSelf: 'flex-start', px: 4 }}>
                Save Settings
              </Button>
            </Stack>
          </Box>
        )}

        {section === 'profile' && (
          <Stack spacing={3} maxWidth="md">
            <Typography variant="h4">My Admin Profile</Typography>
            <Paper sx={{ p: 3 }}>
              <Typography variant="h6" gutterBottom>
                Account Details
              </Typography>
              <Divider sx={{ mb: 2 }} />
              <Grid container spacing={2.5}>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary">
                    Full Name
                  </Typography>
                  <Typography variant="body1" fontWeight={600}>
                    {user?.full_name}
                  </Typography>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary">
                    Username &amp; Role
                  </Typography>
                  <Typography variant="body1" className="font-mono text-cyan-300">
                    @{user?.username} ({user?.role})
                  </Typography>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary">
                    Email
                  </Typography>
                  <Typography variant="body2">{user?.email || 'Not set'}</Typography>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary">
                    Account Status &amp; Created
                  </Typography>
                  <Typography variant="body2" sx={{ textTransform: 'capitalize' }}>
                    {user?.status || 'active'} &bull;{' '}
                    {user?.created_at ? formatDisplayDate(String(user.created_at).slice(0, 10)) : '—'}
                  </Typography>
                </Grid>
              </Grid>
            </Paper>

            <Paper sx={{ p: 3 }}>
              <Typography variant="h6" gutterBottom>
                Organization Summary
              </Typography>
              <Divider sx={{ mb: 2 }} />
              <Grid container spacing={2.5}>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary">
                    {terms.org_label} Name &amp; Code
                  </Typography>
                  <Typography variant="body1" fontWeight={600}>
                    {organization?.name} (<span className="font-mono text-cyan-300">{organization?.slug}</span>)
                  </Typography>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary">
                    Industry Template &amp; Attendance Mode
                  </Typography>
                  <Typography variant="body2" sx={{ textTransform: 'capitalize' }}>
                    {organization?.org_type} &bull; {organization?.attendance_policy?.mode || 'check_in_out'}
                  </Typography>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary">
                    Default Cutoff &amp; Grace
                  </Typography>
                  <Typography variant="body2">
                    {formatTime12h(organization?.attendance_policy?.late_after_time || '09:30')} &bull; Late Grace{' '}
                    {organization?.attendance_policy?.late_grace_minutes ?? 15}m &bull; Early Grace{' '}
                    {organization?.attendance_policy?.early_leave_grace_minutes ?? 15}m
                  </Typography>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary">
                    Day Completion Rules
                  </Typography>
                  <Typography variant="body2">
                    Full Day &ge; {organization?.attendance_policy?.min_full_day_pct ?? 75}% &bull; Half Day &ge;{' '}
                    {organization?.attendance_policy?.min_half_day_pct ?? 50}%
                  </Typography>
                </Grid>
              </Grid>
            </Paper>
          </Stack>
        )}
      </Box>

      {/* Add Member Dialog */}
      <Dialog open={showAddMember} onClose={() => setShowAddMember(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Add New {terms.member_label}</DialogTitle>
        <Box component="form" onSubmit={handleCreateMember}>
          <DialogContent dividers>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Full Name"
                  required
                  fullWidth
                  size="small"
                  value={memberForm.full_name}
                  onChange={(e) => setMemberForm({ ...memberForm, full_name: e.target.value })}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label={`${terms.id_label} (Optional)`}
                  placeholder="Auto-generated"
                  fullWidth
                  size="small"
                  value={memberForm.member_code}
                  onChange={(e) => setMemberForm({ ...memberForm, member_code: e.target.value })}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  select
                  label={terms.group_label}
                  fullWidth
                  size="small"
                  value={memberForm.group_id}
                  onChange={(e) => setMemberForm({ ...memberForm, group_id: e.target.value })}
                >
                  <MenuItem value="">Unassigned</MenuItem>
                  {groups.map((g) => (
                    <MenuItem key={g.id} value={g.id}>
                      {g.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Phone"
                  fullWidth
                  size="small"
                  value={memberForm.phone}
                  onChange={(e) => setMemberForm({ ...memberForm, phone: e.target.value })}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Email (Optional)"
                  type="email"
                  fullWidth
                  size="small"
                  value={memberForm.email}
                  onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Login Username (Optional)"
                  fullWidth
                  size="small"
                  value={memberForm.username}
                  onChange={(e) => setMemberForm({ ...memberForm, username: e.target.value })}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Password (Optional)"
                  placeholder="Auto-generated if blank"
                  fullWidth
                  size="small"
                  value={memberForm.password}
                  onChange={(e) => setMemberForm({ ...memberForm, password: e.target.value })}
                />
              </Grid>
              {(organization?.member_form_schema || []).map((field) => (
                <Grid item xs={12} sm={6} key={field.key}>
                  {field.type === 'select' ? (
                    <TextField
                      select
                      fullWidth
                      size="small"
                      required={field.required}
                      label={field.label}
                      value={memberForm.custom_data[field.key] || ''}
                      onChange={(e) =>
                        setMemberForm({
                          ...memberForm,
                          custom_data: { ...memberForm.custom_data, [field.key]: e.target.value },
                        })
                      }
                    >
                      {(field.options || []).map((opt) => (
                        <MenuItem key={opt} value={opt}>
                          {opt}
                        </MenuItem>
                      ))}
                    </TextField>
                  ) : (
                    <TextField
                      fullWidth
                      size="small"
                      type={field.type === 'date' ? 'date' : 'text'}
                      required={field.required}
                      label={field.label}
                      InputLabelProps={field.type === 'date' ? { shrink: true } : undefined}
                      value={memberForm.custom_data[field.key] || ''}
                      onChange={(e) =>
                        setMemberForm({
                          ...memberForm,
                          custom_data: { ...memberForm.custom_data, [field.key]: e.target.value },
                        })
                      }
                    />
                  )}
                </Grid>
              ))}
              <Grid item xs={12}>
                <TextField
                  type="date"
                  label="Valid Until (Optional — Library / Coaching Expiry)"
                  InputLabelProps={{ shrink: true }}
                  fullWidth
                  size="small"
                  value={memberForm.valid_until}
                  onChange={(e) => setMemberForm({ ...memberForm, valid_until: e.target.value })}
                />
              </Grid>
            </Grid>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setShowAddMember(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={submitting}>
              {submitting ? 'Creating...' : 'Save & Generate Credentials'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Credentials Modal */}
      <Dialog open={Boolean(credentialsModal)} onClose={() => setCredentialsModal(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Member Credentials</DialogTitle>
        <DialogContent>
          {credentialsModal && (
            <Stack spacing={1.5}>
              <Typography variant="body2" color="text.secondary">
                Share with <strong>{credentialsModal.member.full_name}</strong> for User Portal login (
                <span className="font-mono text-cyan-300">http://localhost:5173</span>):
              </Typography>
              <Paper variant="outlined" sx={{ p: 2, fontFamily: 'monospace', fontSize: 13 }}>
                Org Code: {credentialsModal.credentials.org_slug}
                <br />
                Username: {credentialsModal.credentials.username}
                <br />
                Password: {credentialsModal.credentials.temporary_password}
              </Paper>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            startIcon={<ContentCopy />}
            onClick={() => {
              const c = credentialsModal.credentials;
              navigator.clipboard?.writeText(
                `User Portal: http://localhost:5173\nOrg Code: ${c.org_slug}\nUsername: ${c.username}\nPassword: ${c.temporary_password}`
              );
              notify('Credentials copied!');
            }}
          >
            Copy
          </Button>
          <Button
            variant="contained"
            startIcon={<CameraAlt />}
            onClick={() => {
              const m = credentialsModal.member;
              setCredentialsModal(null);
              setEnrollTarget(m);
            }}
          >
            Scan Face Now
          </Button>
        </DialogActions>
      </Dialog>

      {/* Member Profile & Detailed Attendance Report Dialog */}
      <Dialog open={Boolean(profileModal)} onClose={() => setProfileModal(null)} maxWidth="lg" fullWidth>
        <DialogTitle>
          {profileModal?.member?.full_name} — Profile &amp; Detailed Attendance Report
        </DialogTitle>
        <DialogContent dividers>
          {profileModal && (
            <Stack spacing={2.5}>
              <Paper variant="outlined" sx={{ p: 2 }}>
                <Grid container spacing={2}>
                  <Grid item xs={6} sm={3}>
                    <Typography variant="caption" color="text.secondary">
                      {terms.id_label} / Username
                    </Typography>
                    <Typography variant="body2" className="font-mono text-cyan-300">
                      {profileModal.member.member_code} (@{profileModal.member.username})
                    </Typography>
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <Typography variant="caption" color="text.secondary">
                      {terms.group_label}
                    </Typography>
                    <Typography variant="body2">
                      {profileModal.member.group_name
                        ? `${profileModal.member.group_name} (${formatTime12h(
                            profileModal.member.schedule_start
                          )} – ${formatTime12h(profileModal.member.schedule_end)})`
                        : 'Unassigned'}
                    </Typography>
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <Typography variant="caption" color="text.secondary">
                      Contact
                    </Typography>
                    <Typography variant="body2">
                      {profileModal.member.phone || '—'} {profileModal.member.email ? `• ${profileModal.member.email}` : ''}
                    </Typography>
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <Typography variant="caption" color="text.secondary">
                      Face Angles
                    </Typography>
                    <Typography variant="body2">
                      {(profileModal.member.enrolled_angles || []).join(', ') || 'Pending'}
                    </Typography>
                  </Grid>
                  {Object.entries(profileModal.member.custom_data || {})
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <Grid item xs={6} sm={3} key={k}>
                        <Typography variant="caption" color="text.secondary" sx={{ textTransform: 'capitalize' }}>
                          {k.replace(/_/g, ' ')}
                        </Typography>
                        <Typography variant="body2">{String(v)}</Typography>
                      </Grid>
                    ))}
                </Grid>
              </Paper>

              {profileModal.summary && (
                <Grid container spacing={2}>
                  <Grid item xs={6} sm={3}>
                    <Card>
                      <CardContent>
                        <Typography variant="caption" color="primary" fontWeight={700}>
                          ATTENDANCE RATE
                        </Typography>
                        <Typography variant="h5">{profileModal.summary.attendance_rate_pct}%</Typography>
                        <Typography variant="caption" color="text.secondary">
                          On-Time: {profileModal.summary.on_time_pct}%
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <Card>
                      <CardContent>
                        <Typography variant="caption" color="primary" fontWeight={700}>
                          TOTAL AVAILABLE
                        </Typography>
                        <Typography variant="h5">{profileModal.summary.total_duration_formatted}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {profileModal.summary.unique_days} days / {profileModal.summary.total_records} sessions
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <Card>
                      <CardContent>
                        <Typography variant="caption" color="primary" fontWeight={700}>
                          PRESENT / LATE
                        </Typography>
                        <Typography variant="h5">
                          {profileModal.summary.present_count} / {profileModal.summary.late_count}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Late: {profileModal.summary.total_late_minutes}m
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <Card>
                      <CardContent>
                        <Typography variant="caption" color="primary" fontWeight={700}>
                          HALF / EARLY / SHORT
                        </Typography>
                        <Typography variant="h5">
                          {profileModal.summary.half_day_count} / {profileModal.summary.early_exit_count} /{' '}
                          {profileModal.summary.short_attendance_count}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Early: {profileModal.summary.total_early_leave_minutes}m
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                </Grid>
              )}

              <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
                <TextField
                  type="date"
                  size="small"
                  label="From"
                  InputLabelProps={{ shrink: true }}
                  value={profileModal.fromDate}
                  onChange={(e) => openMemberProfile(profileModal.member, e.target.value, profileModal.toDate)}
                />
                <TextField
                  type="date"
                  size="small"
                  label="To"
                  InputLabelProps={{ shrink: true }}
                  value={profileModal.toDate}
                  onChange={(e) => openMemberProfile(profileModal.member, profileModal.fromDate, e.target.value)}
                />
                <Button size="small" variant="outlined" onClick={() => openMemberProfile(profileModal.member, '', '')}>
                  Clear Filter
                </Button>
              </Stack>

              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Check In</TableCell>
                      <TableCell>Check Out</TableCell>
                      <TableCell>Available</TableCell>
                      <TableCell>Timing Flags</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Confidence</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {profileModal.logs.map((l) => {
                      const chipColor =
                        l.status === 'present'
                          ? 'success'
                          : l.status === 'short_attendance'
                          ? 'error'
                          : 'warning';
                      return (
                        <TableRow key={l.id} hover>
                          <TableCell>{formatDisplayDate(l.attendance_date)}</TableCell>
                          <TableCell>{formatTimestamp12h(l.check_in_at)}</TableCell>
                          <TableCell>{formatTimestamp12h(l.check_out_at)}</TableCell>
                          <TableCell>
                            {l.duration_formatted
                              ? `${l.duration_formatted} (${Math.round((l.attendance_credit ?? 1) * 100)}%)`
                              : 'Active'}
                          </TableCell>
                          <TableCell sx={{ fontSize: 12 }}>
                            {l.late_minutes > 0 && <span className="text-amber-300">Late {l.late_minutes}m </span>}
                            {l.early_leave_minutes > 0 && (
                              <span className="text-rose-300">Early {l.early_leave_minutes}m</span>
                            )}
                            {!l.late_minutes && !l.early_leave_minutes && (
                              <span className="text-emerald-300">On Time</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Chip
                              size="small"
                              label={l.status.replace(/_/g, ' ')}
                              color={chipColor}
                              variant="outlined"
                            />
                          </TableCell>
                          <TableCell>
                            {(l.confidence_score * 100).toFixed(1)}% ({l.capture_mode})
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {!profileModal.loading && profileModal.logs.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7} align="center" sx={{ py: 3, color: '#94a3b8' }}>
                          No attendance logs found for this member.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setProfileModal(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* Admin Biometric Enrollment Modal */}
      <Dialog open={Boolean(enrollTarget)} onClose={() => setEnrollTarget(null)} maxWidth="lg" fullWidth>
        <DialogContent sx={{ p: 1.5 }}>
          {enrollTarget && (
            <BiometricScanner
              mode="enroll"
              headerTitle={`ENROLL: ${enrollTarget.full_name.toUpperCase()}`}
              onCompleteEnroll={handleEnrollFrames}
              onBack={() => setEnrollTarget(null)}
              submitting={submitting}
            />
          )}
        </DialogContent>
      </Dialog>

      <Snackbar
        open={snack.open}
        autoHideDuration={4000}
        onClose={() => setSnack({ ...snack, open: false })}
      >
        <Alert severity={snack.severity} variant="filled" onClose={() => setSnack({ ...snack, open: false })}>
          {snack.msg}
        </Alert>
      </Snackbar>
    </Box>
  );
}
