/** Focus timer exchange with the server (`/v1/focus`), without any app code so it can be tested. */

export interface FocusSession {
  todoId: string;
  name: string;
  /** Epoch ms when the timer reaches zero. Remaining time is always derived from it. */
  endsAt: number;
  /** Total planned length, for the progress line. Grows and shrinks with ±5. */
  minutes: number;
  /** Status before Start, restored by Cancel. */
  prevStatus: string;
}

/** What this device knows about the server's copy. */
export interface FocusSyncMeta {
  /** The server's revision last taken. */
  rev: number;
  /** When this device last changed the timer itself and hasn't sent it, UTC ISO. */
  changedAt: string | null;
}

export interface ServerFocus {
  rev: number;
  session: {
    todo_id: string;
    name: string;
    ends_at: string;
    minutes: number;
    prev_status: string;
  } | null;
}

export function toServer(s: FocusSession | null): ServerFocus['session'] {
  return (
    s && {
      todo_id: s.todoId,
      name: s.name,
      ends_at: new Date(s.endsAt).toISOString(),
      minutes: s.minutes,
      prev_status: s.prevStatus,
    }
  );
}

export function fromServer(value: unknown): { rev: number; session: FocusSession | null } {
  const v = value as ServerFocus;
  if (!Number.isInteger(v?.rev)) throw new Error('Invalid focus answer');
  const s = v.session;
  if (!s) return { rev: v.rev, session: null };
  const endsAt = Date.parse(s.ends_at);
  if (typeof s.todo_id !== 'string' || !Number.isFinite(endsAt) || !(s.minutes > 0))
    throw new Error('Invalid focus answer');
  return {
    rev: v.rev,
    session: {
      todoId: s.todo_id,
      name: String(s.name ?? ''),
      endsAt,
      minutes: s.minutes,
      prevStatus: s.prev_status,
    },
  };
}

type Request = (path: string, options?: { method: string; body: string }) => Promise<unknown>;

/** One round: sends this device's change if there is one, else reads the server's copy.
 * Returns what to take over, or null when nothing changed or the user acted meanwhile. */
export async function exchangeFocus(
  request: Request,
  read: () => { session: FocusSession | null; meta: FocusSyncMeta }
): Promise<{ rev: number; session: FocusSession | null } | null> {
  const { session, meta } = read();
  const answer = fromServer(
    meta.changedAt
      ? await request('focus/device', {
          method: 'POST',
          body: JSON.stringify({ session: toServer(session), changed_at: meta.changedAt }),
        })
      : await request('focus')
  );
  if (read().meta.changedAt !== meta.changedAt) return null;
  return meta.changedAt || answer.rev !== meta.rev ? answer : null;
}
