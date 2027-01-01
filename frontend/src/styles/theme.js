import { createTheme, alpha } from '@mui/material/styles';

/**
 * Pinned Vita Stay tokens. Hex lives here; :root in global.css mirrors these names.
 * teal* aliases keep existing call sites on the new jobs:
 * fills/indicators → parrot, text on cream → accessible green.
 */
export const brand = {
  navy: '#0B1D3A',
  navyDark: '#0B1D3A',
  navyMid: '#132B52',
  navyLight: '#132B52',
  elevated: '#132B52',
  cream: '#F7F2E2',
  parrot: '#77D626',
  parrotHover: '#5CB816',
  greenText: '#2E7D1B',
  ink: '#0F172A',
  teal: '#77D626',
  tealDark: '#2E7D1B',
  tealLight: '#77D626',
  tealSoft: '#F7F2E2',
  mist: '#F7F2E2',
  charcoal: '#0F172A',
  borderOnDark: 'rgba(247, 242, 226, 0.12)',
};

/** Phones, tablets and any finger-driven screen: controls are at least 44px so they can be tapped. */
export const touchQuery = '@media (max-width: 899.95px), (pointer: coarse)';
const TOUCH = 44;

const sharedTypography = {
  fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  h1: { fontWeight: 700, letterSpacing: '-0.02em' },
  h2: { fontWeight: 700, letterSpacing: '-0.02em' },
  h3: { fontWeight: 600, letterSpacing: '-0.01em' },
  h4: { fontWeight: 600, letterSpacing: '-0.01em' },
  h5: { fontWeight: 600 },
  h6: { fontWeight: 600 },
  body1: { lineHeight: 1.5 },
  body2: { lineHeight: 1.5 },
  button: { textTransform: 'none', fontWeight: 600, letterSpacing: '0.01em' },
};

const pressable = {
  transition: [
    'transform 0.16s cubic-bezier(0.22, 1, 0.36, 1)',
    'box-shadow 0.2s ease',
    'background 0.2s ease',
    'background-color 0.2s ease',
    'border-color 0.2s ease',
    'color 0.2s ease',
    'filter 0.2s ease',
  ].join(', '),
  '@media (hover: hover) and (pointer: fine)': {
    '&:hover': { transform: 'translateY(-1px)' },
  },
  '&:active': { transform: 'translateY(1px) scale(0.97)' },
  '&.Mui-disabled': { transform: 'none', boxShadow: 'none', filter: 'none' },
};

const whiteButton = {
  color: `${brand.ink} !important`,
  backgroundColor: brand.cream,
  backgroundImage: 'none',
  border: `1px solid ${alpha(brand.navy, 0.14)}`,
  boxShadow: `0 1px 3px ${alpha(brand.navyDark, 0.14)}`,
  '@media (hover: hover) and (pointer: fine)': {
    '&:hover': {
      color: `${brand.ink} !important`,
      backgroundColor: brand.cream,
      backgroundImage: 'none',
      boxShadow: `0 2px 8px ${alpha(brand.navyDark, 0.18)}`,
    },
  },
  '&:active': {
    backgroundColor: alpha(brand.navy, 0.06),
    boxShadow: `inset 0 2px 4px ${alpha('#000', 0.12)}`,
  },
  '&.Mui-disabled': {
    color: `${alpha(brand.navy, 0.38)} !important`,
    backgroundColor: alpha(brand.cream, 0.7),
    backgroundImage: 'none',
    border: `1px dashed ${alpha(brand.navy, 0.2)}`,
    boxShadow: 'none',
  },
  '& .MuiButton-startIcon, & .MuiButton-endIcon, & .MuiSvgIcon-root': {
    color: 'inherit',
  },
};

