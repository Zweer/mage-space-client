import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MageSpaceClient } from '../lib/index.js';
import { SEED_SNAPSHOT } from '../lib/seed.js';

const BASE = 'https://www.mage.space';
const H = SEED_SNAPSHOT.hashes;

function envelope(payload: string): string {
  return `0:{"a":"$@1","f":"","b":"build"}\n1:${payload}\n`;
}

interface FakeCreation {
  id: string;
  url: string;
  tags: string[];
}

/** In-memory mage.space: one settings list, a few creations, and a call log. */
function fakeServer(initial: { names: string[]; creations: FakeCreation[] }) {
  const state = { names: [...initial.names], creations: [...initial.creations] };
  const calls: { action: string; args: unknown[] }[] = [];
  server.use(
    http.post('https://securetoken.googleapis.com/v1/token', () =>
      HttpResponse.json({ id_token: 'a.b.c', user_id: 'uid-1', expires_in: '3600' }),
    ),
    http.post(`${BASE}/creations`, async ({ request }) => {
      const action = request.headers.get('next-action');
      if (action === H.createUserSession) {
        return HttpResponse.text(envelope('null'), {
          headers: { 'set-cookie': '__session=sess-abc; Path=/; HttpOnly' },
        });
      }
      const args = (await request.json()) as unknown[];
      if (action === H.getUserHydrationData) {
        calls.push({ action: 'getUserHydrationData', args });
        const tagCounts: Record<string, number> = { Unorganized: 1 };
        for (const n of state.names) {
          tagCounts[n] = state.creations.filter((c) => c.tags.includes(n)).length;
        }
        return HttpResponse.text(
          envelope(JSON.stringify({ settings: { profile_collections: state.names }, tagCounts })),
        );
      }
      if (action === H.saveProfileCollections) {
        calls.push({ action: 'saveProfileCollections', args });
        state.names = args[0] as string[];
        return HttpResponse.text(envelope(JSON.stringify({ profile_collections: state.names })));
      }
      if (action === H.getCreationsPaginatedParallel) {
        calls.push({ action: 'getCreationsPaginatedParallel', args });
        const f = args[3] as { tag?: string; unorganized?: boolean; ids?: string[] };
        const hits = state.creations.filter((c) =>
          f.tag !== undefined
            ? c.tags.includes(f.tag)
            : f.ids !== undefined
              ? f.ids.includes(c.id)
              : c.tags.length === 0,
        );
        return HttpResponse.text(envelope(JSON.stringify([{ creations: hits, hasMore: false }])));
      }
      if (action === H.updateCreations) {
        calls.push({ action: 'updateCreations', args });
        const sent = args[0] as FakeCreation[];
        state.creations = state.creations.map((c) => sent.find((s) => s.id === c.id) ?? c);
        return HttpResponse.text(envelope(JSON.stringify(sent)));
      }
      return HttpResponse.text('not found', { status: 404 });
    }),
  );
  return { state, calls };
}

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const c1: FakeCreation = { id: 'c-1', url: 'https://cdn/1.jpg', tags: [] };
const c2: FakeCreation = { id: 'c-2', url: 'https://cdn/2.jpg', tags: ['a'] };

describe('CollectionsService', () => {
  it('lists collections in order with counts and the unorganized total', async () => {
    // Arrange
    fakeServer({ names: ['a', 'b'], creations: [c1, c2] });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act
    const list = await client.collections.list();

    // Assert
    expect(list).toEqual({
      collections: [
        { name: 'a', count: 1 },
        { name: 'b', count: 0 },
      ],
      unorganized: 1,
    });
  });

  it('creates a collection by appending to the saved list', async () => {
    // Arrange
    const { state } = fakeServer({ names: ['a'], creations: [] });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act
    const names = await client.collections.create('  new one ');

    // Assert
    expect(names).toEqual(['a', 'new one']);
    expect(state.names).toEqual(['a', 'new one']);
  });

  it('rejects empty, reserved and duplicate names without calling the server', async () => {
    // Arrange
    const { calls } = fakeServer({ names: ['a'], creations: [] });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act + Assert
    await expect(client.collections.create('  ')).rejects.toThrow('empty');
    await expect(client.collections.create('unorganized')).rejects.toThrow('reserved');
    await expect(client.collections.create('A')).rejects.toThrow('already exists');
    expect(calls.filter((c) => c.action === 'saveProfileCollections')).toHaveLength(0);
  });

  it('adds, moves and removes items by rewriting the creation tags', async () => {
    // Arrange
    const { state } = fakeServer({ names: ['a', 'b'], creations: [{ ...c1 }, { ...c2 }] });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act + Assert
    await client.collections.addItems('b', ['c-1', 'c-2']);
    expect(state.creations.map((c) => c.tags)).toEqual([['b'], ['a', 'b']]);

    await client.collections.moveItems('a', 'b', ['c-2']);
    expect(state.creations[1]?.tags).toEqual(['b']);

    await client.collections.removeItems('b', ['c-1', 'c-2']);
    expect(state.creations.map((c) => c.tags)).toEqual([[], []]);
  });

  it('fails on a missing collection or creation', async () => {
    // Arrange
    fakeServer({ names: ['a'], creations: [{ ...c1 }] });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act + Assert
    await expect(client.collections.addItems('nope', ['c-1'])).rejects.toThrow('does not exist');
    await expect(client.collections.addItems('a', ['ghost'])).rejects.toThrow('not found');
  });

  it('lists the items of a collection and the unorganized ones', async () => {
    // Arrange
    const { calls } = fakeServer({ names: ['a'], creations: [{ ...c1 }, { ...c2 }] });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act
    const inA = await client.collections.listItems('a', { limit: 5 });
    const none = await client.collections.listItems(null);

    // Assert
    expect(inA.creations.map((c) => c.id)).toEqual(['c-2']);
    expect(none.creations.map((c) => c.id)).toEqual(['c-1']);
    expect(calls[0]?.args).toEqual(['uid-1', 5, 0, { tag: 'a' }]);
    expect(calls[1]?.args[3]).toEqual({ unorganized: true });
  });

  it('requires confirmation, then untags the items and drops the name on delete', async () => {
    // Arrange
    const { state } = fakeServer({ names: ['a', 'b'], creations: [{ ...c1 }, { ...c2 }] });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act + Assert
    await expect(client.collections.delete('a')).rejects.toThrow('confirm');
    await client.collections.delete('a', { confirm: true });
    expect(state.names).toEqual(['b']);
    expect(state.creations.map((c) => c.tags)).toEqual([[], []]);
  });
});
