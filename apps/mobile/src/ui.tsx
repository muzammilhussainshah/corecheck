import { type ReactNode, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

/**
 * A screen that keeps the focused field above the keyboard. The app draws
 * edge to edge (gradle.properties edgeToEdgeEnabled), so Android no longer
 * shrinks the window for the keyboard (adjustResize has no effect): the
 * padding has to come from here on both platforms.
 */
export function KeyboardScreen({
  style,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <KeyboardAvoidingView style={[{ flex: 1 }, style]} behavior="padding">
      {children}
    </KeyboardAvoidingView>
  );
}

/** The CoreCheck palette, shared with the web app (packages/ui/src/theme.ts). */
export const colors = {
  brand: '#166AD8',
  brandDark: '#0F4FA8',
  brandMark: '#1D5096',
  brandSoft: '#EAF3FE',
  brandBorder: '#A6C8F9',
  title: '#202939',
  text: '#364152',
  muted: '#697586',
  faint: '#9AA4B2',
  border: '#E3E8EF',
  borderStrong: '#CDD5DF',
  page: '#F4F6FA',
  surface: '#FFFFFF',
  danger: '#D92D20',
  dangerText: '#B42318',
  dangerSoft: '#FEF3F2',
  dangerBorder: '#FECDCA',
  warning: '#DC6803',
  warningText: '#B54708',
  warningSoft: '#FFFAEB',
  warningBorder: '#FEDF89',
  success: '#079455',
  successText: '#067647',
  successSoft: '#ECFDF3',
  successBorder: '#ABEFC6',
};

/** Outline icons drawn from Tabler's set, the one the web app uses. */
const ICONS = {
  back: 'M15 6l-6 6l6 6',
  chevron: 'M9 6l6 6l-6 6',
  qr: 'M4 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z M14 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z M4 15a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z M14 14h3 M20 14v.01 M14 14v3 M14 20h3 M17 17h3 M20 17v3 M7 7v.01 M17 7v.01 M7 17v.01',
  refresh:
    'M20 11a8.1 8.1 0 0 0-15.5-2m-.5-4v4h4 M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4',
  logout:
    'M14 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2 M9 12h12l-3-3 M18 15l3-3',
  camera:
    'M5 7h1a2 2 0 0 0 2-2a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2 M9 13a3 3 0 1 0 6 0a3 3 0 0 0-6 0',
  photo:
    'M15 8h.01 M3 6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z M3 16l5-5c.928-.893 2.072-.893 3 0l5 5 M14 14l1-1c.928-.893 2.072-.893 3 0l3 3',
  eye: 'M10 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0 M21 12c-2.4 4-5.4 6-9 6c-3.6 0-6.6-2-9-6c2.4-4 5.4-6 9-6c3.6 0 6.6 2 9 6',
  eyeOff:
    'M10.585 10.587a2 2 0 0 0 2.829 2.828 M16.681 16.673a8.717 8.717 0 0 1-4.681 1.327c-3.6 0-6.6-2-9-6c1.272-2.12 2.712-3.678 4.32-4.674m2.86-1.146a9.055 9.055 0 0 1 1.82-.18c3.6 0 6.6 2 9 6c-.666 1.11-1.379 2.067-2.138 2.87 M3 3l18 18',
  alert: 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0 M12 8v4 M12 16h.01',
  info: 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0 M12 9h.01 M11 12h1v4h1',
  success: 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0 M9 12l2 2l4-4',
  check: 'M5 12l5 5l10-10',
  wifiOff:
    'M12 18h.01 M9.172 15.172a4 4 0 0 1 5.656 0 M6.343 12.343a7.963 7.963 0 0 1 3.864-2.14m4.163.155a7.965 7.965 0 0 1 3.287 2 M3.515 9.515a12 12 0 0 1 3.544-2.455m3.101-.92a12 12 0 0 1 10.325 3.374 M3 3l18 18',
  pin: 'M9 11a3 3 0 1 0 6 0a3 3 0 0 0-6 0 M17.657 16.657l-4.243 4.243a2 2 0 0 1-2.827 0l-4.244-4.243a8 8 0 1 1 11.314 0z',
  calendar:
    'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z M16 3v4 M8 3v4 M4 11h16',
  clipboard:
    'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2 M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2 M9 12h.01 M13 12h2 M9 16h.01 M13 16h2',
  server:
    'M3 7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z M3 15a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z M7 8v.01 M7 16v.01',
  user: 'M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0 M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2',
  lock: 'M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z M11 16a1 1 0 1 0 2 0a1 1 0 0 0-2 0 M8 11V7a4 4 0 1 1 8 0v4',
  close: 'M18 6L6 18 M6 6l12 12',
  tool: 'M7 10h3v-3l-3.5-3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1-3 3l-6-6a6 6 0 0 1-8-8l3.5 3.5',
  keyboard:
    'M2 8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z M6 10v.01 M10 10v.01 M14 10v.01 M18 10v.01 M6 14v.01 M18 14v.01 M10 14h4',
  cloud:
    'M6.657 18C4.085 18 2 15.993 2 13.517c0-2.475 2.085-4.482 4.657-4.482c.393-1.762 1.794-3.2 3.675-3.773c1.88-.572 3.956-.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.913 0 3.464 1.56 3.464 3.486c0 1.927-1.551 3.487-3.465 3.487H6.657 M10 13l2 2l3-3',
  message:
    'M8 9h8 M8 13h6 M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-5l-5 3v-3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z',
  bell: 'M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3H4a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6 M9 17v1a3 3 0 0 0 6 0v-1',
  warning:
    'M12 9v4 M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636-2.87L13.637 3.59a1.914 1.914 0 0 0-3.274 0z M12 16h.01',
  shield:
    'M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1-8.5 15a12 12 0 0 1-8.5-15a12 12 0 0 0 8.5-3 M9 12l2 2l4-4',
  trash: 'M4 7h16 M10 11v6 M14 11v6 M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12 M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3',
};

export type IconName = keyof typeof ICONS;

export const Icon = ({
  name,
  size = 20,
  color = colors.text,
  stroke = 2,
}: {
  name: IconName;
  size?: number;
  color?: string;
  stroke?: number;
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d={ICONS[name]}
      stroke={color}
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const LogoMark = ({ size = 40 }: { size?: number }) => (
  <Image
    source={require('./assets/logo-mark.png')}
    style={{ width: size, height: size }}
    accessibilityIgnoresInvertColors
  />
);

export const Wordmark = ({ width = 160 }: { width?: number }) => (
  <Image
    source={require('./assets/logo-wordmark.png')}
    style={{ width, height: width * 0.15 }}
    resizeMode="contain"
    accessibilityLabel="CoreCheck"
  />
);

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export const Button = ({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  compact,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) => {
  const tint =
    variant === 'primary' || variant === 'danger' ? '#fff' : colors.brand;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || loading }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'danger' && styles.buttonDanger,
        variant === 'ghost' && styles.buttonGhost,
        pressed && styles.pressed,
        (disabled || loading) && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={tint} />
      ) : (
        <>
          {icon && <Icon name={icon} color={tint} size={compact ? 18 : 20} />}
          <Text
            style={[
              styles.buttonText,
              compact && styles.buttonTextCompact,
              { color: tint },
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
};

/** A square icon-only button, e.g. in a header bar. */
export const IconButton = ({
  icon,
  label,
  onPress,
  color = colors.text,
  disabled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    disabled={disabled}
    hitSlop={8}
    style={({ pressed }) => [
      styles.iconButton,
      pressed && styles.pressed,
      disabled && styles.disabled,
    ]}
  >
    <Icon name={icon} color={color} size={22} />
  </Pressable>
);

export const Field = ({
  label,
  icon,
  hint,
  error,
  right,
  ...input
}: {
  label: string;
  icon?: IconName;
  hint?: string;
  error?: string | null;
  right?: ReactNode;
} & TextInputProps) => {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputBox,
          focused && styles.inputFocused,
          !!error && styles.inputError,
        ]}
      >
        {icon && (
          <Icon
            name={icon}
            size={20}
            color={focused ? colors.brand : colors.faint}
          />
        )}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.faint}
          style={styles.inputText}
          {...input}
          onFocus={(event) => {
            setFocused(true);
            input.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            input.onBlur?.(event);
          }}
        />
        {right}
      </View>
      {!!error && <Text style={styles.errorText}>{error}</Text>}
      {!error && !!hint && <Text style={styles.hint}>{hint}</Text>}
    </View>
  );
};

/**
 * Six digit boxes in two groups of three, as on the web sign-in. A hidden
 * field takes the typing; the boxes show the digits, masked until "Show PIN"
 * below them is pressed. `aside` sits opposite that control, e.g. a help link.
 */
export const PinInput = ({
  label,
  value,
  onChange,
  length = 6,
  error,
  autoFocus,
  onDone,
  aside,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  length?: number;
  error?: boolean;
  autoFocus?: boolean;
  onDone?: () => void;
  aside?: ReactNode;
}) => {
  const input = useRef<TextInputInstance>(null);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const half = Math.ceil(length / 2);
  const box = (index: number) => {
    const digit = value[index];
    const active = focused && index === Math.min(value.length, length - 1);
    return (
      <View
        key={index}
        style={[
          styles.pinBox,
          !!digit && styles.pinBoxFilled,
          active && styles.pinBoxActive,
          error && styles.pinBoxError,
        ]}
      >
        {digit ? (
          visible ? (
            <Text style={styles.pinDigit}>{digit}</Text>
          ) : (
            <View style={styles.pinDot} />
          )
        ) : (
          active && <View style={styles.pinCaret} />
        )}
      </View>
    );
  };
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessible={false}
        onPress={() => input.current?.focus()}
        style={styles.pinRow}
      >
        {Array.from({ length: half }, (_, index) => box(index))}
        <View style={styles.pinDash} />
        {Array.from({ length: length - half }, (_, index) => box(index + half))}
        <TextInput
          ref={input}
          accessibilityLabel={label}
          value={value}
          onChangeText={(text) =>
            onChange(text.replace(/\D/g, '').slice(0, length))
          }
          onSubmitEditing={onDone}
          keyboardType="number-pad"
          maxLength={length}
          autoFocus={autoFocus}
          caretHidden
          contextMenuHidden
          textContentType="password"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={styles.pinHidden}
        />
      </Pressable>
      <View style={styles.rowBetween}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visible ? `Hide ${label}` : `Show ${label}`}
          hitSlop={10}
          onPress={() => setVisible((current) => !current)}
          style={styles.pinToggle}
        >
          <Icon
            name={visible ? 'eyeOff' : 'eye'}
            size={18}
            color={colors.brand}
          />
          <Text style={styles.pinToggleText}>
            {visible ? 'Hide PIN' : 'Show PIN'}
          </Text>
        </Pressable>
        {aside}
      </View>
    </View>
  );
};

