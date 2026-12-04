# Changelog

## [1.6.0](https://github.com/Zweer/mage-space-client/compare/v1.5.0...v1.6.0) (2026-12-04)


### Features

* **billing:** account reads and saveManyCreations ([#45](https://github.com/Zweer/mage-space-client/issues/45)) ([c42f3d2](https://github.com/Zweer/mage-space-client/commit/c42f3d26a7adeeda75bd112fd9f7297f83fd1949))
* **collections:** manage collections of saved creations ([#44](https://github.com/Zweer/mage-space-client/issues/44)) ([651867c](https://github.com/Zweer/mage-space-client/commit/651867ca6aff0415fdb7aaf792a1e408311c822d))

## [1.5.0](https://github.com/Zweer/mage-space-client/compare/v1.4.3...v1.5.0) (2026-11-20)


### Features

* adapt to the 2026-11 relaunch (Mango 4, getCharacters, model docs) ([#40](https://github.com/Zweer/mage-space-client/issues/40)) ([2cdb58f](https://github.com/Zweer/mage-space-client/commit/2cdb58f7203d141956b87c46317706cc1047c3fd))

## [1.4.3](https://github.com/Zweer/mage-space-client/compare/v1.4.2...v1.4.3) (2026-11-16)


### Bug Fixes

* **actions:** :bug: support immutable chunk layout in discovery ([59a08f3](https://github.com/Zweer/mage-space-client/commit/59a08f349a26fb40e800a28a0855ae9171cd2609))
* **actions:** support immutable chunk layout in discovery ([f135007](https://github.com/Zweer/mage-space-client/commit/f135007b2e82918e337f79ad475c5c488e30a56f))

## [1.4.2](https://github.com/Zweer/mage-space-client/compare/v1.4.1...v1.4.2) (2026-10-26)


### Performance Improvements

* **actions:** :bookmark: refresh action-hash seed to deploy dpl_5GCsewvKe5dygHMc6sVMECG7Brad ([d0c5939](https://github.com/Zweer/mage-space-client/commit/d0c593938e1d141ac41c74e59b8fedbefc7f1569))

## [1.4.1](https://github.com/Zweer/mage-space-client/compare/v1.4.0...v1.4.1) (2026-10-26)


### Bug Fixes

* **upload:** adopt mage.space signed-URL image upload ([c87f9e9](https://github.com/Zweer/mage-space-client/commit/c87f9e93f13fab73463a424d925c15c89aff3bff))
* **upload:** adopt mage.space signed-URL image upload (uploadCharacterImage removed) ([7372e51](https://github.com/Zweer/mage-space-client/commit/7372e51b61882f74d058793eb25f6f86b3fa61ba))

## [1.4.0](https://github.com/Zweer/mage-space-client/compare/v1.3.1...v1.4.0) (2026-10-24)


### Features

* **actions:** add batched discovery (listDiscoveryChunks, scrapeChunks, requiredActionsForClient) ([08ca539](https://github.com/Zweer/mage-space-client/commit/08ca5391fbbb90204f885328dc33a121c3f90a76))
* batched action discovery for subrequest-capped hosts ([f0c786a](https://github.com/Zweer/mage-space-client/commit/f0c786ae3ee4e82374b62a687de8f6d68f25784d))

## [1.3.1](https://github.com/Zweer/mage-space-client/compare/v1.3.0...v1.3.1) (2026-10-24)


### Bug Fixes

* **deps:** bump jose from 6.2.9 to 6.2.12 in the production-dependencies group across 1 directory ([155dfed](https://github.com/Zweer/mage-space-client/commit/155dfeddc999cfb28ff9127798de30ee749b2507))

## [1.3.0](https://github.com/Zweer/mage-space-client/compare/v1.2.0...v1.3.0) (2026-10-24)


### Features

* **client:** :sparkles: add automatic beta-portal fallback mechanism ([85d69ad](https://github.com/Zweer/mage-space-client/commit/85d69addf0f54b893e2d63d3bab6e762b39cd9e3))
* **scripts:** :sparkles: add usage analysis for gems-vs-membership comparison ([649a2ce](https://github.com/Zweer/mage-space-client/commit/649a2cec086b4ff242b5cc1e87e88f6208ba22f3))


### Bug Fixes

* **http:** treat 409 as a stale-action signal (re-discover + fallback) ([4d3be5c](https://github.com/Zweer/mage-space-client/commit/4d3be5c7a68359f1473a7d40c2467b44cdc92ae7))
* **rsc:** :bug: scope reference-cycle guard to the resolution path ([083fc8f](https://github.com/Zweer/mage-space-client/commit/083fc8f6f98f0a5e493db4e35998aa14bed28df1))

## [1.2.0](https://github.com/Zweer/mage-space-client/compare/v1.1.2...v1.2.0) (2026-08-24)


### Features

* **characters:** :sparkles: auto-generate username when not provided ([c84f565](https://github.com/Zweer/mage-space-client/commit/c84f5655b4a88c3c34a5163ed810b40488eb8cf3))

## [1.1.2](https://github.com/Zweer/mage-space-client/compare/v1.1.1...v1.1.2) (2026-08-24)


### Bug Fixes

* **http:** :bug: detect duplicate username errors from RSC 500 responses ([0622fcf](https://github.com/Zweer/mage-space-client/commit/0622fcf66809c29793830860d8776fd373be4acf))

## [1.1.1](https://github.com/Zweer/mage-space-client/compare/v1.1.0...v1.1.1) (2026-08-24)


### Bug Fixes

* **actions:** :bug: update seed snapshot for new mage.space deploy ([53af7fc](https://github.com/Zweer/mage-space-client/commit/53af7fc73344fed2a4fd6ef140894a7341ae6de5))

## [1.1.0](https://github.com/Zweer/mage-space-client/compare/v1.0.3...v1.1.0) (2026-08-21)


### Features

* ✨ expose getUid() on MageSpaceClient ([4530f88](https://github.com/Zweer/mage-space-client/commit/4530f88a20590e01ffc7c614497be47aca21494c))

## [1.0.3](https://github.com/Zweer/mage-space-client/compare/v1.0.2...v1.0.3) (2026-08-20)


### Bug Fixes

* 🐛 resolve $D Date sentinels in RSC parser ([a35a2bf](https://github.com/Zweer/mage-space-client/commit/a35a2bf04230110baec8c160592946a8ffa0e2b5))

## [1.0.2](https://github.com/Zweer/mage-space-client/compare/v1.0.1...v1.0.2) (2026-08-20)


### Bug Fixes

* 🐛 detect HTML fallback as stale hash (auto-rediscover on deploy) ([1fa93e7](https://github.com/Zweer/mage-space-client/commit/1fa93e794e81e247087b6118e5aebe4419bc931b))

## [1.0.1](https://github.com/Zweer/mage-space-client/compare/v1.0.0...v1.0.1) (2026-08-07)


### Bug Fixes

* **actions:** :bug: fall back to chunk response for x-deployment-id ([c648771](https://github.com/Zweer/mage-space-client/commit/c6487714047ec2139c5dc8112e878217ddd9d988))

## 1.0.0 (2026-08-07)


### Features

* :tada: initial project setup with Kiro agent architecture ([6e9d39e](https://github.com/Zweer/mage-space-client/commit/6e9d39e442d82460ef5b9fd19dc8416f7b630ff6))
* **characters:** :sparkles: add voice generation and follow/unfollow ([e52ed6d](https://github.com/Zweer/mage-space-client/commit/e52ed6d7d9d5a53ac7e1f11e37c7f879e61c304b))
* **client:** :sparkles: implement characters, references, video and history management ([e0152ac](https://github.com/Zweer/mage-space-client/commit/e0152acdfe11d59a2b245d43d1c79474f823260d))
* **client:** :sparkles: implement MVP (discovery, auth, generation, history) ([bf1e23e](https://github.com/Zweer/mage-space-client/commit/bf1e23e93965b81e70ae11f6252cd257fe434f58))
* **references:** :sparkles: add deleteReference and make action discovery multi-page ([23600ed](https://github.com/Zweer/mage-space-client/commit/23600edb7db20f4ffc56b3a3036111d538f6efda))


### Bug Fixes

* **build:** :bug: add node to tsconfig types so Web API globals resolve ([218b734](https://github.com/Zweer/mage-space-client/commit/218b734ad79e6cc851d6ec1ce408b34935c5f85f))
* **rsc:** :bug: robust Flight parsing for list/parallel responses ([7b84e42](https://github.com/Zweer/mage-space-client/commit/7b84e422ace7fafa5963a0ab837fcac8f91ccee8))
