import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Grid,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import AccountCircle from '@mui/icons-material/AccountCircle';
import CameraAlt from '@mui/icons-material/CameraAlt';
import CheckCircle from '@mui/icons-material/CheckCircle';
import Download from '@mui/icons-material/Download';
import FaceRetouchingNatural from '@mui/icons-material/FaceRetouchingNatural';
import Logout from '@mui/icons-material/Logout';
import Shield from '@mui/icons-material/Shield';
import { API_BASE, apiRequest, getToken } from '../api/client';
import BiometricScanner from '../components/BiometricScanner';
import { useAuth } from '../context/AuthContext';
import {
  formatDisplayDate,
  formatTime12h,
  formatTimestamp12h,
  getLocalDateISO,
  getLocalTime24,
} from '../utils/datetime';

export default function MemberPortal() {
  const { user, organization, terms, logout, refreshMe } = useAuth();
  const [tab, setTab] = useState(user?.is_face_enrolled ? 0 : 1);
  const [logs, setLogs] = useState([]);
  const [summary, setSummary] = useState(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [hudRefresh, setHudRefresh] = useState(0);

  const loadMyReport = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from_date', fromDate);
      if (toDate) params.set('to_date', toDate);
      if (statusFilter) params.set('status_filter', statusFilter);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const data = await apiRequest(`/api/attendance/my${qs}`);
      setLogs(data.logs || []);
      setSummary(data.summary || null);
    } catch {}
  }, [fromDate, toDate, statusFilter]);

  useEffect(() => {
    loadMyReport();
  }, [loadMyReport]);

  const handleSelfEnroll = async (frames) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest('/api/faces/enroll', {
        method: 'POST',
        body: JSON.stringify({ frames }),
      });
      await refreshMe();
      setFeedback({
        ok: true,
        message: `Face profile saved (${res.enrolled_angles.join(', ')}). You can now mark attendance!`,
      });
      setTab(0);
    } catch (err) {
      setFeedback({ ok: false, message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelfAttendance = async ({ image_base64, liveness_verified_client, action }) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest('/api/attendance/mark', {
        method: 'POST',
        body: JSON.stringify({
          image_base64,
          capture_mode: 'self',
          action: action || 'auto',
          liveness_verified_client,
          local_date: getLocalDateISO(),
          local_time: getLocalTime24(),
        }),
      });
      setFeedback({
        ok: true,
        message: `${res.message} (Confidence: ${(res.confidence * 100).toFixed(1)}%)`,
      });
      setHudRefresh((n) => n + 1);
      loadMyReport();
    } catch (err) {
      setFeedback({ ok: false, message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportMyCsv = async () => {
    const params = new URLSearchParams();
    if (fromDate) params.set('from_date', fromDate);
    if (toDate) params.set('to_date', toDate);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await fetch(`${API_BASE}/api/attendance/my/export${qs}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my_attendance_${user?.member_code || user?.username}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const applyQuickRange = (preset) => {
    const now = new Date();
    const today = getLocalDateISO(now);
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
    } else if (preset === 'month') {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      setFromDate(getLocalDateISO(first));
      setToDate(today);
    } else if (preset === '7d') {
      const prev = new Date(now.getTime() - 6 * 86400000);
      setFromDate(getLocalDateISO(prev));
      setToDate(today);
    }
  };

  const policy = organization?.attendance_policy || {};
  const customEntries = Object.entries(user?.custom_data || {}).filter(([, v]) => v);

  return (
    <Box className="cyber-bg min-h-screen w-full px-2 py-3 sm:px-4 sm:py-5">
      <Box sx={{ width: '100%', minWidth: 0 }}>
        <Stack spacing={{ xs: 2, sm: 3 }}>
          <Paper sx={{ p: { xs: 2, sm: 3 }, borderRadius: '6px' }}>
            <Stack direction="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" gap={2}>
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Shield color="primary" fontSize="small" />
                  <Typography variant="caption" color="primary" fontWeight={700} sx={{ overflowWrap: 'anywhere' }}>
                    {organization?.name} &bull; {terms.member_label.toUpperCase()} PORTAL
                  </Typography>
                </Stack>
                <Typography variant="h4" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>
                  Welcome, {user?.full_name}
                </Typography>
                <Stack direction="row" flexWrap="wrap" gap={0.75} alignItems="center" sx={{ mt: 1 }}>
                  {user?.member_code && (
                    <Chip size="small" label={`${terms.id_label}: ${user.member_code}`} variant="outlined" />
                  )}
                  <Chip size="small" label={`@${user?.username}`} variant="outlined" />
                  {user?.group_name && (
                    <Chip
                      size="small"
                      color="secondary"
                      variant="outlined"
                      label={`${user.group_name} (${formatTime12h(user.schedule_start)} – ${formatTime12h(
                        user.schedule_end
                      )})`}
                    />
                  )}
                  {user?.is_face_enrolled ? (
                    <Chip
                      size="small"
                      color="success"
                      variant="outlined"
                      icon={<CheckCircle />}
                      label={`Face Enrolled (${user.enrolled_angles.length} angles)`}
                    />
                  ) : (
                    <Chip size="small" color="warning" variant="outlined" label="Face Scan Required" />
                  )}
                </Stack>
              </Box>
              <Stack direction="row" flexWrap="wrap" gap={1}>
                <Button size="small" variant="outlined" startIcon={<AccountCircle />} onClick={() => setTab(2)}>
                  My Profile &amp; Report
                </Button>
                <Button size="small" variant="outlined" startIcon={<Logout />} onClick={logout}>
                  Sign Out
                </Button>
              </Stack>
            </Stack>
          </Paper>

          <Paper sx={{ px: { xs: 0.5, sm: 2 }, borderRadius: '6px' }}>
            <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
              <Tab icon={<FaceRetouchingNatural />} iconPosition="start" label="Mark Attendance" />
              <Tab
                icon={<CameraAlt />}
                iconPosition="start"
                label={user?.is_face_enrolled ? 'Update Face Scan' : 'Enroll Face (5 Angles)'}
              />
              <Tab
                icon={<AccountCircle />}
                iconPosition="start"
                label={`My Profile & Detailed Report (${logs.length})`}
              />
            </Tabs>
          </Paper>

          {feedback && (
            <Alert severity={feedback.ok ? 'success' : 'error'} variant="filled">
              {feedback.message}
            </Alert>
          )}

          {tab === 1 && (
            <>
              {policy.allow_self_enroll === false ? (
                <Alert severity="warning">
                  Self face enrollment is disabled by your {terms.org_label} admin. Please ask your admin to
                  enroll your face.
                </Alert>
              ) : (
                <BiometricScanner
                  mode="enroll"
                  headerTitle="MULTI-ANGLE ENROLLMENT"
                  onCompleteEnroll={handleSelfEnroll}
                  submitting={submitting}
                />
              )}
            </>
          )}

          {tab === 0 && (
            <>
              {!user?.is_face_enrolled ? (
                <Alert
                  severity="warning"
                  action={
                    <Button color="inherit" size="small" onClick={() => setTab(1)}>
                      Scan Now
                    </Button>
                  }
                >
                  Your face biometrics are not enrolled yet. Please complete the 5-Angle Face Scan first.
                </Alert>
              ) : policy.allow_self_attendance === false ? (
                <Alert severity="info">
                  Self check-in from personal devices is disabled by {organization?.name}. Please scan at the{' '}
                  <strong>Entry Gate Kiosk</strong>.
                </Alert>
              ) : (
                <BiometricScanner
                  mode="attendance"
                  identifyMode="self"
                  refreshTrigger={hudRefresh}
                  headerTitle="FACE RECOGNITION"
                  onCaptureAttendance={handleSelfAttendance}
                  submitting={submitting}
                />
              )}
            </>
          )}

          {tab === 2 && (
            <Stack spacing={3}>
              {/* Personal & Organization Profile Details */}
              <Paper sx={{ p: 3, borderRadius: '6px' }}>
                <Typography variant="h6" gutterBottom>
                  {terms.member_label} Profile Details
                </Typography>
                <Divider sx={{ mb: 2 }} />
                <Grid container spacing={2}>
                  <Grid item xs={12} sm={6} md={4}>
                    <Typography variant="caption" color="text.secondary">
                      Full Name
                    </Typography>
                    <Typography variant="body1" fontWeight={600}>
                      {user?.full_name}
                    </Typography>
                  </Grid>
                  <Grid item xs={12} sm={6} md={4}>
                    <Typography variant="caption" color="text.secondary">
                      {terms.id_label} / Username
                    </Typography>
                    <Typography variant="body1" className="font-mono text-cyan-300">
                      {user?.member_code || '—'} (@{user?.username})
                    </Typography>
                  </Grid>
                  <Grid item xs={12} sm={6} md={4}>
                    <Typography variant="caption" color="text.secondary">
                      {terms.org_label}
                    </Typography>
                    <Typography variant="body1">
                      {organization?.name} (<span className="font-mono">{organization?.slug}</span>)
                    </Typography>
                  </Grid>
                  <Grid item xs={12} sm={6} md={4}>
                    <Typography variant="caption" color="text.secondary">
                      {terms.group_label} &amp; Timing
                    </Typography>
                    <Typography variant="body2">
                      {user?.group_name
                        ? `${user.group_name} (${formatTime12h(user.schedule_start)} – ${formatTime12h(
                            user.schedule_end
                          )})`
                        : 'Unassigned'}
                    </Typography>
                  </Grid>
                  <Grid item xs={12} sm={6} md={4}>
                    <Typography variant="caption" color="text.secondary">
                      Contact (Phone / Email)
                    </Typography>
                    <Typography variant="body2">
                      {user?.phone || '—'} {user?.email ? `• ${user.email}` : ''}
                    </Typography>
                  </Grid>
                  <Grid item xs={12} sm={6} md={4}>
                    <Typography variant="caption" color="text.secondary">
                      Account Status &amp; Joined
                    </Typography>
                    <Typography variant="body2" sx={{ textTransform: 'capitalize' }}>
                      {user?.status || 'active'} &bull;{' '}
                      {user?.created_at ? formatDisplayDate(String(user.created_at).slice(0, 10)) : '—'}
                      {user?.valid_until ? ` • Valid until ${formatDisplayDate(user.valid_until)}` : ''}
                    </Typography>
                  </Grid>
                  {customEntries.map(([k, v]) => (
                    <Grid item xs={12} sm={6} md={4} key={k}>
                      <Typography variant="caption" color="text.secondary" sx={{ textTransform: 'capitalize' }}>
                        {k.replace(/_/g, ' ')}
                      </Typography>
                      <Typography variant="body2">{String(v)}</Typography>
                    </Grid>
                  ))}
                  <Grid item xs={12}>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                      Enrolled Biometric Angles
                    </Typography>
                    <Stack direction="row" spacing={1} flexWrap="wrap">
                      {(user?.enrolled_angles || []).length > 0 ? (
                        user.enrolled_angles.map((ang) => (
                          <Chip key={ang} size="small" color="success" variant="outlined" label={ang} />
                        ))
                      ) : (
                        <Typography variant="caption" color="warning.main">
                          No facial angles enrolled yet.
                        </Typography>
                      )}
                    </Stack>
                  </Grid>
                </Grid>
              </Paper>

              {/* Detailed Attendance Report KPIs */}
              {summary && (
                <Grid container spacing={2}>
                  <Grid item xs={6} sm={3}>
                    <Card>
                      <CardContent>
                        <Typography variant="caption" color="primary" fontWeight={700}>
                          ATTENDANCE RATE
                        </Typography>
                        <Typography variant="h4" sx={{ mt: 0.5 }}>
                          {summary.attendance_rate_pct}%
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          On-Time: {summary.on_time_pct}%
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
                        <Typography variant="h4" sx={{ mt: 0.5 }}>
                          {summary.total_duration_formatted}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {summary.unique_days} days / {summary.total_records} sessions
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
                        <Typography variant="h4" sx={{ mt: 0.5 }}>
                          {summary.present_count} / {summary.late_count}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Total Late: {summary.total_late_minutes}m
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
                        <Typography variant="h4" sx={{ mt: 0.5 }}>
                          {summary.half_day_count} / {summary.early_exit_count} / {summary.short_attendance_count}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Early Exit: {summary.total_early_leave_minutes}m
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                </Grid>
              )}

              {/* Filters & Detailed Records Table */}
              <Paper sx={{ p: 2.5, borderRadius: '6px' }}>
                <Stack direction="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" gap={2}>
                  <Stack direction="row" spacing={1} flexWrap="wrap">
                    <Button size="small" variant="outlined" onClick={() => applyQuickRange('all')}>
                      All Time
                    </Button>
                    <Button size="small" variant="outlined" onClick={() => applyQuickRange('month')}>
                      This Month
                    </Button>
                    <Button size="small" variant="outlined" onClick={() => applyQuickRange('7d')}>
                      Last 7 Days
                    </Button>
                  </Stack>
                  <Stack direction="row" spacing={1.5} flexWrap="wrap" alignItems="center">
                    <TextField
                      type="date"
                      size="small"
                      label="From"
                      InputLabelProps={{ shrink: true }}
                      value={fromDate}
                      onChange={(e) => setFromDate(e.target.value)}
                    />
                    <TextField
                      type="date"
                      size="small"
                      label="To"
                      InputLabelProps={{ shrink: true }}
                      value={toDate}
                      onChange={(e) => setToDate(e.target.value)}
                    />
                    <TextField
                      select
                      size="small"
                      label="Status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      sx={{ minWidth: 140 }}
                    >
                      <MenuItem value="">All</MenuItem>
                      <MenuItem value="present">Present</MenuItem>
                      <MenuItem value="late">Late</MenuItem>
                      <MenuItem value="half_day">Half Day</MenuItem>
                      <MenuItem value="early_exit">Early Exit</MenuItem>
                      <MenuItem value="short_attendance">Short Attendance</MenuItem>
                    </TextField>
                    <Button variant="contained" size="small" startIcon={<Download />} onClick={handleExportMyCsv}>
                      Download CSV Report
                    </Button>
                  </Stack>
                </Stack>
              </Paper>

              <TableContainer component={Paper} sx={{ overflowX: 'auto', width: '100%' }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Check In</TableCell>
                      <TableCell>Check Out</TableCell>
                      <TableCell>Available</TableCell>
                      <TableCell>Timing Flags</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Mode &amp; Confidence</TableCell>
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
                            {l.capture_mode} &bull; {(l.confidence_score * 100).toFixed(1)}%
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {logs.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7} align="center" sx={{ py: 4, color: '#94a3b8' }}>
                          No attendance records found for the selected filter.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </Stack>
          )}
        </Stack>
      </Box>
    </Box>
  );
}
