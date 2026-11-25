# Changelog

## [0.2.0](https://github.com/pstysz/repentitor/compare/v0.1.0...v0.2.0) (2026-11-25)


### Features

* **app:** add Google sign-in with registration closed ([#274](https://github.com/pstysz/repentitor/issues/274)) ([a4bc34f](https://github.com/pstysz/repentitor/commit/a4bc34ffd1093afffa8a7e360d2a0c16b0a0cc88)), closes [#223](https://github.com/pstysz/repentitor/issues/223)
* **app:** add onboarding and the profile view ([#300](https://github.com/pstysz/repentitor/issues/300)) ([88d72e5](https://github.com/pstysz/repentitor/commit/88d72e526aeb24b7201dcd7048ecc1a9c7d3208b)), closes [#225](https://github.com/pstysz/repentitor/issues/225)
* **app:** add the en and pl message catalogs with a check ([#273](https://github.com/pstysz/repentitor/issues/273)) ([ec9508a](https://github.com/pstysz/repentitor/commit/ec9508a15ffabb38c52800e7265a48274745dad3)), closes [#222](https://github.com/pstysz/repentitor/issues/222)
* **app:** replace the placeholder page with the app shell ([#271](https://github.com/pstysz/repentitor/issues/271)) ([3156311](https://github.com/pstysz/repentitor/commit/315631139d1c22e98b1b757863ef8de9ec3f118e)), closes [#221](https://github.com/pstysz/repentitor/issues/221)
* **ci:** deploy review builds to a fixed review site ([#280](https://github.com/pstysz/repentitor/issues/280)) ([acb9c7d](https://github.com/pstysz/repentitor/commit/acb9c7debfd4fda8b9e752f84e73a7eae3d24702)), closes [#194](https://github.com/pstysz/repentitor/issues/194)
* **core:** add the hint ladder and rate answers by the hints used ([#272](https://github.com/pstysz/repentitor/issues/272)) ([10285d0](https://github.com/pstysz/repentitor/commit/10285d0a3048b7d263ab60271b1262db349a7b2d)), closes [#260](https://github.com/pstysz/repentitor/issues/260)
* **core:** keep entry ids stable when a lesson section is regenerated ([#283](https://github.com/pstysz/repentitor/issues/283)) ([d290b04](https://github.com/pstysz/repentitor/commit/d290b04694288f9e1a549591557a7860eaf40891)), closes [#265](https://github.com/pstysz/repentitor/issues/265)
* **core:** skip a card without changing its schedule ([#268](https://github.com/pstysz/repentitor/issues/268)) ([cec556c](https://github.com/pstysz/repentitor/commit/cec556c9604255750cac513169fe54941bc9908c)), closes [#259](https://github.com/pstysz/repentitor/issues/259)
* **pipeline:** add the cost guard port ([#303](https://github.com/pstysz/repentitor/issues/303)) ([8233f1f](https://github.com/pstysz/repentitor/commit/8233f1ff6ba1d06a64460f080dc94486c7b217c7)), closes [#288](https://github.com/pstysz/repentitor/issues/288)
* **pipeline:** add the versioned lesson prompt file ([#302](https://github.com/pstysz/repentitor/issues/302)) ([293db54](https://github.com/pstysz/repentitor/commit/293db542edab2073608f2f9de8eb858b14864b04)), closes [#286](https://github.com/pstysz/repentitor/issues/286)
* **pipeline:** create the pipeline package from the spike code ([#299](https://github.com/pstysz/repentitor/issues/299)) ([95772bd](https://github.com/pstysz/repentitor/commit/95772bd03ff785b4081011d04f97f4d0a2ea4901)), closes [#285](https://github.com/pstysz/repentitor/issues/285)
* **tools:** add the admin claim script ([#284](https://github.com/pstysz/repentitor/issues/284)) ([1796ed9](https://github.com/pstysz/repentitor/commit/1796ed90c45dd126144158f4ceca3f0ed067a038)), closes [#224](https://github.com/pstysz/repentitor/issues/224)
* **tools:** run the pipeline spike on the real notes ([#251](https://github.com/pstysz/repentitor/issues/251)) ([a2fb753](https://github.com/pstysz/repentitor/commit/a2fb75353d3af14c9b203c1f3c1843fc7d59a8d7)), closes [#186](https://github.com/pstysz/repentitor/issues/186)


### Bug Fixes

* **ci:** skip the review channel for dependabot branches ([#245](https://github.com/pstysz/repentitor/issues/245)) ([0f13a58](https://github.com/pstysz/repentitor/commit/0f13a581d44f1399de48532a2d32b1a0ac76de4c)), closes [#244](https://github.com/pstysz/repentitor/issues/244)
* **core:** fit the lesson schema to structured outputs ([#257](https://github.com/pstysz/repentitor/issues/257)) ([0e17df0](https://github.com/pstysz/repentitor/commit/0e17df033f8164cda4e263af1356837cba2d816e)), closes [#248](https://github.com/pstysz/repentitor/issues/248)
* keep the check passing under parallel load ([#277](https://github.com/pstysz/repentitor/issues/277)) ([7072bd5](https://github.com/pstysz/repentitor/commit/7072bd5b9def89b924935608fe1b6998fe17b8eb)), closes [#276](https://github.com/pstysz/repentitor/issues/276)
* **tools:** let the lesson prompt correct the tutor ([#270](https://github.com/pstysz/repentitor/issues/270)) ([54bc25e](https://github.com/pstysz/repentitor/commit/54bc25ead822a5c9aa6bcb3ae6b5ca02a7ef6c58)), closes [#269](https://github.com/pstysz/repentitor/issues/269)
* **tools:** revise the lesson prompt from the spike findings ([#267](https://github.com/pstysz/repentitor/issues/267)) ([a74e339](https://github.com/pstysz/repentitor/commit/a74e339e1bdf3254416ebb5f2271caff460a699d)), closes [#250](https://github.com/pstysz/repentitor/issues/250)

## 0.1.0 (2026-11-19)


### Features

* **app:** add the placeholder shell and the Hosting config ([#212](https://github.com/pstysz/repentitor/issues/212)) ([b2afe92](https://github.com/pstysz/repentitor/commit/b2afe92bc18cb6fe5fe20de43a1f1a4dd57b3c65)), closes [#191](https://github.com/pstysz/repentitor/issues/191)
* **core:** add a review log replay ([#162](https://github.com/pstysz/repentitor/issues/162)) ([92c0ae5](https://github.com/pstysz/repentitor/commit/92c0ae5c8b91f90b0c31203ab25b0eb4e332e9cc)), closes [#112](https://github.com/pstysz/repentitor/issues/112)
* **core:** add an entry key module and an id pattern ([#103](https://github.com/pstysz/repentitor/issues/103)) ([6ce1e7b](https://github.com/pstysz/repentitor/commit/6ce1e7bc6744c3865bc9cb9c991702735154b53e)), closes [#73](https://github.com/pstysz/repentitor/issues/73)
* **core:** add day stats, the session mix and the progress merge ([#50](https://github.com/pstysz/repentitor/issues/50)) ([65906ee](https://github.com/pstysz/repentitor/commit/65906eee6853c31d872bd35428dcacde588158a1)), closes [#44](https://github.com/pstysz/repentitor/issues/44) [#9](https://github.com/pstysz/repentitor/issues/9)
* **core:** add the doc flatten ([#204](https://github.com/pstysz/repentitor/issues/204)) ([e51b525](https://github.com/pstysz/repentitor/commit/e51b525c1dd499923b89bb01f335d0ebb9619ed7)), closes [#176](https://github.com/pstysz/repentitor/issues/176)
* **core:** add the document schemas and paths ([#149](https://github.com/pstysz/repentitor/issues/149)) ([6b3bf90](https://github.com/pstysz/repentitor/commit/6b3bf90a057b7b231cf97515d479dcbd74d1de4c)), closes [#127](https://github.com/pstysz/repentitor/issues/127)
* **core:** add the FSRS scheduler, legacy mapping and answer checking ([#47](https://github.com/pstysz/repentitor/issues/47)) ([4eb7485](https://github.com/pstysz/repentitor/commit/4eb748592b4f9205ce463416253ada46f5248dce)), closes [#42](https://github.com/pstysz/repentitor/issues/42)
* **core:** add the lesson split, hash, schema and crossword builder ([#51](https://github.com/pstysz/repentitor/issues/51)) ([345ac14](https://github.com/pstysz/repentitor/commit/345ac1420334b65184faf0f3c2041bb0f56ff409)), closes [#45](https://github.com/pstysz/repentitor/issues/45)
* **core:** convert the lesson schema for structured outputs ([#206](https://github.com/pstysz/repentitor/issues/206)) ([4ddf026](https://github.com/pstysz/repentitor/commit/4ddf0260a9a415e939b90f6d80746d9f0f8e6b26)), closes [#177](https://github.com/pstysz/repentitor/issues/177)
* **core:** own the stored entry state ([#106](https://github.com/pstysz/repentitor/issues/106)) ([57134c9](https://github.com/pstysz/repentitor/commit/57134c922bc489c805151c94b657a8f92d27732a)), closes [#74](https://github.com/pstysz/repentitor/issues/74)
* **core:** settle lesson schema version 1 ([#109](https://github.com/pstysz/repentitor/issues/109)) ([69dd626](https://github.com/pstysz/repentitor/commit/69dd6263364b9c00d7f5d994bdb92290a2fc7d35)), closes [#75](https://github.com/pstysz/repentitor/issues/75)
* **rules:** add rules for function-only content and the admin claim ([#160](https://github.com/pstysz/repentitor/issues/160)) ([225bbb4](https://github.com/pstysz/repentitor/commit/225bbb4dec3ad5f79c9a7088d226b9b4edfa1aa3)), closes [#130](https://github.com/pstysz/repentitor/issues/130)
* **rules:** add rules for learner-owned documents ([#154](https://github.com/pstysz/repentitor/issues/154)) ([d3b838f](https://github.com/pstysz/repentitor/commit/d3b838f20602a217eff0d21e977cb34fc58de846)), closes [#128](https://github.com/pstysz/repentitor/issues/128)
* **rules:** add rules for onboarding and report counters ([#158](https://github.com/pstysz/repentitor/issues/158)) ([2d7193a](https://github.com/pstysz/repentitor/commit/2d7193aa9b40070a213a1ec7b90307f575eb0799)), closes [#129](https://github.com/pstysz/repentitor/issues/129)
* **rules:** generate firestore.rules from core schemas ([#156](https://github.com/pstysz/repentitor/issues/156)) ([22ffcfb](https://github.com/pstysz/repentitor/commit/22ffcfb70453411c1771b5d93220102f781380a4)), closes [#152](https://github.com/pstysz/repentitor/issues/152)
* **tools:** add a verify mode to the legacy import ([#157](https://github.com/pstysz/repentitor/issues/157)) ([03a0680](https://github.com/pstysz/repentitor/commit/03a0680a0f9528ac8bf9aef81255f4bc1e850b83)), closes [#111](https://github.com/pstysz/repentitor/issues/111)
* **tools:** add the legacy import with a dry run ([#155](https://github.com/pstysz/repentitor/issues/155)) ([88de6f8](https://github.com/pstysz/repentitor/commit/88de6f82264b18e94619ce1213995380bf0a5eea)), closes [#131](https://github.com/pstysz/repentitor/issues/131)
* **tools:** add the spike batch run and production cost shapes ([#207](https://github.com/pstysz/repentitor/issues/207)) ([08f3792](https://github.com/pstysz/repentitor/commit/08f3792293118d54636f1fdf28b65ae6bc8ece63)), closes [#185](https://github.com/pstysz/repentitor/issues/185)
* **tools:** add the spike inactive learner estimate ([#209](https://github.com/pstysz/repentitor/issues/209)) ([016e4a4](https://github.com/pstysz/repentitor/commit/016e4a40a48c030e63039d4b7e4a7ae0931ad535)), closes [#184](https://github.com/pstysz/repentitor/issues/184)
* **tools:** add the spike lesson prompt and request builder ([#205](https://github.com/pstysz/repentitor/issues/205)) ([93702bd](https://github.com/pstysz/repentitor/commit/93702bd175feb99285cf0fa751dd5b703655b2c5)), closes [#182](https://github.com/pstysz/repentitor/issues/182)
* **tools:** add the spike model client ([#201](https://github.com/pstysz/repentitor/issues/201)) ([6cb8ba8](https://github.com/pstysz/repentitor/commit/6cb8ba8c0a371e5a5e2351566725795c3668b69d)), closes [#179](https://github.com/pstysz/repentitor/issues/179)
* **tools:** add the spike price reader and cost ledger ([#202](https://github.com/pstysz/repentitor/issues/202)) ([d7ddebb](https://github.com/pstysz/repentitor/commit/d7ddebbec51d7b7ce1d0913673051d3da26f2384)), closes [#178](https://github.com/pstysz/repentitor/issues/178)
* **tools:** add the spike quality counts and judge ([#210](https://github.com/pstysz/repentitor/issues/210)) ([b56c1c8](https://github.com/pstysz/repentitor/commit/b56c1c87ce1b332f8b59185132622c155a2d0aa4)), closes [#183](https://github.com/pstysz/repentitor/issues/183)
* **tools:** classify failed spike responses ([#203](https://github.com/pstysz/repentitor/issues/203)) ([804a014](https://github.com/pstysz/repentitor/commit/804a0149340ce94fb7a3c0c252b8a7aa2f9ade1f)), closes [#180](https://github.com/pstysz/repentitor/issues/180)


### Bug Fixes

* guard agent shell commands and harness files against hook bypasses ([#43](https://github.com/pstysz/repentitor/issues/43)) ([b5858f5](https://github.com/pstysz/repentitor/commit/b5858f54e3166df8d37e18c1d7e597422829887a)), closes [#8](https://github.com/pstysz/repentitor/issues/8) [#10](https://github.com/pstysz/repentitor/issues/10) [#12](https://github.com/pstysz/repentitor/issues/12)
* **hooks:** close the guard gaps found after [#43](https://github.com/pstysz/repentitor/issues/43) ([#53](https://github.com/pstysz/repentitor/issues/53)) ([d1c64d2](https://github.com/pstysz/repentitor/commit/d1c64d28e933b4cbd837d2433fb3c8654d03fb0f)), closes [#46](https://github.com/pstysz/repentitor/issues/46)
* **hooks:** guard the moved legacy app path ([#148](https://github.com/pstysz/repentitor/issues/148)) ([8b01318](https://github.com/pstysz/repentitor/commit/8b01318ba2e3c063e2d15f53fc088796d5bc823c)), closes [#144](https://github.com/pstysz/repentitor/issues/144)
* **hooks:** replace the name-matching shell guard with a deny-only guard ([#85](https://github.com/pstysz/repentitor/issues/85)) ([0c13f50](https://github.com/pstysz/repentitor/commit/0c13f502b83d73c29b95c4e0ebc55b8200a403b2)), closes [#56](https://github.com/pstysz/repentitor/issues/56)
* **hooks:** run the full check on push instead of on every commit ([#89](https://github.com/pstysz/repentitor/issues/89)) ([2cb9b76](https://github.com/pstysz/repentitor/commit/2cb9b7669e34cc45044ac496af2c1c6942757d3a)), closes [#58](https://github.com/pstysz/repentitor/issues/58)
* **hooks:** show every open stage with work at session start ([#105](https://github.com/pstysz/repentitor/issues/105)) ([29efd3f](https://github.com/pstysz/repentitor/commit/29efd3f854644eb7ef71031ba9ed2dc6560baa94)), closes [#102](https://github.com/pstysz/repentitor/issues/102)
* scan the whole commit message file in commit-msg ([#22](https://github.com/pstysz/repentitor/issues/22)) ([d71b5f5](https://github.com/pstysz/repentitor/commit/d71b5f5af34220b3caea430b4142d77bbe389663)), closes [#21](https://github.com/pstysz/repentitor/issues/21)
