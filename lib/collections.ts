/**
 * Collections of saved creations.
 *
 * A "collection" is a plain string tag. The ordered list of collection names lives
 * in the user's settings (`profile_collections`, written by `saveProfileCollections`)
 * and membership is stored on each creation as an entry of its `tags` array
 * (written by `updateCreations`). See `docs/api/collections.md`.
 */
import type { AuthManager } from './auth.js';
import { MageSpaceError, requireConfirm } from './errors.js';
import type { HttpClient } from './http.js';
import { unwrapResult } from './rsc.js';
import type {
  CollectionList,
  ConfirmOptions,
  Creation,
  CreationPage,
  ListCollectionItemsOptions,
} from './types.js';

const COLLECTIONS_PATH = '/creations';
const DEFAULT_LIMIT = 10;
/** Page size the web app uses when (un)tagging a whole collection. */
const BULK_LIMIT = 1000;
/** Names the web app reserves for its built-in filters (case-insensitive). */
const RESERVED_NAMES = ['all', 'unorganized'];

/** Creation filter object accepted as 4th argument of the listing actions. */
type CreationFilter = { tag: string } | { unorganized: true } | { ids: string[] };

export class CollectionsService {
  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthManager,
  ) {}

  /** List collection names (in display order) with their item counts. */
  async list(): Promise<CollectionList> {
    const session = await this.auth.getSession();
    const { data } = await this.http.callAction<{
      settings?: { profile_collections?: string[] };
      tagCounts?: Record<string, number>;
    }>({
      action: 'getUserHydrationData',
      path: COLLECTIONS_PATH,
      args: [{ recentCharacterIds: [] }],
      session,
    });
    const hydration = unwrapResult<{
      settings?: { profile_collections?: string[] };
      tagCounts?: Record<string, number>;
    }>(data);
    const counts = hydration.tagCounts ?? {};
    const names = hydration.settings?.profile_collections ?? [];
    return {
      collections: names.map((name) => ({ name, count: counts[name] ?? 0 })),
      unorganized: counts.Unorganized ?? 0,
    };
  }

  /**
   * Create an empty collection.
   *
   * @throws {MageSpaceError} when the name is empty, reserved (`All`, `Unorganized`)
   * or already exists (case-insensitive) — the server itself validates none of this.
   */
  async create(name: string): Promise<string[]> {
    const clean = name.trim();
    if (clean === '') {
      throw new MageSpaceError('Collection name must not be empty');
    }
    if (RESERVED_NAMES.includes(clean.toLowerCase())) {
      throw new MageSpaceError(`Collection name "${clean}" is reserved`);
    }
    const current = await this.names();
    if (current.some((n) => n.toLowerCase() === clean.toLowerCase())) {
      throw new MageSpaceError(`Collection "${clean}" already exists`);
    }
    return this.saveNames([...current, clean]);
  }

  /**
   * Replace the ordered list of collection names (reorder).
   *
   * @remarks The server stores the list verbatim and removes nothing else: names
   * left out vanish from the list but their creations keep the tag.
   */
  async setOrder(names: string[]): Promise<string[]> {
    return this.saveNames(names);
  }

  /**
   * Delete a collection: untag every creation in it, then drop the name.
   * The creations themselves are kept. Requires `{ confirm: true }`.
   */
  async delete(name: string, opts?: ConfirmOptions): Promise<void> {
    requireConfirm('collections.delete', opts);
    for (;;) {
      const page = await this.fetchCreations(BULK_LIMIT, 0, { tag: name });
      if (page.creations.length === 0) {
        break;
      }
      await this.update(
        page.creations.map((c) => ({ ...c, tags: (c.tags ?? []).filter((t) => t !== name) })),
      );
    }
    const current = await this.names();
    await this.saveNames(current.filter((n) => n !== name));
  }

  /** List the creations in a collection, or the ones in none (`name: null`). */
  async listItems(
    name: string | null,
    opts: ListCollectionItemsOptions = {},
  ): Promise<CreationPage> {
    const filter: CreationFilter = name === null ? { unorganized: true } : { tag: name };
    return this.fetchCreations(opts.limit ?? DEFAULT_LIMIT, opts.offset ?? 0, filter);
  }

  /** Add creations to a collection (idempotent). The collection must exist. */
  async addItems(name: string, creationIds: string[]): Promise<Creation[]> {
    const current = await this.names();
    if (!current.includes(name)) {
      throw new MageSpaceError(`Collection "${name}" does not exist`);
    }
    return this.retag(creationIds, (tags) => (tags.includes(name) ? tags : [...tags, name]));
  }

  /** Remove creations from a collection (idempotent); the creations are kept. */
  async removeItems(name: string, creationIds: string[]): Promise<Creation[]> {
    return this.retag(creationIds, (tags) => tags.filter((t) => t !== name));
  }

  /** Move creations from one collection to another. */
  async moveItems(from: string, to: string, creationIds: string[]): Promise<Creation[]> {
    const current = await this.names();
    if (!current.includes(to)) {
      throw new MageSpaceError(`Collection "${to}" does not exist`);
    }
    return this.retag(creationIds, (tags) => {
      const kept = tags.filter((t) => t !== from);
      return kept.includes(to) ? kept : [...kept, to];
    });
  }

  private async names(): Promise<string[]> {
    return (await this.list()).collections.map((c) => c.name);
  }

  private async saveNames(names: string[]): Promise<string[]> {
    const session = await this.auth.getSession();
    const { data } = await this.http.callAction<{ profile_collections?: string[] }>({
      action: 'saveProfileCollections',
      path: COLLECTIONS_PATH,
      args: [names],
      session,
    });
    return unwrapResult<{ profile_collections?: string[] }>(data).profile_collections ?? names;
  }

  private async fetchCreations(
    limit: number,
    offset: number,
    filter: CreationFilter,
  ): Promise<CreationPage> {
    const [uid, session] = await Promise.all([this.auth.getUserId(), this.auth.getSession()]);
    const { data } = await this.http.callAction<CreationPage>({
      action: 'getCreationsPaginatedParallel',
      path: COLLECTIONS_PATH,
      args: [uid, limit, offset, filter],
      session,
    });
    return unwrapResult<CreationPage>(data);
  }

  /** `updateCreations` takes whole creation objects, so fetch then resend with new tags. */
  private async retag(
    creationIds: string[],
    mapTags: (tags: string[]) => string[],
  ): Promise<Creation[]> {
    if (creationIds.length === 0) {
      return [];
    }
    const { creations } = await this.fetchCreations(creationIds.length, 0, { ids: creationIds });
    const missing = creationIds.filter((id) => !creations.some((c) => c.id === id));
    if (missing.length > 0) {
      throw new MageSpaceError(`Creations not found: ${missing.join(', ')}`);
    }
    return this.update(creations.map((c) => ({ ...c, tags: mapTags(c.tags ?? []) })));
  }

  private async update(creations: Creation[]): Promise<Creation[]> {
    const session = await this.auth.getSession();
    const { data } = await this.http.callAction<Creation[]>({
      action: 'updateCreations',
      path: COLLECTIONS_PATH,
      args: [creations],
      session,
    });
    return data;
  }
}
