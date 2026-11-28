import { createTheme } from '@mui/material/styles';

const mobileHeading = {
  '@media (max-width:600px)': {
    fontSize: '15px',
    lineHeight: 1.35,
  },
};

const mobileSubheading = {
  '@media (max-width:600px)': {
    fontSize: '10px',
    lineHeight: 1.35,
  },
};

const cyberTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: {
      main: '#00e5ff',
      dark: '#00b8d4',
      contrastText: '#020817',
    },
    secondary: {
      main: '#818cf8',
    },
    success: {
      main: '#34d399',
    },
    warning: {
      main: '#fbbf24',
    },
    error: {
      main: '#fb7185',
    },
    background: {
      default: '#020817',
      paper: 'rgba(7, 21, 54, 0.72)',
    },
    text: {
      primary: '#f1f5f9',
      secondary: '#94a3b8',
    },
  },
  shape: {
    borderRadius: 6,
  },
  typography: {
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
    h3: { fontWeight: 800, ...mobileHeading },
    h4: { fontWeight: 700, letterSpacing: '0.02em', ...mobileHeading },
    h5: { fontWeight: 700, letterSpacing: '0.02em', ...mobileHeading },
    h6: { fontWeight: 600, ...mobileHeading },
    subtitle1: { ...mobileSubheading },
    subtitle2: { ...mobileSubheading },
    caption: { ...mobileSubheading },
    overline: { ...mobileSubheading },
    body1: {
      '@media (max-width:600px)': { fontSize: '12px', lineHeight: 1.45 },
    },
    body2: {
      '@media (max-width:600px)': { fontSize: '11px', lineHeight: 1.4 },
    },
    button: {
      textTransform: 'none',
      fontWeight: 600,
      '@media (max-width:600px)': { fontSize: '12px' },
    },
  },
  components: {
    MuiPaper: {
      styleOverrides: {
        root: {
          borderRadius: '6px',
          backgroundImage: 'none',
          backgroundColor: 'rgba(6, 19, 49, 0.68)',
          backdropFilter: 'blur(20px)',
          border: '1px solid rgba(34, 211, 238, 0.22)',
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.4)',
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: '6px',
          backgroundImage: 'none',
          backgroundColor: 'rgba(6, 19, 49, 0.65)',
          backdropFilter: 'blur(20px)',
          border: '1px solid rgba(34, 211, 238, 0.24)',
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: '6px',
        },
        containedPrimary: {
          background: 'linear-gradient(135deg, #00e5ff 0%, #2563eb 100%)',
          color: '#ffffff',
          boxShadow: '0 4px 20px rgba(0, 229, 255, 0.28)',
          '&:hover': {
            background: 'linear-gradient(135deg, #22d3ee 0%, #3b82f6 100%)',
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: '6px',
          '@media (max-width:600px)': {
            fontSize: '10px',
            height: '22px',
          },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: '6px',
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: '6px',
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: '6px',
          backgroundColor: 'rgba(5, 16, 42, 0.92)',
          backdropFilter: 'blur(24px)',
          border: '1px solid rgba(34, 211, 238, 0.3)',
        },
      },
    },
  },
});

export default cyberTheme;
