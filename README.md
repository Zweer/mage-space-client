# @zweer/mage-space-client

A TypeScript client for mage.space's internal API. Generate AI images and videos programmatically.

This library reverse-engineers the Next.js Server Actions used by the mage.space web app to provide a clean, type-safe interface for automation, and it spends your plan's unlimited quota. mage.space now also ships an official REST API, SDKs and an MCP server (Gems only, no plan quota); see [`docs/api/approaches.md`](docs/api/approaches.md) to choose between the two, and [`docs/api/models.md`](docs/api/models.md) for every model, its ids, cost, plan gating and NSFW policy.

## Install

```bash
npm install @zweer/mage-space-client
```

## Quick Start

```typescript
import { MageSpaceClient } from '@zweer/mage-space-client';

const client = new MageSpaceClient({
  refreshToken: process.env.MAGE_REFRESH_TOKEN!,
});

// Submit a generation and poll until it finishes
const { historyId } = await client.generate({
  prompt: 'A cyberpunk city at sunset, neon lights reflecting on wet streets',
  model: 'mango-v4', // default; e.g. 'mango-v3-pro' still works
  aspectRatio: 'portrait',
  resolution: '1K',
});

const result = await client.waitForResult(historyId);
console.log(result.result?.data.image); // CDN URL of the generated image
```

## Features

- **Image generation** — submit, poll, fetch, cancel (`generate`, `waitForResult`, `getResult`, `cancelJob`)
- **Video generation** — Berry-2 family (`generateVideo`)
- **Characters** — search, full CRUD, pagination, publish/unpublish, image upload, voice, follow/unfollow (`client.characters.*`)
- **References** — reusable image assets: upload, create, update, list, delete (`client.references.*`)
- **Collections** — create/delete collections of saved creations, list items, add/move/remove (`client.collections.*`)
- **History & creations** — list history, save/save-many/list/delete permanent creations
- **Account** — Gem balance, balance breakdown, credit ledger, membership tier (`getBalance`, `getBalanceBreakdown`, `listCredits`, `getUserHydrationData`)
- **Auto-auth** — Firebase token refresh (ID token ~1h, session ~24h) handled automatically
- **Action discovery** — Vercel deploy hash changes handled transparently (multi-page discovery + warm seed)

## Authentication

Mage.space uses Firebase Authentication. You need a refresh token:

1. Log into mage.space in your browser
2. Open DevTools → Application → IndexedDB → `firebaseLocalStorage`
3. Find the entry with your user data, copy the `refreshToken` value
4. Store it as an environment variable

```bash
export MAGE_REFRESH_TOKEN="AMf-vBw..."
```

The library refreshes tokens automatically.

## Usage

### Image generation

```typescript
const { historyId } = await client.generate({
  prompt: 'portrait of @mycharacter in a neon-lit alley',
  model: 'mango-v3-pro',
  aspectRatio: 'portrait',
  resolution: '1K',
  // optional: attach trained characters and reference assets
  characters: [{ id, name, username, image_url }],
  references: [{ id, name, username, image_url }],
  // optional: reference images (first + additional, up to the architecture's limit)
  image: 'https://cdn3.mage.space/.../first.jpg',
  additionalImages: ['https://cdn3.mage.space/.../second.jpg'],
});

const result = await client.waitForResult(historyId, { intervalMs: 4000, timeoutMs: 300_000 });
console.log(result.result?.data.image);

await client.cancelJob(historyId); // cancel a still-running job
```

### Video generation (Berry-2)

```typescript
const { historyId } = await client.generateVideo({
  prompt: 'a cat walking on a sunny sidewalk',
  aspectRatio: '9:16', // berry_aspect_ratio
  resolution: '480p',
  duration: '5', // seconds, as a string
});
const video = await client.waitForResult(historyId);
console.log(video.result?.data.video);
```

### Characters

```typescript
// upload an image, then create a character from it
const imageUrl = await client.characters.uploadImage(dataUrl); // data:image/jpeg;base64,...

// username is optional — auto-generated from the name if omitted (max 15 chars)
const character = await client.characters.create({
  name: 'my-character',
  image_url: imageUrl,
  tags: ['realistic'],
});
// character.username → "my-character-x7z" (auto-generated)

// or provide an explicit username (must be 1–15 chars, lowercase a-z/0-9/_/-)
const character2 = await client.characters.create({
  name: 'my-character',
  username: 'mychar-abcd',
  image_url: imageUrl,
  tags: ['realistic'],
});

await client.characters.update(character.id, { description: 'updated' });
await client.characters.publish(character.id);
await client.characters.unpublish(character.id);

const { characters } = await client.characters.search({ query: 'mychar' });
const page = await client.characters.listPaginated({ uid: character.uid, limit: 50 });
await client.characters.delete(character.id);
```

### References

```typescript
const refUrl = await client.references.uploadImage(dataUrl);
const reference = await client.references.create({
  name: 'sunflower-dress',
  image_url: refUrl,
  variant: 'outfit', // 'reference' | 'object' | 'outfit' | 'pose'
});
// reference.username → auto-generated, e.g. "sunflower-d-k3m9"

const mine = await client.references.list('image');
const feed = await client.references.listPaginated({ featuredOnly: true, orderBy: 'top' });
await client.references.delete(reference.id, { confirm: true });
```

