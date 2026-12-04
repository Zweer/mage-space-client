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
        const f = (args[3] ?? {}) as { tag?: string; unorganized?: boolean; ids?: string[] };
        const hits = state.creations.filter((c) =>
          Object.keys(f).length === 0
            ? true
            : f.tag !== undefined
              ? c.tags.includes(f.tag)
              : f.ids !== undefined
                ? f.ids.includes(c.id)
                : c.tags.length === 0,
        );
        return HttpResponse.text(envelope(JSON.stringify([{ creations: hits, hasMore: false }])));
      }
      if (action === H.saveCreation) {
        calls.push({ action: 'saveCreation', args });
        const image = (args[0] as { data: { image?: string } }).data.image ?? 'x/none.jpg';
        const file = image.split('/').pop() as string;
        // Newest first, like the real listing; the permanent URL keeps the file name.
        state.creations.unshift({
          id: 'new-1',
          url: `https://cdn/creations/u/image/${file}`,
          tags: [],
        });
        return HttpResponse.text(envelope('"$undefined"'));
      }
      if (action === H.saveManyCreations) {
        calls.push({ action: 'saveManyCreations', args });
        const files = (args[0] as { data: { image?: string } }[]).map((r) =>
          (r.data.image ?? '').split('/').pop(),
        ) as string[];
        for (const file of files) {
          state.creations.unshift({
            id: `new-${file}`,
            url: `https://cdn/creations/u/image/${file}`,
            tags: [],
          });
        }
        const savedHashes = files.map((f) => f.split('.')[0]);
        return HttpResponse.text(
          envelope(JSON.stringify({ successCount: files.length, failCount: 0, savedHashes })),
        );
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

  describe('saveCreation with a collection', () => {
    const result = {
      data: { image: 'https://cdn/temp/30d/creations/u/image/abc123.jpg' },
      type: 'image',
    };

    it('saves, finds the new creation by file hash and tags it', async () => {
      // Arrange
      const { state, calls } = fakeServer({ names: ['a'], creations: [{ ...c2 }] });
      const client = new MageSpaceClient({ refreshToken: 'rt' });

      // Act
      await client.saveCreation(result, { collection: 'a' });

      // Assert
      expect(calls.find((c) => c.action === 'saveCreation')?.args).toEqual([result]);
      expect(state.creations.find((c) => c.id === 'new-1')?.tags).toEqual(['a']);
    });

    it('rejects an unknown collection before saving anything', async () => {
      // Arrange
      const { calls } = fakeServer({ names: ['a'], creations: [] });
      const client = new MageSpaceClient({ refreshToken: 'rt' });

      // Act + Assert
      await expect(client.saveCreation(result, { collection: 'nope' })).rejects.toThrow(
        'nothing was saved',
      );
      expect(calls.some((c) => c.action === 'saveCreation')).toBe(false);
    });

    it('reports a saved-but-untagged creation when it cannot be identified', async () => {
      // Arrange
      const { state } = fakeServer({ names: ['a'], creations: [] });
      const client = new MageSpaceClient({ refreshToken: 'rt' });

      // Act + Assert — a result without a file URL cannot be matched to its creation
      await expect(client.saveCreation({ data: {} }, { collection: 'a' })).rejects.toThrow(
        'Creation saved but NOT added to collection "a"',
      );
      expect(state.creations).toHaveLength(1);
      expect(state.creations[0]?.tags).toEqual([]);
    });
  });

  describe('saveManyCreations', () => {
    const results = ['abc', 'def'].map((h) => ({
      data: { image: `https://cdn/temp/30d/creations/u/image/${h}.jpg` },
      type: 'image',
    }));

    it('saves without a collection and returns the saved hashes', async () => {
      // Arrange
      const { calls } = fakeServer({ names: ['a'], creations: [] });
      const client = new MageSpaceClient({ refreshToken: 'rt' });

      // Act
      const saved = await client.saveManyCreations(results);

      // Assert
      expect(saved).toEqual({ successCount: 2, failCount: 0, savedHashes: ['abc', 'def'] });
      expect(calls.find((c) => c.action === 'saveManyCreations')?.args).toEqual([results]);
      expect(calls.some((c) => c.action === 'updateCreations')).toBe(false);
    });

    it('saves, finds every new creation by file hash and tags them all', async () => {
      // Arrange
      const { state } = fakeServer({ names: ['a'], creations: [{ ...c2 }] });
      const client = new MageSpaceClient({ refreshToken: 'rt' });

      // Act
      await client.saveManyCreations(results, { collection: 'a' });

      // Assert
      const tagged = state.creations.filter((c) => c.id.startsWith('new-')).map((c) => c.tags);
      expect(tagged).toEqual([['a'], ['a']]);
    });

    it('rejects an unknown collection before saving anything', async () => {
      // Arrange
      const { calls } = fakeServer({ names: ['a'], creations: [] });
      const client = new MageSpaceClient({ refreshToken: 'rt' });

      // Act + Assert
      await expect(client.saveManyCreations(results, { collection: 'nope' })).rejects.toThrow(
        'nothing was saved',
      );
      expect(calls.some((c) => c.action === 'saveManyCreations')).toBe(false);
    });

    it('reports saved-but-untagged creations when one cannot be matched', async () => {
      // Arrange — the second result has no file URL, so it cannot be located
      const { state } = fakeServer({ names: ['a'], creations: [] });
      const client = new MageSpaceClient({ refreshToken: 'rt' });
      const odd = [results[0] as (typeof results)[number], { data: {}, type: 'image' }];

      // Act + Assert
      await expect(client.saveManyCreations(odd, { collection: 'a' })).rejects.toThrow(
        /saved but NOT added to collection "a"/,
      );
      expect(state.creations.every((c) => c.tags.length === 0)).toBe(true);
    });
  });
});