const glassStyles = (mode) => ({
  MuiCssBaseline: {
    styleOverrides: {
      ':root': {
        '--vs-navy': brand.navy,
        '--vs-elevated': brand.elevated,
        '--vs-cream': brand.cream,
        '--vs-parrot': brand.parrot,
        '--vs-parrot-hover': brand.parrotHover,
        '--vs-green-text': brand.greenText,
        '--vs-text-on-dark': brand.cream,
        '--vs-text-on-light': brand.ink,
        '--vs-border-on-dark': brand.borderOnDark,
      },
      html: {
        scrollBehavior: 'auto',
      },
      body: {
        backgroundColor: mode === 'dark' ? brand.navy : brand.cream,
        color: mode === 'dark' ? brand.cream : brand.ink,
        lineHeight: 1.5,
        overscrollBehaviorY: 'none',
      },
      '*:focus-visible': {
        outline: `2px solid ${brand.parrot}`,
        outlineOffset: '2px',
      },
      '::-webkit-scrollbar-thumb': {
        background: mode === 'dark' ? alpha(brand.teal, 0.35) : alpha(brand.navy, 0.25),
      },
      '::-webkit-scrollbar-thumb:hover': {
        background: mode === 'dark' ? alpha(brand.teal, 0.55) : alpha(brand.navy, 0.4),
      },
    },
  },
  MuiPaper: {
    styleOverrides: {
      root: {
        backgroundImage: 'none',
        borderRadius: 16,
        backgroundColor: mode === 'dark' ? brand.elevated : '#FFFFFF',
        color: mode === 'dark' ? brand.cream : brand.ink,
        border: `1px solid ${mode === 'dark' ? brand.borderOnDark : alpha(brand.navy, 0.12)}`,
      },
    },
  },
  MuiCard: {
    styleOverrides: {
      root: {
        borderRadius: 16,
        color: mode === 'dark' ? brand.cream : brand.ink,
        backgroundColor: mode === 'dark' ? brand.elevated : '#FFFFFF',
        border: `1px solid ${mode === 'dark' ? brand.borderOnDark : alpha(brand.navy, 0.12)}`,
        boxShadow: mode === 'dark'
          ? `0 1px 2px ${alpha('#000', 0.24)}, 0 8px 20px ${alpha(brand.navyDark, 0.28)}`
          : `0 1px 2px ${alpha(brand.navy, 0.04)}, 0 8px 20px ${alpha(brand.navy, 0.06)}`,
      },
    },
  },
  MuiDrawer: {
    styleOverrides: {
      paper: {
        borderRadius: 0,
        backgroundColor: brand.elevated,
        borderRight: `1px solid ${brand.borderOnDark}`,
        color: brand.cream,
        backgroundImage: 'none',
      },
    },
  },
  MuiStack: {
    // Real gaps, so buttons that wrap to a second row line up.
    defaultProps: { useFlexGap: true },
  },
  MuiAppBar: {
    styleOverrides: {
      root: {
        borderRadius: 0,
        boxShadow: 'none',
        backgroundColor: brand.navy,
        borderBottom: `1px solid ${brand.borderOnDark}`,
        color: brand.cream,
      },
    },
  },
  MuiButton: {
    defaultProps: {
      disableElevation: true,
      disableRipple: true,
    },
    styleOverrides: {
      root: {
        ...pressable,
        borderRadius: 10,
        fontWeight: 700,
        letterSpacing: '0.01em',
        lineHeight: 1.2,
        padding: '8px 18px',
        minHeight: 40,
        [touchQuery]: { minHeight: TOUCH, minWidth: TOUCH },
        textTransform: 'none',
        '&:focus-visible': {
          outline: `2px solid ${brand.parrot} !important`,
          outlineColor: `${brand.parrot} !important`,
          outlineOffset: '2px',
        },
      },
      sizeSmall: {
        minHeight: 32,
        [touchQuery]: { minHeight: TOUCH },
        padding: '5px 14px',
        fontSize: '0.8125rem',
        borderRadius: 8,
      },
      sizeLarge: {
        minHeight: 48,
        padding: '12px 22px',
        fontSize: '0.95rem',
      },
      startIcon: {
        marginRight: 8,
        '& > *:nth-of-type(1)': { fontSize: '1.125rem' },
      },
      endIcon: {
        marginLeft: 8,
        '& > *:nth-of-type(1)': { fontSize: '1.125rem' },
      },
      containedPrimary: {
        backgroundColor: brand.parrot,
        color: `${brand.ink} !important`,
        border: 'none',
        transition: 'background-color 180ms ease, color 180ms ease',
        '&:hover': {
          backgroundColor: brand.parrotHover,
          color: `${brand.ink} !important`,
        },
        '&:focus-visible': {
          outline: `2px solid ${brand.parrot} !important`,
          outlineColor: `${brand.parrot} !important`,
          outlineOffset: '2px',
        },
      },
      containedSecondary: {
        backgroundColor: brand.cream,
        color: `${brand.ink} !important`,
        border: `1px solid ${alpha(brand.navy, 0.18)}`,
        '&:hover': {
          backgroundColor: brand.cream,
          color: `${brand.ink} !important`,
        },
      },
      containedError: {
        backgroundColor: brand.ink,
        color: brand.cream,
        border: 'none',
      },
      containedSuccess: {
        backgroundColor: brand.greenText,
        color: brand.cream,
        border: 'none',
      },
      outlined: {
        backgroundColor: brand.cream,
        border: `1px solid ${alpha(brand.navy, 0.18)}`,
        color: brand.ink,
        '@media (hover: hover) and (pointer: fine)': {
          '&:hover': {
            backgroundColor: brand.mist,
            borderColor: alpha(brand.navy, 0.28),
            color: brand.navy,
          },
        },
      },
      outlinedPrimary: {
        backgroundColor: brand.cream,
        border: `1px solid ${alpha(brand.navy, 0.22)}`,
        color: brand.ink,
      },
      outlinedError: {
        backgroundColor: brand.cream,
        border: `1px solid ${alpha(brand.ink, 0.45)}`,
        color: brand.ink,
      },
      text: {
        backgroundColor: 'transparent',
        border: 'none',
        boxShadow: 'none',
        '@media (hover: hover) and (pointer: fine)': {
          '&:hover': { backgroundColor: alpha(brand.navy, 0.06) },
        },
      },
      textError: {
        color: brand.ink,
        backgroundColor: 'transparent',
        border: 'none',
      },
      // White pill only when forced via inherit on navy chrome (AppBar CTAs)
      containedInherit: whiteButton,
      outlinedInherit: whiteButton,
    },
  },
  MuiIconButton: {
    defaultProps: { disableRipple: true },
    styleOverrides: {
      root: {
        transition: 'transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.16s ease',
        '@media (hover: hover) and (pointer: fine)': {
          '&:hover': { transform: 'translateY(-1px)' },
        },
        '&:active': { transform: 'scale(0.9)' },
        // Autocomplete draws its own small icons inside the field.
        [touchQuery]: { '&:not(.MuiAutocomplete-popupIndicator):not(.MuiAutocomplete-clearIndicator)': { minWidth: TOUCH, minHeight: TOUCH } },
        '&.Mui-disabled': { transform: 'none' },
      },
    },
  },
  MuiToggleButton: {
    defaultProps: { disableRipple: true },
    styleOverrides: {
      root: {
        ...pressable,
        textTransform: 'none',
        fontWeight: 600,
        [touchQuery]: { minWidth: TOUCH, minHeight: TOUCH },
      },
    },
  },
  MuiFab: {
    defaultProps: { disableRipple: true },
    styleOverrides: {
      root: {
        ...pressable,
        color: brand.ink,
        backgroundColor: brand.parrot,
        boxShadow: `0 2px 8px ${alpha(brand.navy, 0.28)}`,
      },
      primary: {
        color: brand.ink,
        backgroundColor: brand.parrot,
        '&:hover': { backgroundColor: brand.parrotHover, color: brand.ink },
      },
    },
  },
  MuiDialogActions: {
    styleOverrides: {
      root: {
        gap: 8,
        flexWrap: 'wrap',
        padding: '16px 24px',
        '& > :not(style) ~ :not(style)': { marginLeft: 0 },
        '& .MuiButton-root:active': { transform: 'none' },
      },
    },
  },
  MuiTextField: {
    styleOverrides: {
      root: {
        '& .MuiOutlinedInput-root': {
          borderRadius: 10,
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: brand.parrot,
          },
        },
        '& .MuiInputLabel-root.Mui-focused': {
          color: mode === 'dark' ? brand.parrot : brand.greenText,
        },
      },
    },
  },
  MuiInputBase: {
    styleOverrides: {
      root: {
        color: brand.ink,
        colorScheme: 'light',
      },
      input: {
        color: `${brand.ink} !important`,
        WebkitTextFillColor: `${brand.ink} !important`,
        caretColor: brand.ink,
        '&::placeholder': {
          color: brand.ink,
          opacity: 1,
          WebkitTextFillColor: brand.ink,
        },
        '&:-webkit-autofill, &:-webkit-autofill:hover, &:-webkit-autofill:focus': {
          WebkitTextFillColor: `${brand.ink} !important`,
          caretColor: brand.ink,
          boxShadow: `0 0 0 1000px ${brand.cream} inset`,
        },
      },
    },
  },
  MuiOutlinedInput: {
    styleOverrides: {
      root: {
        color: brand.ink,
        backgroundColor: brand.cream,
        colorScheme: 'light',
        [touchQuery]: { minHeight: TOUCH },
        '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
          borderColor: brand.parrot,
        },
      },
      input: {
        color: `${brand.ink} !important`,
        WebkitTextFillColor: `${brand.ink} !important`,
        caretColor: brand.ink,
      },
    },
  },
  MuiChip: {
    styleOverrides: {
      root: { borderRadius: 8, '&.MuiChip-clickable': { [touchQuery]: { minHeight: TOUCH, minWidth: TOUCH } } },
      outlinedPrimary: {
        borderColor: alpha(mode === 'dark' ? brand.tealLight : brand.navy, 0.45),
        color: mode === 'dark' ? brand.tealLight : brand.navy,
      },
      filledPrimary: {
        color: brand.cream,
      },
      outlinedSecondary: {
        borderColor: alpha(brand.teal, 0.5),
        color: mode === 'dark' ? brand.tealLight : brand.tealDark,
      },
      filledSecondary: {
        color: brand.cream,
      },
      outlinedDefault: {
        borderColor: mode === 'dark' ? brand.borderOnDark : alpha(brand.navy, 0.25),
        color: mode === 'dark' ? brand.cream : brand.ink,
      },
    },
  },
  MuiTableCell: {
    styleOverrides: {
      head: {
        backgroundColor: mode === 'dark' ? brand.elevated : brand.cream,
        color: mode === 'dark' ? brand.cream : brand.ink,
        fontWeight: 600,
      },
      stickyHeader: {
        backgroundColor: mode === 'dark' ? brand.elevated : brand.cream,
        color: mode === 'dark' ? brand.cream : brand.ink,
      },
    },
  },
  MuiTableSortLabel: {
    styleOverrides: {
      root: { [touchQuery]: { minHeight: TOUCH, minWidth: TOUCH } },
    },
  },
  MuiTablePagination: {
    styleOverrides: {
      select: { [touchQuery]: { minHeight: `${TOUCH}px !important`, lineHeight: `${TOUCH}px`, paddingTop: 0, paddingBottom: 0 } },
      root: {
        color: mode === 'dark' ? brand.cream : brand.ink,
      },
    },
  },
  MuiListItemButton: {
    styleOverrides: {
      root: {
        borderRadius: 10,
        '&.Mui-selected': {
          backgroundColor: alpha(brand.teal, mode === 'dark' ? 0.18 : 0.12),
          color: mode === 'dark' ? brand.tealLight : brand.navy,
          '& .MuiListItemIcon-root': {
            color: mode === 'dark' ? brand.tealLight : brand.tealDark,
          },
          '&:hover': {
            backgroundColor: alpha(brand.teal, mode === 'dark' ? 0.24 : 0.16),
          },
        },
      },
    },
  },
  MuiMenuItem: {
    styleOverrides: {
      root: { [touchQuery]: { minHeight: TOUCH, whiteSpace: 'normal' } },
    },
  },
  MuiFormControlLabel: {
    styleOverrides: {
      root: { [touchQuery]: { minHeight: TOUCH } },
    },
  },
  MuiTab: {
    styleOverrides: {
      root: {
        [touchQuery]: { minHeight: TOUCH },
        '&.Mui-selected': {
          color: mode === 'dark' ? brand.tealLight : brand.tealDark,
        },
      },
    },
  },
  MuiTabs: {
    // Tab rows scroll sideways when they do not fit, so the last tabs stay reachable on phones.
    defaultProps: { variant: 'scrollable', scrollButtons: 'auto', allowScrollButtonsMobile: true },
    styleOverrides: {
      scrollButtons: { [touchQuery]: { width: TOUCH }, '&.Mui-disabled': { opacity: 0.3 } },
      indicator: { backgroundColor: brand.parrot },
    },
  },
  MuiSwitch: {
    styleOverrides: {
      colorPrimary: {
        '&.Mui-checked': { color: mode === 'dark' ? brand.parrot : brand.greenText },
        '&.Mui-checked + .MuiSwitch-track': { backgroundColor: mode === 'dark' ? brand.parrot : brand.greenText },
      },
    },
  },
  MuiCheckbox: {
    styleOverrides: {
      colorPrimary: {
        '&.Mui-checked': { color: mode === 'dark' ? brand.parrot : brand.greenText },
      },
      root: { [touchQuery]: { minWidth: TOUCH, minHeight: TOUCH } },
    },
  },
  MuiRadio: {
    styleOverrides: {
      colorPrimary: {
        '&.Mui-checked': { color: mode === 'dark' ? brand.parrot : brand.greenText },
      },
    },
  },
  MuiLinearProgress: {
    styleOverrides: {
      colorPrimary: {
        backgroundColor: mode === 'dark' ? alpha(brand.parrot, 0.24) : alpha(brand.greenText, 0.2),
      },
      barColorPrimary: {
        backgroundColor: brand.parrot,
        backgroundImage: 'none',
      },
    },
  },
  MuiLink: {
    styleOverrides: {
      root: { color: mode === 'dark' ? brand.parrot : brand.greenText },
    },
  },
  MuiDialog: {
    styleOverrides: {
      paper: {
        backgroundColor: brand.cream,
        color: brand.ink,
      },
    },
  },
  MuiDialogTitle: {
    styleOverrides: {
      root: {
        color: brand.ink,
      },
    },
  },
});

