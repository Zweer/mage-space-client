# Collections API

## Overview

The "collections" of the **Saved** tab (`/creations`) are **not a separate entity**. A
collection is a plain string tag:

- The ordered list of collection names is stored in the user's settings as
  `settings.profile_collections` (`string[]`), written by `saveProfileCollections`.
- Membership is the `tags` array of each saved creation, written by `updateCreations`.
- `Unorganized` (creations with no tag) and `All` are virtual filters, not stored.

All actions are `POST /creations`, require the `__session` cookie and send no
`authToken` in the body. Verified live on 2026-12-04 (deploy `dpl_J5jRPFkqkQiLbLRmXqviZpffgFpX`)
with a throwaway collection, then cleaned up. Library: `client.collections`.

## Operations

| Operation | Action | Args | Returns |
|---|---|---|---|
| List names + counts | `getUserHydrationData` | `[{"recentCharacterIds": []}]` | `settings.profile_collections` (ordered names), `tagCounts` (`{name: n, "Unorganized": n}`) |
| Counts only | `getCreationTagCountsParallel` | `[uid]` | `[{name: n, ..., "Unorganized": n}]` |
| Create / delete / reorder | `saveProfileCollections` | `[names: string[]]` | `{content_settings, profile_collections}` |
| List items | `getCreationsPaginatedParallel` (also `getCreationsPaginated`) | `[uid, limit, offset, filter]` | `[{creations, hasMore}]` |
| Add / move / remove items | `updateCreations` | `[creation[]]` | the updated creations |

### `saveProfileCollections`

Replaces the whole list. **Create** = send `[...current, name]`; **delete** = send the
list without the name; **reorder** = send the new order (the web app does this on
drag-and-drop). It is last-write-wins, so read the list first.

### Listing filter (4th argument of `getCreationsPaginated*`)

| Filter | Meaning |
|---|---|
| `{"tag": "<name>"}` | creations in that collection |
| `{"unorganized": true}` | creations in no collection |
| `{"ids": ["<id>", ...]}` | specific creations (used to fetch them before re-tagging) |
| `{}` | all creations |

The same object also takes `orderBy`, `prompt`, `type`, `model_ids`, `dateFrom`,
`dateTo`, `createdWith` (taken from the web bundle, not exercised here).

### `updateCreations`

Takes **whole creation objects**, as returned by the listing, with a modified `tags`:

```json
[[{ "id": "...", "uid": "...", "url": "...", "...": "...", "tags": ["my-collection"] }]]
```

Only `tags` is applied. Setting `tags: []` removes the creation from every collection.
The creation's `updated_at` is bumped.

## Flows (as the web app does them)

- **Create collection:** `saveProfileCollections([...names, name])`.
- **Save an image into a collection:** `saveCreation(result)` (no tag argument, see
  [`history.md`](./history.md)) → find the new creation with the listing → add the
  tag with `updateCreations`. Library: `client.saveCreation(result, { collection })`:
  the collection must already exist (checked before saving, so nothing is saved
  otherwise); the new creation is matched in the latest 20 by the `{hash}` of its file
  URL; if it cannot be found or tagged the call throws `Creation saved but NOT added
  to collection "..."` and the creation stays saved, untagged (retry with
  `collections.addItems`). Unit-tested with msw only, not verified live (it would need
  a real save). The "Save to collection" modal does the same on already
  saved creations.
- **Move / remove an item:** `getCreationsPaginated(..., {ids})` →
  `updateCreations` with the edited `tags`.
- **Delete collection:** list `{tag: name}` (limit 1000), `updateCreations` with the tag
  removed from each, then `saveProfileCollections` without the name. **Creations are kept.**
- **Rename:** the UI has no rename. It can be composed (create new, move items, delete old).

## Quirks

- The **server validates nothing**: the UI rejects empty names, duplicates
  (case-insensitive) and the reserved `All` / `Unorganized`, but `saveProfileCollections(["Unorganized"])`
  is accepted and silently overwrites the list. The client enforces those rules.
- Deleting a name from the list without untagging leaves the tag on the creations
  (hidden from the list, still counted in `tagCounts`).
- Responses wrapped in a single-element array (`[{...}]`) are unwrapped by `unwrapResult`.
- `saveManyCreations` (bulk save) is exposed as `client.saveManyCreations(results, { collection })`; see [`history.md`](./history.md#save-many-creations-savemanycreations).
