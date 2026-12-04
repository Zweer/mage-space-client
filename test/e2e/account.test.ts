/**
 * Live end-to-end suite for the account reads (`getBalance`, `getBalanceBreakdown`,
 * `listCredits`, `getUserHydrationData`) and `saveManyCreations`.
 *
 * Gated behind `MAGE_E2E=1` and `MAGE_REFRESH_TOKEN`. Run it ALONE (parallel suites on one
 * account hit the 429 concurrency limit).
 *
 * Consistency contract — the account is left exactly as found:
 * - everything created is prompted/named with the `e2e-<timestamp>` prefix;
 * - a snapshot (collection names + order, tags of every creation, creation count, Gem
 *   balance) is taken after a start-of-run sweep of leftovers, and diffed after teardown;
 * - teardown (`afterAll`, also on failure) deletes test creations, collections and the
 *   generations' history items.
 * - the reads are read-only; `saveManyCreations` is the only mutation. Generations use the
 *   default Mango 4 model (unlimited, 0 Gems): the balance must not change. The credit
 *   ledger is append-only and not part of the snapshot.
 *
 * Run: `set -a; . ./.env; set +a; MAGE_E2E=1 npx vitest run test/e2e/account.test.ts`
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GenerationError, MageSpaceClient } from '../../lib/index.js';
import type { Creation, GenerationResult, HistoryItem } from '../../lib/types.js';

const ENABLED = process.env.MAGE_E2E === '1' && Boolean(process.env.MAGE_REFRESH_TOKEN);
const GEN_TIMEOUT = 240_000;
const PREFIX = 'e2e-';
const stamp = `${PREFIX}${Date.now().toString(36)}`;
const COLL = `${stamp}-coll`;
const PAGE = 100;

interface AccountState {
  collections: string[];
  tags: Record<string, string[]>;
  count: number;
  balance: number;
}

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

async function snapshot(client: MageSpaceClient): Promise<AccountState> {
  const creations = await allCreations(client);
  const tags: Record<string, string[]> = {};
  for (const c of creations) {
    tags[c.id] = [...(c.tags ?? [])];
  }
  return {
    collections: (await client.collections.list()).collections.map((c) => c.name),
    tags,
    count: creations.length,
    balance: await client.getBalance(),
  };
}

/** Submit a generation, waiting out the account's concurrency limit (code 429). */
async function generateWhenFree(
  client: MageSpaceClient,
  prompt: string,
): Promise<{ historyId: string }> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await client.generate({ prompt, resolution: '1K' });
    } catch (err) {
      if (!(err instanceof GenerationError) || err.code !== 429 || attempt >= 20) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 15_000));
    }
  }
}

/** `{hash}` of a `.../{hash}.ext` CDN URL. */
function hashOf(url: string): string {
  return (url.split('?')[0]?.split('/').pop() ?? '').split('.')[0] ?? '';
}

