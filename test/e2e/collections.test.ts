/**
 * Live end-to-end suite for `client.collections` and `saveCreation(result, { collection })`.
 *
 * Gated behind `MAGE_E2E=1` and `MAGE_REFRESH_TOKEN`. Run it ALONE (never in parallel with
 * `full.test.ts`: two suites on one account hit the 429 concurrency limit).
 *
 * Consistency contract — the account is left exactly as found:
 * - everything created is named/prompted with the `e2e-<timestamp>` prefix;
 * - a snapshot of `profile_collections` (names + order) and of every creation's tags is
 *   taken first, leftovers of earlier crashed runs (`e2e-` collections / creations) are
 *   swept, and after teardown the account is diffed against the snapshot;
 * - teardown runs in `afterAll` (also on failure): delete test creations, delete test
 *   collections, delete the generation's history item.
 * - only the safe collections methods are used; pre-existing collections are never
 *   reordered, renamed or touched.
 *
 * The one generation uses the default Mango 4 model, which is unlimited (0 Gems) on the
 * Pro plan; the Gem balance is read before and after and must not change.
 *
 * Run: `set -a; . ./.env; set +a; MAGE_E2E=1 npx vitest run test/e2e/collections.test.ts`
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MageSpaceClient } from '../../lib/index.js';
import type { Creation, GenerationResult, HistoryItem } from '../../lib/types.js';

const ENABLED = process.env.MAGE_E2E === '1' && Boolean(process.env.MAGE_REFRESH_TOKEN);
const GEN_TIMEOUT = 240_000;
const PREFIX = 'e2e-';
const stamp = `${PREFIX}${Date.now().toString(36)}`;
const COLL_A = `${stamp}-a`;
const COLL_B = `${stamp}-b`;
const PAGE = 100;

interface AccountState {
  collections: string[];
  tags: Record<string, string[]>;
  balance: number | null;
}

/** All creations, paged. */
async function allCreations(client: MageSpaceClient): Promise<Creation[]> {
  const out: Creation[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await client.listCreations({ limit: PAGE, offset });
    out.push(...page.creations);
    if (!page.hasMore || page.creations.length === 0) {
      return out;
    }
  }
}

/** Gem balance via the `getCreditBalance` action (not part of the public client surface). */
async function balance(client: MageSpaceClient): Promise<number | null> {
  try {
    const svc = client.collections as unknown as {
      http: { callAction(p: Record<string, unknown>): Promise<{ data: unknown }> };
      auth: { getSession(): Promise<string> };
    };
    const session = await svc.auth.getSession();
    const { data } = await svc.http.callAction({
      action: 'getCreditBalance',
      path: '/creations',
      args: [],
      session,
    });
    return typeof data === 'number' ? data : null;
  } catch {
    return null;
  }
}

async function snapshot(client: MageSpaceClient): Promise<AccountState> {
  const { collections } = await client.collections.list();
  const creations = await allCreations(client);
  const tags: Record<string, string[]> = {};
  for (const c of creations) {
    tags[c.id] = [...(c.tags ?? [])];
  }
  const names = collections.map((c) => c.name);
  return {
    collections: names,
    tags,
    balance: await balance(client),
  };
}

