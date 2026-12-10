import React, { useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { getCourseTint, getNocturneTheme } from './theme';

type ScheduleEvent = { id: string; title: string; location: string | null; dayOfWeek: number; startTime: string; endTime: string };
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function serviceOrigin() {
  try {
    const url = new URL(process.env.EXPO_PUBLIC_TALORA_API_URL ?? '');
    if (url.protocol === 'https:' && !url.username && !url.password) return url.origin;
  } catch {
    return undefined;
  }
}

function isScheduleEvent(value: unknown): value is ScheduleEvent {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return ['id', 'title', 'startTime', 'endTime'].every(key => typeof row[key] === 'string')
    && (row.location === null || typeof row.location === "string")
    && typeof row.dayOfWeek === 'number' && Number.isInteger(row.dayOfWeek)
    && row.dayOfWeek >= 1 && row.dayOfWeek <= 7;
}


function Workspace() {
  const dark = useColorScheme() === 'dark';
  const palette = getNocturneTheme(dark);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [events, setEvents] = useState<ScheduleEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const origin = serviceOrigin();

  async function loadSchedule(session: string) {
    const response = await fetch(`${origin}/api/v1/timetable-events`, {
      redirect: 'error',
      headers: { Authorization: `Bearer ${session}` },
    });
    if (response.status === 401) {
      setToken('');
      setEvents([]);
      throw new Error('Your session expired. Sign in again.');
    }
    if (!response.ok) throw new Error('Could not load your timetable. Try again.');
    const payload: { data?: unknown } = await response.json();
    if (!Array.isArray(payload.data) || !payload.data.every(isScheduleEvent)) {
      throw new Error('Could not read your timetable. Try again.');
    }
    setEvents(payload.data);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function signIn() {
    const response = await fetch(`${origin}/api/v1/auth/login`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'x-talora-client': 'mobile' },
      body: JSON.stringify({ email: email.trim(), password }),
    });
    const payload: { token?: unknown; requiresVerification?: boolean } = await response.json();
    if (!response.ok || typeof payload.token !== 'string' || !payload.token) {
      throw new Error(payload.requiresVerification
        ? 'Verify your account on the Talora website, then sign in here.'
        : 'Could not sign in. Check your email and password and try again.');
    }
    setPassword('');
    setToken(payload.token);
    await loadSchedule(payload.token);
  }

  async function signOut() {
    const response = await fetch(`${origin}/api/v1/auth/logout`, {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, 'x-talora-client': 'mobile' },
    });
    if (!response.ok && response.status !== 401) throw new Error('Could not sign out. Try again.');
    setToken('');
    setEvents([]);
  }

  const button = (label: string, onPress: () => void, disabled = false, variant: 'primary' | 'secondary' = 'primary') => {
    const isPrimary = variant === 'primary';
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || disabled }}
        disabled={busy || disabled}
        onPress={onPress}
        style={[
          styles.button,
          isPrimary
            ? { backgroundColor: palette.accentPrimary, borderColor: palette.accentPrimary }
            : { backgroundColor: palette.surface2, borderColor: palette.border },
          { opacity: busy || disabled ? 0.65 : 1 },
        ]}
      >
        <Text style={{ color: isPrimary ? palette.accentPrimaryFg : palette.ink, fontWeight: '700' }}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>{token ? 'Schedule' : 'Sign in to Talora'}</Text>
        {!origin && <Text style={{ color: palette.muted }}>Talora service is unavailable for this build.</Text>}
        {error ? (
          <View accessibilityRole="alert" style={[styles.alert, { backgroundColor: palette.dangerBg, borderColor: palette.danger }]}>
            <Text style={{ color: palette.danger, fontWeight: '600' }}>{error}</Text>
          </View>
        ) : null}
        {busy && <ActivityIndicator accessibilityLabel="Loading" color={palette.accentPrimary} />}
        {origin && !token && <>
          <TextInput
            accessibilityLabel="Email"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder="Email"
            placeholderTextColor={palette.muted}
            value={email}
            onChangeText={setEmail}
            style={[styles.input, { backgroundColor: palette.surface1, borderColor: palette.border, color: palette.ink }]}
          />
          <TextInput
            accessibilityLabel="Password"
            autoComplete="current-password"
            secureTextEntry
            placeholder="Password"
            placeholderTextColor={palette.muted}
            value={password}
            onChangeText={setPassword}
            style={[styles.input, { backgroundColor: palette.surface1, borderColor: palette.border, color: palette.ink }]}
          />
          {button('Sign in', () => void run(signIn), !email.trim() || !password)}
        </>}
        {!!token && <>
          <Text style={{ color: palette.muted }}>Weekly classes · East Africa Time</Text>
          {!busy && !error && events.length === 0 && <Text style={{ color: palette.muted }}>No classes are scheduled for your accessible courses.</Text>}
          {days.map((day, index) => {
            const classes = events.filter(event => event.dayOfWeek === index + 1);
            if (!classes.length) return null;
            return (
              <View key={day} style={styles.day}>
                <Text accessibilityRole="header" style={[styles.heading, { color: palette.accentSecondary }]}>{day}</Text>
                {classes.map(event => {
                  const tint = getCourseTint(palette, event.title || event.id);
                  return (
                    <View key={event.id} style={[styles.event, { backgroundColor: tint.bg, borderColor: tint.border }]}>
                      <Text style={[styles.heading, { color: tint.text }]}>{event.title}</Text>
                      <Text style={{ color: palette.muted }}>{event.startTime}–{event.endTime}{event.location ? ` · ${event.location}` : ''}</Text>
                    </View>
                  );
                })}
              </View>
            );
          })}
          {button(error ? 'Try again' : 'Refresh schedule', () => void run(() => loadSchedule(token)))}
          {button('Sign out', () => void run(signOut), false, 'secondary')}
        </>}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function App() {
  return <SafeAreaProvider><Workspace /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  body: { padding: 22, gap: 14, width: '100%', maxWidth: 600, alignSelf: 'center' },
  title: { fontSize: 31, fontWeight: '700' },
  heading: { fontSize: 17, fontWeight: '700' },
  alert: { padding: 12, borderRadius: 12, borderWidth: 1 },
  input: { padding: 14, borderRadius: 12, borderWidth: 1, minHeight: 48 },
  button: { padding: 13, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  day: { gap: 8 },
  event: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 5 },
});
