import { Platform } from 'react-native';
import { create } from 'zustand';
import { getSetting, setSetting } from '@/db/database';
import { getTodoById, type TodoStatus } from '@/db/todos';
import { exchangeFocus, type FocusSession, type FocusSyncMeta } from '@/shared/focus';
import { cancelFocusEnd, scheduleFocusEnd } from '@/utils/notifications';
import { useTodoStore } from './todoStore';

export const DEFAULT_FOCUS_MINUTES = 25;
const KEY = 'focus_session';
const SYNC_KEY = 'focus_sync';
const MIN = 60_000;

interface FocusState {
  session: FocusSession | null;
  loaded: boolean;
  load: () => Promise<void>;
  /** Starts (or resumes, for the same task) a focus session and marks the task in progress. */
  start: (todoId: string, minutes?: number | null) => Promise<FocusSession | null>;
  adjust: (deltaMinutes: number) => void;
  /** Marks the task done and ends its session. `todoId` defaults to the session's task. */
  finish: (todoId?: string) => Promise<void>;
  /** Ends the session and puts the task back the way it was. */
  cancel: () => Promise<void>;
  /** Forgets the session without touching the task (it was finished elsewhere). */
  clear: () => void;
  /** Shares the timer with the server, where other devices and agents see and control it. */
  syncWith: (request: (path: string, options?: RequestInit) => Promise<unknown>) => Promise<void>;
  /** Signed out: the next account starts from its own timer. */
  forgetSync: (keepSession: boolean) => Promise<void>;
}

export type { FocusSession };

// `changedAt` is set by every change made here and cleared once the server has it.
let meta: FocusSyncMeta = { rev: 0, changedAt: null };
// An older server has no focus route. Remembered until restart.
let unsupported = false;
let syncing = false;

const saveMeta = () => setSetting(SYNC_KEY, JSON.stringify(meta));

function parseMeta(raw: string | null, session: FocusSession | null): FocusSyncMeta {
  try {
    const m = raw ? (JSON.parse(raw) as FocusSyncMeta) : null;
    if (m && Number.isInteger(m.rev)) return { rev: m.rev, changedAt: m.changedAt ?? null };
  } catch {
    /* start over */
  }
  // Never shared before: a timer already running here is news to the server.
  return { rev: 0, changedAt: session ? new Date().toISOString() : null };
}

function save(session: FocusSession | null) {
  Promise.all([setSetting(KEY, session ? JSON.stringify(session) : ''), saveMeta()]).catch(
    (error) => console.error('Failed to save focus session:', error)
  );
}

/** Saves a change made on this device. */
function persist(session: FocusSession | null) {
  // Always later than the change before it, so a change during a request is noticed.
  const last = meta.changedAt ? Date.parse(meta.changedAt) + 1 : 0;
  meta = { ...meta, changedAt: new Date(Math.max(Date.now(), last)).toISOString() };
  save(session);
}

function parse(raw: string | null): FocusSession | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as FocusSession;
    return typeof s?.todoId === 'string' && typeof s.endsAt === 'number' ? s : null;
  } catch {
    return null;
  }
}

export const useFocusStore = create<FocusState>((set, get) => ({
  session: null,
  loaded: false,

  load: async () => {
    if (get().loaded) return;
    try {
      const session = parse(await getSetting(KEY));
      const saved = parseMeta(await getSetting(SYNC_KEY), session);
      if (get().loaded) return;
      meta = saved;
      set({ session, loaded: true });
    } catch (error) {
      console.error('Failed to load focus session:', error);
      set({ loaded: true });
    }
  },

  start: async (todoId, minutes) => {
    await get().load();
    const current = get().session;
    if (current?.todoId === todoId) return current;
    if (current) await get().cancel();
    const todo = await getTodoById(todoId);
    if (!todo || todo.status === 'completed') return null;
    const length = minutes || todo.time_needed || DEFAULT_FOCUS_MINUTES;
    const session: FocusSession = {
      todoId,
      name: todo.name,
      endsAt: Date.now() + length * MIN,
      minutes: length,
      prevStatus: todo.status,
    };
    set({ session });
    persist(session);
    if (todo.status !== 'in_progress')
      void useTodoStore.getState().updateTodo(todoId, { status: 'in_progress' });
    void scheduleFocusEnd(todo, session.endsAt).catch((e) =>
      console.error('Failed to schedule focus end:', e)
    );
    if (Platform.OS === 'web' && typeof Notification !== 'undefined') {
      if (Notification.permission === 'default') void Notification.requestPermission();
    }
    return session;
  },

  adjust: (delta) => {
    const s = get().session;
    if (!s) return;
    const now = Date.now();
    // Once time is up, +5 counts from now rather than from the moment it ended.
    const endsAt = Math.max(Math.max(s.endsAt, now) + delta * MIN, now + MIN);
    const elapsed = s.minutes * MIN - (s.endsAt - now);
    const session = { ...s, endsAt, minutes: Math.max(1, (elapsed + endsAt - now) / MIN) };
    set({ session });
    persist(session);
    void scheduleFocusEnd({ id: s.todoId, name: s.name }, endsAt).catch((e) =>
      console.error('Failed to reschedule focus end:', e)
    );
  },

  finish: async (todoId) => {
    await get().load();
    const s = get().session;
    const id = todoId ?? s?.todoId;
    if (!id) return;
    if (s?.todoId === id) get().clear();
    const todo = await getTodoById(id);
    if (todo && todo.status !== 'completed') await useTodoStore.getState().toggleComplete(id);
  },

  cancel: async () => {
    const s = get().session;
    if (!s) return;
    get().clear();
    const todo = await getTodoById(s.todoId);
    if (todo?.status === 'in_progress' && s.prevStatus !== 'in_progress')
      await useTodoStore.getState().updateTodo(s.todoId, { status: s.prevStatus as TodoStatus });
  },

  clear: () => {
    const s = get().session;
    if (!s) return;
    set({ session: null });
    persist(null);
    void cancelFocusEnd(s.todoId);
  },

  syncWith: async (request) => {
    if (unsupported || syncing) return;
    syncing = true;
    try {
      await get().load();
      const answer = await exchangeFocus(request, () => ({ session: get().session, meta }));
      if (!answer) return;
      const before = get().session;
      const { session } = answer;
      meta = { rev: answer.rev, changedAt: null };
      save(session);
      // The server already changed the task; here only the timer and its alert follow.
      if (
        before?.todoId === session?.todoId &&
        before?.endsAt === session?.endsAt &&
        before?.minutes === session?.minutes
      )
        return;
      set({ session });
      if (before && before.todoId !== session?.todoId) void cancelFocusEnd(before.todoId);
      if (session && session.endsAt > Date.now())
        void scheduleFocusEnd({ id: session.todoId, name: session.name }, session.endsAt).catch(
          (e) => console.error('Failed to schedule focus end:', e)
        );
    } catch (error) {
      if ((error as { status?: number })?.status === 404) unsupported = true;
      else throw error;
    } finally {
      syncing = false;
    }
  },

  forgetSync: async (keepSession) => {
    await get().load();
    const s = get().session;
    if (!keepSession && s) {
      set({ session: null });
      void cancelFocusEnd(s.todoId);
    }
    unsupported = false;
    meta = { rev: 0, changedAt: keepSession && s ? new Date().toISOString() : null };
    save(keepSession ? s : null);
  },
}));
