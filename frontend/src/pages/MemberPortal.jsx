import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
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
  Typography,
} from '@mui/material';
import CameraAlt from '@mui/icons-material/CameraAlt';
import CheckCircle from '@mui/icons-material/CheckCircle';
import FaceRetouchingNatural from '@mui/icons-material/FaceRetouchingNatural';
import History from '@mui/icons-material/History';
import Logout from '@mui/icons-material/Logout';
import Shield from '@mui/icons-material/Shield';
import { apiRequest } from '../api/client';
import BiometricScanner from '../components/BiometricScanner';
import { useAuth } from '../context/AuthContext';
import { formatDisplayDate, formatTimestamp12h, getLocalDateISO, getLocalTime24 } from '../utils/datetime';

export default function MemberPortal() {
  const { user, organization, terms, logout, refreshMe } = useAuth();
  const [tab, setTab] = useState(user?.is_face_enrolled ? 0 : 1);
  const [logs, setLogs] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [hudRefresh, setHudRefresh] = useState(0);

  const loadMyLogs = async () => {
    try {
      const data = await apiRequest('/api/attendance/my');
      setLogs(data.logs || []);
    } catch {}
  };

  useEffect(() => {
    loadMyLogs();
  }, []);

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
      loadMyLogs();
    } catch (err) {
      setFeedback({ ok: false, message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const policy = organization?.attendance_policy || {};

  return (
    <Box className="cyber-bg min-h-screen px-4 py-6">
      <Box maxWidth="lg" mx="auto">
        <Stack spacing={3}>
          <Paper sx={{ p: 3, borderRadius: 4 }}>
            <Stack direction="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" gap={2}>
              <Box>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Shield color="primary" fontSize="small" />
                  <Typography variant="caption" color="primary" fontWeight={700}>
                    {organization?.name} &bull; {terms.member_label.toUpperCase()} PORTAL
                  </Typography>
                </Stack>
                <Typography variant="h4" sx={{ mt: 0.5 }}>
                  Welcome, {user?.full_name}
                </Typography>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1 }}>
                  <Chip size="small" label={`@${user?.username}`} variant="outlined" />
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
              <Button variant="outlined" startIcon={<Logout />} onClick={logout}>
                Sign Out
              </Button>
            </Stack>
          </Paper>

          <Paper sx={{ px: 2, borderRadius: 3 }}>
            <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
              <Tab icon={<FaceRetouchingNatural />} iconPosition="start" label="Mark Attendance" />
              <Tab
                icon={<CameraAlt />}
                iconPosition="start"
                label={user?.is_face_enrolled ? 'Update Face Scan' : 'Enroll Face (5 Angles)'}
              />
              <Tab icon={<History />} iconPosition="start" label={`My History (${logs.length})`} />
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
            <TableContainer component={Paper}>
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
                        No attendance records yet.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Stack>
      </Box>
    </Box>
  );
}
