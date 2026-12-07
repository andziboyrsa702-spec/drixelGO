import { DrixTokens } from '@drixgo/shared';

export const COLORS = {
  // Compatibility aliases mapped to the shared DrixGO design tokens.
  navy950: DrixTokens.color.text,
  navy900: DrixTokens.color.primary,
  navy800: '#33302B',
  navy700: '#4A4640',
  lime: DrixTokens.color.success,
  limeHover: '#176332',
  surface: DrixTokens.color.background,
  white: DrixTokens.color.surface,
  slate100: DrixTokens.color.surfaceSubtle,
  slate200: DrixTokens.color.borderSubtle,
  slate300: DrixTokens.color.border,
  slate400: DrixTokens.color.textMuted,
  slate500: DrixTokens.color.textSecondary,
  slate600: '#55514B',
  slate700: '#3E3A35',
  emerald600: DrixTokens.color.success,
  emerald100: '#E7F3E9',
  amber600: DrixTokens.color.warning,
  amber100: DrixTokens.color.warningSurface,
  red600: DrixTokens.color.danger,
  red700: '#A91F1F',
  red50: '#FFF0EF',
  red200: '#F3C5C1',
  accent: DrixTokens.color.accent,
} as const;