### History & creations

```typescript
const history = await client.listHistory({ limit: 10, status: 'success' });
const creations = await client.listCreations({ limit: 10 });

// persist a finished result as a permanent creation (returns void — retrieve via listCreations)
await client.saveCreation(result.result!);

// ...or straight into an existing collection (save + tag; throws if the name is unknown,
// and a clear error if the image was saved but could not be tagged)
await client.saveCreation(result.result!, { collection: 'Portraits' });
```

`saveManyCreations(results, { collection? })` is the batch version. It returns
`{ successCount, failCount, savedHashes }` (file hashes, not creation ids). With
`collection` the saved creations are matched by file hash in the latest
`max(20, 2 × results)` creations and tagged; an unknown collection rejects before
saving, and a saved-but-untagged outcome throws a clear error.

### Account (Gems, ledger, membership)

```typescript
const gems = await client.getBalance(); // number
const { membership, purchased, referral, total } = await client.getBalanceBreakdown();

// Gem ledger, newest first. direction: 'all' (default) | 'credits' (received) | 'debits' (spent)
const { credits, hasMore } = await client.listCredits({ limit: 20, offset: 0 });

const me = await client.getUserHydrationData();
me.userMembership; // e.g. 'pro_plus'
```

`getUserHydrationData()` contains personal data (uid, profile): do not log it.

### Collections

Collections are tags on saved creations (see `docs/api/collections.md`).

```typescript
await client.collections.create('Portraits');
const { collections, unorganized } = await client.collections.list();
await client.collections.addItems('Portraits', [creationId]);
const page = await client.collections.listItems('Portraits'); // null = unorganized
await client.collections.moveItems('Portraits', 'Archive', [creationId]);
await client.collections.removeItems('Archive', [creationId]);
await client.collections.delete('Archive', { confirm: true }); // creations are kept
```

### Destructive operations

Irreversible deletes require an explicit confirmation flag:

```typescript
await client.deleteHistory(historyId, { confirm: true });
await client.deleteManyHistories([id1, id2], { confirm: true });
await client.deleteCreation(creationId, { confirm: true });
await client.deleteManyCreations([id1, id2], { confirm: true });
```

## How It Works

Unlike traditional REST APIs, mage.space uses Next.js Server Actions:
- Requests are `POST`ed to a page path with a `next-action` header identifying the server function
- Responses use the React Server Component (RSC) "Flight" wire format
- Action hashes change on every Vercel deploy — discovered from the page bundles (across routes) and cached, with a bundled seed for a warm start

### Batched discovery (subrequest-capped hosts)

`discoverActions` fetches every discovery page and every referenced chunk in one
go. On hosts with a hard per-invocation subrequest cap — e.g. the Cloudflare
Workers free plan — that can exceed the limit. Three platform-agnostic
primitives let such a host discover hashes in bounded batches:

- `listDiscoveryChunks({ fetch, baseUrl, pages? })` — GETs only the pages
  (one subrequest each, `<= pages.length`) and returns the de-duplicated,
  insertion-ordered `chunkPaths` plus the `deploymentId`.
- `scrapeChunks({ fetch, baseUrl, chunkPaths })` — fetches ONLY the chunk paths
  it is given (one subrequest each) and returns a partial `hashes` map that can
  be merged across batches. It never throws on an empty batch.
- `requiredActionsForClient()` — the action names the portal actually invokes,
  so a batched caller can early-exit once it has found all of them.

```typescript
import {
  listDiscoveryChunks,
  scrapeChunks,
  requiredActionsForClient,
} from '@zweer/mage-space-client';

const { chunkPaths } = await listDiscoveryChunks({ fetch, baseUrl });
const required = requiredActionsForClient();
const hashes: Record<string, string> = {};

// Process chunks in batches sized to the host's subrequest budget.
for (const batch of chunksInGroupsOf(chunkPaths, 40)) {
  const partial = await scrapeChunks({ fetch, baseUrl, chunkPaths: batch });
  Object.assign(hashes, partial.hashes);
  if (required.every((name) => name in hashes)) break; // early-exit
}
```

## Project Structure

```
lib/
├── index.ts        # Public barrel (re-exports)
├── client.ts       # MageSpaceClient facade
├── http.ts         # Server Action HTTP client
├── auth.ts         # Firebase auth (refresh → ID token → session)
├── generation.ts   # Image + video submit / poll / cancel
├── characters.ts   # Character search / CRUD / upload / voice / follow
├── references.ts   # Reference assets: upload / CRUD / list
├── collections.ts  # Saved-creation collections (tags)
├── account.ts      # Gem balance, credit ledger, hydration data
├── history.ts      # History + creations (list / save / delete)
├── actions.ts      # Multi-page action-hash discovery
├── rsc.ts          # RSC (Flight) response parser
├── seed.ts         # Bundled action-hash seed snapshot
├── errors.ts       # Typed error classes
└── types.ts        # All type definitions
```

## License

MIT
