import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, LogoMark } from './ui';

/**
 * The frame of the sign-in screens: a brand header with the CoreCheck mark
 * and a white card holding the form. A long press on the mark is the only
 * way to reach `onLogoLongPress` (used for the server address), so it stays
 * out of a field user's way.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  onLogoLongPress,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  onLogoLongPress?: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      style={local.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="light-content" />
      <ScrollView
        contentContainerStyle={[
          local.scroll,
          { paddingBottom: insets.bottom + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <View style={[local.hero, { paddingTop: insets.top + 40 }]}>
          <View style={[local.circle, local.circleLarge]} />
          <View style={[local.circle, local.circleSmall]} />
          <Pressable
            accessible={false}
            onLongPress={onLogoLongPress}
            delayLongPress={1200}
            style={local.logoTile}
          >
            <LogoMark size={46} />
          </Pressable>
          <Text style={local.appName}>CoreCheck</Text>
          <Text style={local.tagline}>Plant inspections, anywhere</Text>
        </View>

        <View style={local.cardWrap}>
          <View style={local.card}>
            <View style={local.heading}>
              <Text style={local.title}>{title}</Text>
              {subtitle && <Text style={local.subtitle}>{subtitle}</Text>}
            </View>
            {children}
          </View>
        </View>

        {footer && <View style={local.footer}>{footer}</View>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const local = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  scroll: { flexGrow: 1 },
  hero: {
    backgroundColor: colors.brand,
    alignItems: 'center',
    paddingBottom: 92,
    paddingHorizontal: 24,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    overflow: 'hidden',
  },
  circle: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  circleLarge: { width: 300, height: 300, top: -120, right: -90 },
  circleSmall: { width: 180, height: 180, bottom: -70, left: -60 },
  logoTile: {
    width: 80,
    height: 80,
    borderRadius: 24,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0B2A5B',
    shadowOpacity: 0.3,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  appName: {
    marginTop: 16,
    color: '#fff',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  tagline: { marginTop: 4, color: '#D4E5FD', fontSize: 15 },
  cardWrap: { marginTop: -60, paddingHorizontal: 20, alignItems: 'center' },
  card: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 24,
    gap: 20,
    shadowColor: '#101828',
    shadowOpacity: 0.1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 6,
  },
  heading: { gap: 6 },
  title: { fontSize: 24, fontWeight: '700', color: colors.title },
  subtitle: { fontSize: 15, color: colors.muted, lineHeight: 22 },
  footer: {
    marginTop: 24,
    paddingHorizontal: 32,
    alignItems: 'center',
    gap: 6,
  },
});
