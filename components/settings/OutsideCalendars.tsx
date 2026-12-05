import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { ColorChip } from '@/components/Chip';
import { PressFeedback } from '@/components/PressFeedback';
import { useEventsStore, type Subscription } from '@/store/eventsStore';
import { useSyncStore } from '@/store/syncStore';
import { SWATCHES } from '@/utils/palette';
import { space, useColors } from '@/utils/theme';
import { SettingsButton, SettingsInput, SettingsMessage } from './controls';
import { relative } from './KeysSettings';
import { SettingsRow } from './SettingsRow';
import { SettingsSection } from './SettingsSection';

const TITLE = 'Show another calendar in 2du';
const FOOTER =
  'Paste a calendar’s private .ics link. Google: calendar settings → “Secret address in iCal format”. Outlook: Settings → Calendar → Shared calendars → Publish → ICS. Apple: share the calendar publicly and copy the link. Events refresh every 15 minutes, can’t be edited here, and block those times on your booking links.';

function SubscriptionRow({ s }: { s: Subscription }) {
  const c = useColors();
  const remove = useEventsStore((x) => x.remove),
    refresh = useEventsStore((x) => x.refresh);
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };
  const status = s.last_error
    ? `Couldn’t update: ${s.last_error}`
    : `${s.events} event${s.events === 1 ? '' : 's'} · ${s.host}` +
      (s.last_fetch ? ` · updated ${relative(s.last_fetch)}` : '');
  return (
    <SettingsRow
      label={s.name}
      hint={status}
      left={<View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: s.color }} />}
      right={
        !confirm && (
          <View style={{ flexDirection: 'row' }}>
            <PressFeedback
              accessibilityRole="button"
              accessibilityLabel={`Update ${s.name} now`}
              disabled={busy}
              onPress={() => void run(() => refresh(s.calendar_id))}
              style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }}>
              <Ionicons name="refresh" size={18} color={c.onSurfaceVariant} />
            </PressFeedback>
            <PressFeedback
              accessibilityRole="button"
              accessibilityLabel={`Remove ${s.name}`}
              onPress={() => setConfirm(true)}
              style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }}>
              <Ionicons name="trash-outline" size={18} color={c.onSurfaceVariant} />
            </PressFeedback>
          </View>
        )
      }>
      {confirm && (
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
          <SettingsButton
            label="Remove"
            destructive
            busy={busy}
            onPress={() => void run(() => remove(s.calendar_id))}
          />
          <SettingsButton label="Keep" onPress={() => setConfirm(false)} />
        </View>
      )}
      {!!error && <SettingsMessage text={error} />}
    </SettingsRow>
  );
}

/** Subscribe to an outside calendar (.ics link) and list the ones already added. */
export function OutsideCalendars() {
  const router = useRouter();
  const c = useColors();
  const token = useSyncStore((s) => s.token);
  const subscriptions = useEventsStore((s) => s.subscriptions),
    add = useEventsStore((s) => s.add),
    load = useEventsStore((s) => s.load);
  const [open, setOpen] = useState(false),
    [url, setUrl] = useState(''),
    [name, setName] = useState(''),
    [color, setColor] = useState<string>(SWATCHES[4]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');

  useEffect(() => {
    if (token) void load(true);
  }, [token, load]);

  if (!token)
    return (
      <SettingsSection title={TITLE}>
        <SettingsRow
          label="Sign in to show your other calendars here"
          icon="calendar-outline"
          onPress={() => router.setParams({ section: 'account' })}
          right={<Ionicons name="chevron-forward" size={18} color={c.onSurfaceVariant} />}
        />
      </SettingsSection>
    );

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await add(url.trim(), name.trim() || 'Business', color);
      setOpen(false);
      setUrl('');
      setName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add that calendar');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsSection title={TITLE} footer={FOOTER}>
      {subscriptions.map((s) => (
        <SubscriptionRow key={s.calendar_id} s={s} />
      ))}
      {open ? (
        <SettingsRow label="Calendar link">
          <View style={{ gap: space.md }}>
            <SettingsInput
              accessibilityLabel="Calendar link"
              value={url}
              onChangeText={setUrl}
              placeholder="https://… .ics or webcal://…"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              autoFocus
            />
            <SettingsInput
              accessibilityLabel="Name"
              value={name}
              onChangeText={setName}
              placeholder="Name, e.g. Business"
              maxLength={100}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {SWATCHES.map((v) => (
                <ColorChip
                  key={v}
                  color={v}
                  selected={color === v}
                  icon={color === v ? 'checkmark' : undefined}
                  accessibilityLabel={`Colour ${v}`}
                  onPress={() => setColor(v)}
                />
              ))}
            </View>
            {!!error && <SettingsMessage text={error} />}
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <SettingsButton
                primary
                label="Add calendar"
                busy={busy}
                disabled={!url.trim()}
                onPress={() => void submit()}
              />
              <SettingsButton label="Cancel" onPress={() => setOpen(false)} />
            </View>
          </View>
        </SettingsRow>
      ) : (
        <SettingsRow
          label="Add a calendar by link"
          onPress={() => setOpen(true)}
          right={<Ionicons name="add" size={20} color={c.primary} />}
        />
      )}
    </SettingsSection>
  );
}