export const createAppTheme = (mode = 'light') =>
  createTheme({
    palette: {
      mode,
      primary: {
        main: brand.navy,
        light: brand.elevated,
        dark: brand.navy,
        contrastText: brand.cream,
      },
      secondary: {
        main: brand.greenText,
        light: brand.parrot,
        dark: brand.greenText,
        contrastText: brand.cream,
      },
      info: {
        main: mode === 'dark' ? '#D6E2F5' : brand.navy,
        light: mode === 'dark' ? '#D6E2F5' : brand.elevated,
        dark: brand.navy,
        contrastText: mode === 'dark' ? brand.ink : brand.cream,
      },
      success: {
        main: mode === 'dark' ? brand.parrot : brand.greenText,
        contrastText: mode === 'dark' ? brand.ink : brand.cream,
      },
      warning: {
        main: mode === 'dark' ? '#F3C969' : '#8A5A00',
        contrastText: mode === 'dark' ? brand.ink : brand.cream,
      },
      error: {
        main: mode === 'dark' ? '#F0B4B4' : '#9B2C2C',
        contrastText: mode === 'dark' ? brand.ink : brand.cream,
      },
      background: {
        default: mode === 'dark' ? brand.navy : brand.cream,
        paper: mode === 'dark' ? brand.elevated : '#FFFFFF',
      },
      text: {
        primary: mode === 'dark' ? brand.cream : brand.ink,
        secondary: mode === 'dark' ? alpha(brand.cream, 0.78) : alpha(brand.ink, 0.68),
      },
      divider: mode === 'dark' ? brand.borderOnDark : alpha(brand.navy, 0.12),
    },
    typography: sharedTypography,
    shape: { borderRadius: 12 },
    components: glassStyles(mode),
  });

export default createAppTheme;