type Tone = 'danger' | 'warning' | 'info' | 'success';

const TONES: Record<
  Tone,
  { soft: string; border: string; text: string; icon: IconName; accent: string }
> = {
  danger: {
    soft: colors.dangerSoft,
    border: colors.dangerBorder,
    text: colors.dangerText,
    icon: 'alert',
    accent: colors.danger,
  },
  warning: {
    soft: colors.warningSoft,
    border: colors.warningBorder,
    text: colors.warningText,
    icon: 'alert',
    accent: colors.warning,
  },
  info: {
    soft: colors.brandSoft,
    border: colors.brandBorder,
    text: colors.brandDark,
    icon: 'info',
    accent: colors.brand,
  },
  success: {
    soft: colors.successSoft,
    border: colors.successBorder,
    text: colors.successText,
    icon: 'success',
    accent: colors.success,
  },
};

export const Banner = ({
  tone,
  title,
  children,
  action,
}: {
  tone: Tone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) => {
  const t = TONES[tone];
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.banner,
        { backgroundColor: t.soft, borderColor: t.border },
      ]}
    >
      <Icon name={t.icon} color={t.accent} size={20} />
      <View style={styles.flex1}>
        {title && (
          <Text style={[styles.bannerTitle, { color: t.text }]}>{title}</Text>
        )}
        {children !== undefined && children !== null && (
          <Text style={[styles.bannerText, { color: t.text }]}>{children}</Text>
        )}
        {action}
      </View>
    </View>
  );
};

