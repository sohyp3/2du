import { create } from 'zustand';
import { getSetting, setSetting } from '@/db/database';
import type { Todo } from '@/db/todos';
import { useCalendarsStore } from './calendarsStore';
import { useSyncStore } from './syncStore';

/** An event from an outside calendar (.ics link). Read-only; it lives on the server. */
export interface OutsideEvent {
  id: string;
  calendar_id: string;
  title: string;
  start: string;
  end: string;
  all_day: boolean;
  location: string | null;
  description: string | null;
}

export interface Subscription {
  calendar_id: string;
  name: string;
  color: string;
  host: string;
  last_fetch: string | null;
  last_error: string | null;
  events: number;
}

/** Outside events reuse task rows on screen; their ids start with this. */
export const EVENT_PREFIX = 'event:';
export const isOutsideEvent = (t: { id: string }) => t.id.startsWith(EVENT_PREFIX);

const REFRESH_MS = 5 * 60_000;
let lastFetch = 0;

interface EventsState {
  events: OutsideEvent[];
  subscriptions: Subscription[];
  revision: number;
  /** Reads the cached copy, so events show offline. */
  hydrate: () => Promise<void>;
  /** Fetches from the server; `force` skips the 5-minute throttle. */
  load: (force?: boolean) => Promise<void>;
  add: (url: string, name: string, color: string) => Promise<void>;
  remove: (calendarId: string) => Promise<void>;
  refresh: (calendarId: string) => Promise<void>;
  clear: () => Promise<void>;
}

export const useEventsStore = create<EventsState>((set, get) => ({
  events: [],
  subscriptions: [],
  revision: 0,
  hydrate: async () => {
    try {
      const events = JSON.parse((await getSetting('outside_events')) || '[]');
      const subscriptions = JSON.parse((await getSetting('outside_subscriptions')) || '[]');
      set((s) => ({ events, subscriptions, revision: s.revision + 1 }));
    } catch {
      /* a bad cache is replaced on the next load */
    }
  },
  load: async (force = false) => {
    const sync = useSyncStore.getState();
    if (!sync.token || (!force && Date.now() - lastFetch < REFRESH_MS)) return;
    lastFetch = Date.now();
    try {
      const [events, subscriptions] = await Promise.all([
        sync.request('events'),
        sync.request('subscriptions'),
      ]);
      set((s) => ({ events, subscriptions, revision: s.revision + 1 }));
      await setSetting('outside_events', JSON.stringify(events));
      await setSetting('outside_subscriptions', JSON.stringify(subscriptions));
    } catch {
      // An older server has no /v1/events; keep whatever is cached.
      lastFetch = Date.now();
    }
  },
  add: async (url, name, color) => {
    await useSyncStore.getState().request('subscriptions', {
      method: 'POST',
      body: JSON.stringify({ url, name, color }),
    });
    // The server made a calendar record for it; pull it down.
    await useSyncStore.getState().sync();
    await useCalendarsStore.getState().load();
    await get().load(true);
  },
  remove: async (calendarId) => {
    await useSyncStore.getState().request(`subscriptions/${calendarId}`, { method: 'DELETE' });
    await useSyncStore.getState().sync();
    await get().load(true);
  },
  refresh: async (calendarId) => {
    await useSyncStore
      .getState()
      .request(`subscriptions/${calendarId}/refresh`, { method: 'POST', body: '{}' });
    await get().load(true);
  },
  clear: async () => {
    set((s) => ({ events: [], subscriptions: [], revision: s.revision + 1 }));
    await setSetting('outside_events', '[]');
    await setSetting('outside_subscriptions', '[]');
  },
}));

/** Outside events overlapping [from, to], shaped like tasks so lists and grids can show them. */
export function eventsAsTodos(
  events: OutsideEvent[],
  from: string,
  to: string,
  calendarId: string | null
): Todo[] {
  const out: Todo[] = [];
  for (const e of events) {
    if (e.end < from || e.start > to) continue;
    if (calendarId && e.calendar_id !== calendarId) continue;
    const minutes = Math.round((Date.parse(e.end) - Date.parse(e.start)) / 60_000);
    out.push({
      id: EVENT_PREFIX + e.id,
      name: e.title,
      description: [e.location, e.description].filter(Boolean).join('\n\n') || null,
      time_needed: e.all_day ? null : minutes,
      priority: 'low',
      // All-day events start at local midnight on the server's idea of the day; clamp
      // multi-day ones to the range so they appear on the visible days.
      datetime: e.start < from ? from : e.start,
      status: 'pending',
      calendar_id: e.calendar_id,
      parent_id: null,
      remind_me: false,
      created_at: e.start,
      updated_at: e.start,
    });
  }
  return out;
}
