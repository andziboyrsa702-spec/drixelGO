/**
 * DrixGO shared design system.
 * Keep visual decisions here so Passenger, Driver and Control stay consistent.
 */
export const DrixTokens = {
  color: {
    background: '#FAF8F5',
    surface: '#FFFFFF',
    surfaceSubtle: '#F1EEE8',
    text: '#1A1A1A',
    textSecondary: '#6B6B6B',
    textMuted: '#77736D',
    primary: '#1A1A1A',
    onPrimary: '#FFFFFF',
    accent: '#E8590C',
    success: '#1F7A3A',
    warning: '#B84700',
    warningSurface: '#FFF4E0',
    danger: '#C92A2A',
    border: '#DEDAD3',
    borderSubtle: '#EAE6DF',
  },
  type: {
    caption: 12,
    body: 14,
    title: 17,
    section: 24,
    metric: 36,
    regular: '400' as const,
    medium: '500' as const,
  },
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 40 },
  radius: { card: 16, button: 12, pill: 999 },
  control: { minTap: 48, seatStepper: 56, hairline: 0.5 },
} as const;

export const formatZarAmount = (amount: number): string =>
  new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