export type BadgeTone = Tone | 'neutral';

export const Badge = ({ tone, label }: { tone: BadgeTone; label: string }) => {
  const palette =
    tone === 'neutral'
      ? { soft: '#EEF2F6', border: '#E3E8EF', text: colors.text }
      : TONES[tone];
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: palette.soft, borderColor: palette.border },
      ]}
    >
      <Text style={[styles.badgeText, { color: palette.text }]}>{label}</Text>
    </View>
  );
};

/** The bar across the top of a screen, below the status bar. */
export const TopBar = ({
  title,
  subtitle,
  onBack,
  right,
  left,
}: {
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
  left?: ReactNode;
}) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
      {onBack && <IconButton icon="back" label="Back" onPress={onBack} />}
      {left}
      <View style={styles.flex1}>
        {title && (
          <Text style={styles.topBarTitle} numberOfLines={1}>
            {title}
          </Text>
        )}
        {subtitle && (
          <Text style={styles.topBarSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
      {right}
    </View>
  );
};

/** A small icon-and-text line, e.g. a site or a due date on a card. */
export const Meta = ({
  icon,
  children,
  color = colors.muted,
}: {
  icon: IconName;
  children: ReactNode;
  color?: string;
}) => (
  <View style={styles.meta}>
    <Icon name={icon} size={16} color={color} />
    <Text style={[styles.metaText, { color }]} numberOfLines={1}>
      {children}
    </Text>
  </View>
);

export const EmptyState = ({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
}) => (
  <View style={styles.empty}>
    <View style={styles.emptyIcon}>
      <Icon name={icon} size={28} color={colors.brand} />
    </View>
    <Text style={styles.emptyTitle}>{title}</Text>
    {children && <Text style={styles.emptyText}>{children}</Text>}
  </View>
);

const shadow = {
  shadowColor: '#101828',
  shadowOpacity: 0.06,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 2 },
  elevation: 2,
};

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  centred: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  flex1: { flex: 1 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gap4: { gap: 4 },
  gap8: { gap: 8 },
  gap10: { gap: 10 },
  gap16: { gap: 16 },
  content: { padding: 16, gap: 16 },
  list: { padding: 16, gap: 12, paddingBottom: 40 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  disabled: { opacity: 0.5 },

  title: { fontSize: 24, fontWeight: '700', color: colors.title },
  heading: { fontSize: 18, fontWeight: '700', color: colors.title },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  body: { fontSize: 15, color: colors.text, lineHeight: 22 },
  dimmed: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  small: { fontSize: 12, color: colors.muted },
  strong: { fontWeight: '600', color: colors.title },
  label: { fontSize: 14, fontWeight: '600', color: colors.title },
  link: { color: colors.brand, fontWeight: '600', fontSize: 14 },

  field: { gap: 8 },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    minHeight: 52,
  },
  inputFocused: { borderColor: colors.brand },
  inputError: { borderColor: colors.danger },
  inputText: {
    flex: 1,
    fontSize: 16,
    color: colors.title,
    paddingVertical: 12,
  },
  input: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    backgroundColor: colors.surface,
    color: colors.title,
  },
  notes: { minHeight: 96, textAlignVertical: 'top' },
  hint: { fontSize: 13, color: colors.muted },
  errorText: { fontSize: 13, color: colors.dangerText },

  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pinBox: {
    flex: 1,
    aspectRatio: 1,
    maxHeight: 64,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinBoxFilled: {
    borderColor: colors.brandBorder,
    backgroundColor: colors.surface,
  },
  pinBoxActive: {
    borderColor: colors.brand,
    backgroundColor: colors.surface,
    shadowColor: colors.brand,
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  pinBoxError: { borderColor: colors.danger },
  pinDigit: { fontSize: 24, fontWeight: '600', color: colors.brand },
  pinDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.brand,
  },
  pinPlaceholder: { fontSize: 22, color: '#D0D5DD', fontWeight: '500' },
  pinCaret: {
    width: 2,
    height: 24,
    borderRadius: 1,
    backgroundColor: colors.brand,
  },
  pinToggle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pinToggleText: { fontSize: 14, fontWeight: '600', color: colors.brand },
  pinDash: {
    width: 12,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.borderStrong,
    marginHorizontal: 2,
  },
  pinHidden: {
    ...StyleSheet.absoluteFill,
    opacity: 0,
    color: 'transparent',
  },

  button: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.brand,
    borderRadius: 12,
    minHeight: 52,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonCompact: { minHeight: 40, borderRadius: 10, paddingHorizontal: 14 },
  buttonSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
  },
  buttonDanger: { backgroundColor: colors.danger },
  buttonGhost: { backgroundColor: 'transparent' },
  buttonText: { fontWeight: '700', fontSize: 16 },
  buttonTextCompact: { fontSize: 14 },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },

  banner: {
    flexDirection: 'row',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  bannerTitle: { fontWeight: '700', fontSize: 14, marginBottom: 2 },
  bannerText: { fontSize: 14, lineHeight: 20 },

  badge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  badgeText: { fontSize: 12, fontWeight: '700' },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  topBarTitle: { fontSize: 17, fontWeight: '700', color: colors.title },
  topBarSubtitle: { fontSize: 13, color: colors.muted },

  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
    ...shadow,
  },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  metaText: { fontSize: 13, flexShrink: 1 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 10 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.title },
  emptyText: {
    fontSize: 14,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 300,
  },

  thumbnail: { width: 84, height: 84, borderRadius: 12 },
  unit: { fontSize: 15, fontWeight: '600', color: colors.muted },
  cameraBox: { flex: 1, overflow: 'hidden', backgroundColor: '#000' },
});

export interface Tab<K extends string> {
  key: K;
  label: string;
  icon: IconName;
  /** A count shown on the tab, e.g. unread alerts. */
  badge?: number;
}

/** The bar of main sections along the bottom of the home screens. */
export function TabBar<K extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: Tab<K>[];
  active: K;
  onChange: (key: K) => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      style={[tabStyles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}
    >
      {tabs.map((tab) => {
        const selected = tab.key === active;
        const tint = selected ? colors.brand : colors.muted;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={tab.badge ? `${tab.label}, ${tab.badge}` : tab.label}
            onPress={() => onChange(tab.key)}
            style={tabStyles.tab}
          >
            <View>
              <Icon name={tab.icon} color={tint} size={24} />
              {!!tab.badge && (
                <View style={tabStyles.badge}>
                  <Text style={tabStyles.badgeText}>{tab.badge > 99 ? '99+' : tab.badge}</Text>
                </View>
              )}
            </View>
            <Text style={[tabStyles.label, { color: tint }]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const tabStyles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
  },
  tab: { flex: 1, alignItems: 'center', gap: 2, minHeight: 48 },
  label: { fontSize: 12, fontWeight: '600' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