describe.skipIf(!ENABLED)('e2e: account reads + saveManyCreations (live API)', () => {
  let client: MageSpaceClient;
  let before: AccountState;
  const historyIds: string[] = [];
  const results: GenerationResult[] = [];

  /** Delete e2e- collections, e2e- creations (prompt-prefixed) and e2e- history items. */
  async function sweep(): Promise<void> {
    for (const c of (await client.collections.list()).collections) {
      if (c.name.startsWith(PREFIX)) {
        await client.collections.delete(c.name, { confirm: true });
      }
    }
    const isE2e = (v: unknown): boolean => JSON.stringify(v ?? '').includes(PREFIX);
    for (const c of await allCreations(client)) {
      if (isE2e(c.architecture_config)) {
        await client.deleteCreation(c.id, { confirm: true }).catch(() => {});
      }
    }
    const { histories } = await client.listHistory({ limit: 50, status: 'all' });
    for (const h of histories) {
      if (historyIds.includes(h.id) || isE2e(h.architecture_config)) {
        await client.deleteHistory(h.id, { confirm: true }).catch(() => {});
      }
    }
  }

  beforeAll(async () => {
    client = new MageSpaceClient({ refreshToken: process.env.MAGE_REFRESH_TOKEN as string });
    await sweep(); // leftovers of a previously crashed run
    before = await snapshot(client);
  }, 180_000);

  afterAll(async () => {
    await sweep();
  }, 180_000);

  it('getBalance / getBalanceBreakdown / getUserHydrationData agree', async () => {
    const balance = await client.getBalance();
    const breakdown = await client.getBalanceBreakdown();
    const hydration = await client.getUserHydrationData();

    expect(typeof balance).toBe('number');
    expect(breakdown.total).toBe(balance);
    expect(breakdown.membership + breakdown.purchased + breakdown.referral).toBe(breakdown.total);
    expect(typeof hydration.userMembership).toBe('string');
    expect(hydration.availableGems).toBe(balance);
    expect(hydration.gemBreakdown).toEqual(breakdown);
    expect(hydration.uid).toBe(await client.getUid());
  }, 60_000);

  it('listCredits paginates and filters by direction', async () => {
    const first = await client.listCredits({ limit: 3 });
    const second = await client.listCredits({ limit: 3, offset: 3 });
    expect(first.credits).toHaveLength(3);
    expect(first.hasMore).toBe(true);
    const ids = new Set(first.credits.map((t) => t.id));
    expect(second.credits.some((t) => ids.has(t.id))).toBe(false);
    for (const t of first.credits) {
      expect(typeof t.credits).toBe('number');
      expect(typeof t.transaction_type).toBe('string');
      expect(t.created_at).toBeInstanceOf(Date);
    }
    // newest first
    const times = first.credits.map((t) => t.created_at.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));

    const positive = await client.listCredits({ limit: 100, direction: 'credits' });
    expect(positive.credits.length).toBeGreaterThan(0);
    expect(positive.credits.every((t) => t.credits > 0)).toBe(true);
    const spent = await client.listCredits({ limit: 100, direction: 'debits' });
    expect(spent.credits.every((t) => t.credits < 0)).toBe(true);

    const beyond = await client.listCredits({ limit: 3, offset: 10_000_000 });
    expect(beyond).toEqual({ credits: [], hasMore: false });
  }, 60_000);

  it(
    'generates two images with the unlimited default model at 0 Gems',
    async () => {
      for (const n of [1, 2]) {
        const gen = await generateWhenFree(
          client,
          `${stamp}: a small blue cube number ${n} on a white background`,
        );
        historyIds.push(gen.historyId);
        const res: HistoryItem = await client.waitForResult(gen.historyId, {
          intervalMs: 4000,
          timeoutMs: GEN_TIMEOUT,
        });
        expect(res.status).toBe('success');
        results.push(res.result as GenerationResult);
      }
      expect(await client.getBalance()).toBe(before.balance);
    },
    4 * GEN_TIMEOUT,
  );

  it('saveManyCreations saves, dedupes and tags into a collection', async () => {
    expect(results).toHaveLength(2); // the generation test above must have succeeded
    const hashes = results.map((r) => hashOf(r.data.image as string));

    await client.collections.create(COLL);
    await expect(
      client.saveManyCreations(results, { collection: `${stamp}-missing` }),
    ).rejects.toThrow(/does not exist; nothing was saved/);
    expect((await allCreations(client)).length).toBe(before.count);

    const saved = await client.saveManyCreations(results);
    expect(saved.successCount).toBe(2);
    expect(saved.failCount).toBe(0);
    expect([...saved.savedHashes].sort()).toEqual([...hashes].sort());
    expect((await allCreations(client)).length).toBe(before.count + 2);

    // Saving again is deduplicated server-side, and tags the existing creations.
    const again = await client.saveManyCreations(results, { collection: COLL });
    expect(again.successCount).toBe(2);
    const items = await client.collections.listItems(COLL, { limit: 10 });
    expect(items.creations.map((c) => hashOf(c.url)).sort()).toEqual([...hashes].sort());
    for (const c of items.creations) {
      expect(c.tags).toEqual([COLL]);
    }
    expect((await allCreations(client)).length).toBe(before.count + 2);

    const empty = await client.saveManyCreations([]);
    expect(empty).toEqual({ successCount: 0, failCount: 0, savedHashes: [] });
  }, 120_000);

  it('leaves the account exactly as found', async () => {
    await sweep();
    const after = await snapshot(client);
    expect(after.collections).toEqual(before.collections);
    expect(after.tags).toEqual(before.tags);
    expect(after.count).toBe(before.count);
    expect(after.balance).toBe(before.balance);
  }, 180_000);
});
