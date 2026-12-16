import { expect, test } from 'bun:test';
import { exchangeFocus, fromServer, toServer, type FocusSyncMeta } from '../shared/focus';

const session = {
  todoId: 'a',
  name: 'Write',
  endsAt: Date.parse('2026-12-17T10:00:00.000Z'),
  minutes: 25,
  prevStatus: 'pending',
};

test('a session survives the round trip', () => {
  expect(fromServer({ rev: 3, session: toServer(session) })).toEqual({ rev: 3, session });
  expect(fromServer({ rev: 4, session: null })).toEqual({ rev: 4, session: null });
  expect(() => fromServer({ error: 'x' })).toThrow();
});

test('reads when nothing changed here, and takes only a new revision', async () => {
  const paths: string[] = [];
  const request = async (path: string) => {
    paths.push(path);
    return { rev: 2, session: toServer(session) };
  };
  const at = (rev: number) => () => ({ session: null, meta: { rev, changedAt: null } });
  expect(await exchangeFocus(request, at(1))).toEqual({ rev: 2, session });
  expect(await exchangeFocus(request, at(2))).toBeNull();
  expect(paths).toEqual(['focus', 'focus']);
});

test('sends a local change', async () => {
  let sent: unknown;
  const meta = { rev: 2, changedAt: '2026-12-17T09:00:00.000Z' };
  const answer = await exchangeFocus(
    async (path, options) => {
      expect(path).toBe('focus/device');
      sent = JSON.parse(options!.body);
      return { rev: 3, session: null };
    },
    () => ({ session, meta })
  );
  expect(sent).toEqual({ session: toServer(session), changed_at: meta.changedAt });
  expect(answer).toEqual({ rev: 3, session: null });
});

test('a tap while the request is out is not overwritten', async () => {
  let meta: FocusSyncMeta = { rev: 2, changedAt: null };
  const answer = await exchangeFocus(
    async () => {
      meta = { rev: 2, changedAt: '2026-12-17T09:00:00.000Z' };
      return { rev: 3, session: null };
    },
    () => ({ session, meta })
  );
  expect(answer).toBeNull();
});
