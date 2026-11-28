import React from 'react';
import { Box, MenuItem, Stack, TextField, Typography } from '@mui/material';

const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

function parse24h(hhmm) {
  const [hStr, mStr] = String(hhmm || '09:00').split(':');
  const h24 = Number(hStr);
  const mins = String(Math.floor((Number(mStr) || 0) / 5) * 5).padStart(2, '0');
  const period = h24 >= 12 ? 'PM' : 'AM';
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12, mins, period };
}

function to24h(hour12, mins, period) {
  let h24 = Number(hour12) % 12;
  if (period === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export default function TimePicker12h({ label, value, onChange }) {
  const { hour12, mins, period } = parse24h(value);

  return (
    <Box>
      {label && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
          {label}
        </Typography>
      )}
      <Stack direction="row" spacing={0.8}>
        <TextField
          select
          size="small"
          value={hour12}
          onChange={(e) => onChange(to24h(e.target.value, mins, period))}
          sx={{ minWidth: 68 }}
        >
          {HOURS_12.map((h) => (
            <MenuItem key={h} value={h}>
              {String(h).padStart(2, '0')}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          value={mins}
          onChange={(e) => onChange(to24h(hour12, e.target.value, period))}
          sx={{ minWidth: 68 }}
        >
          {MINUTES.map((m) => (
            <MenuItem key={m} value={m}>
              {m}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          value={period}
          onChange={(e) => onChange(to24h(hour12, mins, e.target.value))}
          sx={{ minWidth: 70 }}
        >
          <MenuItem value="AM">AM</MenuItem>
          <MenuItem value="PM">PM</MenuItem>
        </TextField>
      </Stack>
    </Box>
  );
}