describe.skipIf(!ENABLED)('e2e: collections (live API)', () => {
  let client: MageSpaceClient;
  let before: AccountState;
  let result: GenerationResult;
  let historyId = '';
  let balanceAfterGen: number | null = null;
  const createdCreations = new Set<string>();
  let idA = ''; // the creation saved straight into COLL_A

  /** Delete e2e- collections and e2e- creations (prompt-prefixed). Best effort. */
  async function sweep(): Promise<void> {
    for (const c of (await client.collections.list()).collections) {
      if (c.name.startsWith(PREFIX)) {
        await client.collections.delete(c.name, { confirm: true });
      }
    }
    const ids = (await allCreations(client))
      .filter((c) =>
        String((c.architecture_config as { prompt?: unknown } | undefined)?.prompt ?? '').includes(
          PREFIX,
        ),
      )
      .map((c) => c.id);
    for (const id of new Set([...ids, ...createdCreations])) {
      await client.deleteCreation(id, { confirm: true }).catch(() => {});
    }
  }

  beforeAll(async () => {
    client = new MageSpaceClient({ refreshToken: process.env.MAGE_REFRESH_TOKEN as string });
    await sweep(); // leftovers of a previously crashed run
    before = await snapshot(client);
  }, 120_000);

  afterAll(async () => {
    try {
      await sweep();
    } finally {
      if (historyId) {
        await client.deleteHistory(historyId, { confirm: true }).catch(() => {});
      }
    }
  }, 120_000);

  it(
    'generates one image with the unlimited default model at 0 Gems',
    async () => {
      const gen = await client.generate({
        prompt: `${stamp}: a small blue sphere on a white background`,
        resolution: '1K',
      });
      historyId = gen.historyId;
      const res: HistoryItem = await client.waitForResult(historyId, {
        intervalMs: 4000,
        timeoutMs: GEN_TIMEOUT,
      });
      expect(res.status).toBe('success');
      result = res.result as GenerationResult;
      balanceAfterGen = await balance(client);
      expect(balanceAfterGen).toBe(before.balance);
    },
    GEN_TIMEOUT,
  );

  it('creates collections and reorders only the e2e ones', async () => {
    await client.collections.create(COLL_A);
    await client.collections.create(COLL_B);
    const names = (await client.collections.list()).collections.map((c) => c.name);
    expect(names).toEqual([...before.collections, COLL_A, COLL_B]);

    await client.collections.setOrder([...before.collections, COLL_B, COLL_A]);
    const reordered = (await client.collections.list()).collections.map((c) => c.name);
    expect(reordered).toEqual([...before.collections, COLL_B, COLL_A]);

    await expect(client.collections.create(COLL_A.toUpperCase())).rejects.toThrow(/already exists/);
    await expect(client.collections.create('All')).rejects.toThrow(/reserved/);
  }, 60_000);

  it('saveCreation({ collection }) saves and tags the right creation (file-hash match)', async () => {
    await expect(client.saveCreation(result, { collection: `${stamp}-missing` })).rejects.toThrow(
      /does not exist; nothing was saved/,
    );

    await client.saveCreation(result, { collection: COLL_A });
    const items = await client.collections.listItems(COLL_A);
    expect(items.creations).toHaveLength(1);
    idA = (items.creations[0] as Creation).id;
    createdCreations.add(idA);
    expect(items.creations[0]?.tags).toEqual([COLL_A]);
  }, 60_000);

  it('addItems / listItems / moveItems / removeItems', async () => {
    // Saving the same result again is deduplicated server-side (no second creation), so
    // the single creation `idA` drives every item operation.
    await client.saveCreation(result);
    expect(
      (await client.collections.listItems(null, { limit: 50 })).creations.map((c) => c.id),
    ).not.toContain(idA);

    await client.collections.addItems(COLL_B, [idA]);
    await client.collections.addItems(COLL_B, [idA]); // idempotent: tag not duplicated
    const inB = await client.collections.listItems(COLL_B);
    expect(inB.creations.map((c) => c.id)).toEqual([idA]);
    expect(inB.creations[0]?.tags?.slice().sort()).toEqual([COLL_A, COLL_B].sort());

    await client.collections.moveItems(COLL_B, COLL_A, [idA]); // B -> A (already in A)
    expect((await client.collections.listItems(COLL_B)).creations).toHaveLength(0);
    const inA = await client.collections.listItems(COLL_A);
    expect(inA.creations.map((c) => c.id)).toEqual([idA]);
    expect(inA.creations[0]?.tags).toEqual([COLL_A]);

    await client.collections.moveItems(COLL_A, COLL_B, [idA]); // A -> B
    expect((await client.collections.listItems(COLL_A)).creations).toHaveLength(0);
    expect((await client.collections.listItems(COLL_B)).creations.map((c) => c.id)).toEqual([idA]);

    const counts = (await client.collections.list()).collections;
    expect(counts.find((c) => c.name === COLL_A)?.count).toBe(0);
    expect(counts.find((c) => c.name === COLL_B)?.count).toBe(1);

    await client.collections.removeItems(COLL_B, [idA]);
    expect((await client.collections.listItems(COLL_B)).creations).toHaveLength(0);
    expect(
      (await client.collections.listItems(null, { limit: 50 })).creations.map((c) => c.id),
    ).toContain(idA);

    await expect(client.collections.addItems(`${stamp}-missing`, [idA])).rejects.toThrow(
      /does not exist/,
    );
  }, 90_000);

  it('delete(collection) untags its creations but keeps them', async () => {
    await client.collections.addItems(COLL_A, [idA]);
    await client.collections.addItems(COLL_B, [idA]);
    await client.collections.delete(COLL_A, { confirm: true });
    await client.collections.delete(COLL_B, { confirm: true });
    const names = (await client.collections.list()).collections.map((c) => c.name);
    expect(names).toEqual(before.collections);
    const kept = (await allCreations(client)).find((c) => c.id === idA);
    expect(kept).toBeDefined();
    expect(kept?.tags ?? []).toEqual([]);
  }, 60_000);

  it('leaves the account exactly as found', async () => {
    await sweep();
    if (historyId) {
      await client.deleteHistory(historyId, { confirm: true });
      historyId = '';
    }
    const after = await snapshot(client);
    expect(after.collections).toEqual(before.collections);
    expect(after.tags).toEqual(before.tags);
    expect(after.balance).toBe(before.balance);
  }, 120_000);
});
