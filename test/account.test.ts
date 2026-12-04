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

/** Fake mage.space answering the account actions; records every call. */
function fakeServer(responses: Record<string, unknown>) {
  const calls: { action: string; args: unknown[] }[] = [];
  const names = Object.keys(H);
  server.use(
    http.post('https://securetoken.googleapis.com/v1/token', () =>
      HttpResponse.json({ id_token: 'a.b.c', user_id: 'uid-1', expires_in: '3600' }),
    ),
    http.post(`${BASE}/creations`, async ({ request }) => {
      const hash = request.headers.get('next-action');
      if (hash === H.createUserSession) {
        return HttpResponse.text(envelope('null'), {
          headers: { 'set-cookie': '__session=sess-abc; Path=/; HttpOnly' },
        });
      }
      const action = names.find((n) => H[n] === hash) as string;
      calls.push({ action, args: (await request.json()) as unknown[] });
      return HttpResponse.text(envelope(JSON.stringify(responses[action])));
    }),
  );
  return calls;
}

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const tx = {
  id: 't-1',
  credits: -52,
  history_id: 'h-1',
  description: 'Running Mango',
  transaction_type: 'debit',
  credit_type: 'regular',
  expires_at: null,
  metadata: null,
  created_at: '$D2026-01-01T00:00:00.000Z',
  updated_at: '$D2026-01-01T00:00:00.000Z',
};

describe('account reads', () => {
  it('getBalance returns the Gem balance as a number', async () => {
    // Arrange
    const calls = fakeServer({ getCreditBalance: 1234 });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act
    const balance = await client.getBalance();

    // Assert
    expect(balance).toBe(1234);
    expect(calls[0]).toEqual({ action: 'getCreditBalance', args: [] });
  });

  it('getBalanceBreakdown returns the per-origin split', async () => {
    // Arrange
    const breakdown = { membership: 1, purchased: 2, referral: 3, total: 6 };
    fakeServer({ getCreditBalanceBreakdown: breakdown });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act + Assert
    await expect(client.getBalanceBreakdown()).resolves.toEqual(breakdown);
  });

  it('listCredits sends uid, limit, offset and direction with defaults', async () => {
    // Arrange
    const calls = fakeServer({ getCreditsPaginated: { credits: [tx], hasMore: true } });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act
    const page = await client.listCredits();
    await client.listCredits({ limit: 5, offset: 10, direction: 'credits' });

    // Assert
    expect(page.hasMore).toBe(true);
    expect(page.credits[0]?.id).toBe('t-1');
    // RSC `$D` sentinels are parsed into Date objects
    expect(page.credits[0]?.created_at).toEqual(new Date('2026-01-01T00:00:00.000Z'));
    expect(calls[0]?.args).toEqual(['uid-1', 10, 0, 'all']);
    expect(calls[1]?.args).toEqual(['uid-1', 5, 10, 'credits']);
  });

  it('getUserHydrationData exposes the membership tier and keeps unknown fields', async () => {
    // Arrange
    const calls = fakeServer({
      getUserHydrationData: { uid: 'uid-1', userMembership: 'pro_plus', extra: { a: 1 } },
    });
    const client = new MageSpaceClient({ refreshToken: 'rt' });

    // Act
    const data = await client.getUserHydrationData();

    // Assert
    expect(data.userMembership).toBe('pro_plus');
    expect(data.extra).toEqual({ a: 1 });
    expect(calls[0]?.args).toEqual([{ recentCharacterIds: [] }]);
  });
});
