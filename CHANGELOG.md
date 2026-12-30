# Changelog

## [0.14.3](https://github.com/pstysz/repentitor/compare/v0.14.2...v0.14.3) (2026-12-29)


### Bug Fixes

* **functions:** book the reserved cost of a batch at account deletion ([#1294](https://github.com/pstysz/repentitor/issues/1294)) ([260edac](https://github.com/pstysz/repentitor/commit/260edac1f8b30967cde5e6d36d14a1b26a6851f5)), refs [#1264](https://github.com/pstysz/repentitor/issues/1264)
* **functions:** finish an account deletion in the second pass ([#1291](https://github.com/pstysz/repentitor/issues/1291)) ([f281505](https://github.com/pstysz/repentitor/commit/f281505968682338920014845b89d1067bbf9eb7)), refs [#1264](https://github.com/pstysz/repentitor/issues/1264)
* **functions:** rate limit the doc callables and check the link run ([#1286](https://github.com/pstysz/repentitor/issues/1286)) ([e3e9008](https://github.com/pstysz/repentitor/commit/e3e9008f4fb888c724295e692c46ba22ac654630)), refs [#1271](https://github.com/pstysz/repentitor/issues/1271)
* **functions:** rate limit the self-service account deletion ([#1293](https://github.com/pstysz/repentitor/issues/1293)) ([e2bf288](https://github.com/pstysz/repentitor/commit/e2bf28864348bcfa0f28d7a31e82f7a137949d6a)), refs [#1264](https://github.com/pstysz/repentitor/issues/1264)
* **rules:** check a stats month and page the daily sum ([#1282](https://github.com/pstysz/repentitor/issues/1282)) ([5dda673](https://github.com/pstysz/repentitor/commit/5dda67315e10838c990422b1be10b9f08ebe6053)), refs [#1271](https://github.com/pstysz/repentitor/issues/1271)

## [0.14.2](https://github.com/pstysz/repentitor/compare/v0.14.1...v0.14.2) (2026-12-29)


### Bug Fixes

* **app:** add response headers and a page content policy ([#1275](https://github.com/pstysz/repentitor/issues/1275)) ([818c76f](https://github.com/pstysz/repentitor/commit/818c76faff9caf89df630746901a81c3b68c8da0)), refs [#1272](https://github.com/pstysz/repentitor/issues/1272)
* enqueue the second pass from the deletion trigger ([#1280](https://github.com/pstysz/repentitor/issues/1280)) ([37f6962](https://github.com/pstysz/repentitor/commit/37f69620ee394d226595603914c99048daf0f2d5)), refs [#1264](https://github.com/pstysz/repentitor/issues/1264)
* **functions:** settle an ended batch when a sync run exits early ([#1278](https://github.com/pstysz/repentitor/issues/1278)) ([8d54831](https://github.com/pstysz/repentitor/commit/8d54831ae1a8a702982495c9e90fcb1828ca2f99)), refs [#1271](https://github.com/pstysz/repentitor/issues/1271)

## [0.14.1](https://github.com/pstysz/repentitor/compare/v0.14.0...v0.14.1) (2026-12-23)


### Bug Fixes

* **app:** announce admin failure and empty lines ([#1171](https://github.com/pstysz/repentitor/issues/1171)) ([0efac50](https://github.com/pstysz/repentitor/commit/0efac50c4f95ced1540aa3408f2f8caef187dfd0)), refs [#1151](https://github.com/pstysz/repentitor/issues/1151)
* **app:** announce loading of a busy show older ([#1254](https://github.com/pstysz/repentitor/issues/1254)) ([003735e](https://github.com/pstysz/repentitor/commit/003735e5e81590bbea09c5e58171d76170a3772f)), refs [#1233](https://github.com/pstysz/repentitor/issues/1233)
* **app:** announce older-read lines on Back to the report queue ([#1205](https://github.com/pstysz/repentitor/issues/1205)) ([668cfd7](https://github.com/pstysz/repentitor/commit/668cfd74cec58e1e375b459429086118cad44271)), refs [#1168](https://github.com/pstysz/repentitor/issues/1168)
* **app:** announce one loading line per admin view ([#1237](https://github.com/pstysz/repentitor/issues/1237)) ([592cc5a](https://github.com/pstysz/repentitor/commit/592cc5adb7dba7047180fd693082978a56b88805)), refs [#1198](https://github.com/pstysz/repentitor/issues/1198)
* **app:** announce the letter hints to a screen reader ([#1246](https://github.com/pstysz/repentitor/issues/1246)) ([92e0ae9](https://github.com/pstysz/repentitor/commit/92e0ae91e292eb7d7d9855f23313c622f522b13f)), refs [#1207](https://github.com/pstysz/repentitor/issues/1207)
* **app:** announce the loading line ([#1199](https://github.com/pstysz/repentitor/issues/1199)) ([8cab6bc](https://github.com/pstysz/repentitor/commit/8cab6bc7a1536bf85a142539ecb60794f9add42a)), refs [#1165](https://github.com/pstysz/repentitor/issues/1165)
* **app:** announce the loading line once at app start ([#1229](https://github.com/pstysz/repentitor/issues/1229)) ([dec1f9b](https://github.com/pstysz/repentitor/commit/dec1f9b395f01855f3392e2569b0f4ce22f8d918)), refs [#1200](https://github.com/pstysz/repentitor/issues/1200)
* **app:** delay the partial failure line for screen readers ([#1213](https://github.com/pstysz/repentitor/issues/1213)) ([50b1c29](https://github.com/pstysz/repentitor/commit/50b1c29b1547a95487e73cd72005a8a5ac237fb0)), refs [#1166](https://github.com/pstysz/repentitor/issues/1166)
* **app:** detect the keyboard when iOS pans the page ([#1255](https://github.com/pstysz/repentitor/issues/1255)) ([4cd7788](https://github.com/pstysz/repentitor/commit/4cd7788d719b6128cd41176b15654f7db7e2fcbf)), refs [#1239](https://github.com/pstysz/repentitor/issues/1239)
* **app:** fill the gaps of the admin report view ([#1225](https://github.com/pstysz/repentitor/issues/1225)) ([b82f2a4](https://github.com/pstysz/repentitor/commit/b82f2a4547c96318b675d9cf56e07be0a6fef8e5)), refs [#1188](https://github.com/pstysz/repentitor/issues/1188)
* **app:** give a failed older audit page its own message ([#1191](https://github.com/pstysz/repentitor/issues/1191)) ([0fd1b71](https://github.com/pstysz/repentitor/commit/0fd1b71bf7259cff96c831154906cfa98c1003b1)), refs [#1150](https://github.com/pstysz/repentitor/issues/1150)
* **app:** give the primary button a boundary in forced colors ([#1236](https://github.com/pstysz/repentitor/issues/1236)) ([481cb2b](https://github.com/pstysz/repentitor/commit/481cb2bb097d2786ef37f7d4a8e842ead44ff3b2)), refs [#1209](https://github.com/pstysz/repentitor/issues/1209)
* **app:** keep a busy text button at full strength ([#1234](https://github.com/pstysz/repentitor/issues/1234)) ([14b00cf](https://github.com/pstysz/repentitor/commit/14b00cfc78114760b1e89c4abb8c8a2e521f0eec)), refs [#1208](https://github.com/pstysz/repentitor/issues/1208)
* **app:** keep a way back after a failed admin read ([#1214](https://github.com/pstysz/repentitor/issues/1214)) ([753fd6d](https://github.com/pstysz/repentitor/commit/753fd6d98a3b37f28bba24e32d82a8be9f9c038b)), refs [#1169](https://github.com/pstysz/repentitor/issues/1169)
* **app:** keep account and report status containers mounted ([#1183](https://github.com/pstysz/repentitor/issues/1183)) ([efe1107](https://github.com/pstysz/repentitor/commit/efe11073e0c377c75fe2381d341a1738accb083b)), refs [#1170](https://github.com/pstysz/repentitor/issues/1170)
* **app:** keep dialog fields in view above the keyboard ([#1261](https://github.com/pstysz/repentitor/issues/1261)) ([b560eb7](https://github.com/pstysz/repentitor/commit/b560eb733b3c6d04e829b262bcb06cd6f1a115b1)), refs [#1241](https://github.com/pstysz/repentitor/issues/1241)
* **app:** keep flushed counters in the emitted stats ([#1250](https://github.com/pstysz/repentitor/issues/1250)) ([7254c6d](https://github.com/pstysz/repentitor/commit/7254c6da11712d54a073d210b3b18360394a0221)), refs [#1221](https://github.com/pstysz/repentitor/issues/1221)
* **app:** keep focus after an account is deleted ([#1244](https://github.com/pstysz/repentitor/issues/1244)) ([326abd0](https://github.com/pstysz/repentitor/commit/326abd04850fc145d6272a3e2e16e5807735d292)), refs [#1212](https://github.com/pstysz/repentitor/issues/1212)
* **app:** keep focus after record or reject in the report queue ([#1224](https://github.com/pstysz/repentitor/issues/1224)) ([5eabd30](https://github.com/pstysz/repentitor/commit/5eabd304bc03f91175460ff87783651e65ae7a5d)), refs [#1187](https://github.com/pstysz/repentitor/issues/1187)
* **app:** keep focus and single press on the remaining buttons ([#1211](https://github.com/pstysz/repentitor/issues/1211)) ([c60b76b](https://github.com/pstysz/repentitor/commit/c60b76bf6182cd08cc7ad3be353aed6ad43e11c2)), refs [#1155](https://github.com/pstysz/repentitor/issues/1155)
* **app:** keep focus on Retry in the Health view ([#1227](https://github.com/pstysz/repentitor/issues/1227)) ([fa17373](https://github.com/pstysz/repentitor/commit/fa17373b4c6063f9fa6bfe0d7e82021a5185156b)), refs [#1204](https://github.com/pstysz/repentitor/issues/1204)
* **app:** keep the day counters in a lesson refresh ([#1220](https://github.com/pstysz/repentitor/issues/1220)) ([d43629c](https://github.com/pstysz/repentitor/commit/d43629cd88e0ed6d9ef28c2c41b7f57ac0c8a759)), refs [#1173](https://github.com/pstysz/repentitor/issues/1173)
* **app:** let a tall dialog scroll on a small screen ([#1230](https://github.com/pstysz/repentitor/issues/1230)) ([2472974](https://github.com/pstysz/repentitor/commit/247297498b30c6bc65d591155b0f4bb35cb7d7d1)), refs [#1203](https://github.com/pstysz/repentitor/issues/1203) [#1235](https://github.com/pstysz/repentitor/issues/1235)
* **app:** name the learner's native language at the reject note ([#1222](https://github.com/pstysz/repentitor/issues/1222)) ([eebf7d3](https://github.com/pstysz/repentitor/commit/eebf7d304a2f944430c8689e66211080b979108b)), refs [#1185](https://github.com/pstysz/repentitor/issues/1185)
* **app:** say why Save is off in the profile ([#1256](https://github.com/pstysz/repentitor/issues/1256)) ([3e1bb4b](https://github.com/pstysz/repentitor/commit/3e1bb4b9f668b228fcd676d7fcd2ab1f8383ab76)), refs [#1238](https://github.com/pstysz/repentitor/issues/1238)
* **app:** say why Start and Accept are off ([#1240](https://github.com/pstysz/repentitor/issues/1240)) ([0534ed3](https://github.com/pstysz/repentitor/commit/0534ed37a2ed7b6cf7cf3fb8f976c98b19cf7bd0)), refs [#1210](https://github.com/pstysz/repentitor/issues/1210)
* **app:** set the language of report text in the admin panel ([#1190](https://github.com/pstysz/repentitor/issues/1190)) ([2c5502a](https://github.com/pstysz/repentitor/commit/2c5502ac2fac070c2372b85844ad9f552735db41)), refs [#1167](https://github.com/pstysz/repentitor/issues/1167)
* **app:** set the text direction of native language text ([#1223](https://github.com/pstysz/repentitor/issues/1223)) ([305cff8](https://github.com/pstysz/repentitor/commit/305cff85f8effdcdb90443dd0ecad44bb16f1599)), refs [#1186](https://github.com/pstysz/repentitor/issues/1186)
* **app:** show a spinner on a busy retry of the issue text ([#1251](https://github.com/pstysz/repentitor/issues/1251)) ([d488970](https://github.com/pstysz/repentitor/commit/d488970c384f6ec13816fc0651ac5961f93c2f87)), refs [#1232](https://github.com/pstysz/repentitor/issues/1232)
* **app:** show the busy spinner in forced colors ([#1226](https://github.com/pstysz/repentitor/issues/1226)) ([6511d25](https://github.com/pstysz/repentitor/commit/6511d255cc3b6badf66f6e712a82248f0dc3b6bc)), refs [#1202](https://github.com/pstysz/repentitor/issues/1202)
* **core:** accept the missing common contractions ([#1215](https://github.com/pstysz/repentitor/issues/1215)) ([524cee7](https://github.com/pstysz/repentitor/commit/524cee7fd5af5cfe3a12922ba240b7e21b1db7f4)), refs [#1172](https://github.com/pstysz/repentitor/issues/1172)
* **core:** export a spaced lesson tag as one anki tag ([#1216](https://github.com/pstysz/repentitor/issues/1216)) ([673c96d](https://github.com/pstysz/repentitor/commit/673c96d762df7215d41d1ba17fe29339cf61b23e)), refs [#1175](https://github.com/pstysz/repentitor/issues/1175)
* **functions:** allow a retry after a failed refresh queue call ([#1217](https://github.com/pstysz/repentitor/issues/1217)) ([856c8a5](https://github.com/pstysz/repentitor/commit/856c8a5248a8f95c521edbc12a8b2fff5a674c04)), refs [#1174](https://github.com/pstysz/repentitor/issues/1174)
* **functions:** log a failed removal of the refresh mark ([#1242](https://github.com/pstysz/repentitor/issues/1242)) ([0c92c84](https://github.com/pstysz/repentitor/commit/0c92c847acc88ba067a57b78e1d0ea4cb8ad43ef)), refs [#1218](https://github.com/pstysz/repentitor/issues/1218)

## [0.14.0](https://github.com/pstysz/repentitor/compare/v0.13.1...v0.14.0) (2026-12-22)


### Features

* **functions:** file the GitHub issue of a needs-code report ([#1116](https://github.com/pstysz/repentitor/issues/1116)) ([436151c](https://github.com/pstysz/repentitor/commit/436151c4e378c835dcf4d4fc4308eb382bf149a2)), closes [#1093](https://github.com/pstysz/repentitor/issues/1093)
* mark a report fixed when the release with its fix deploys ([#1132](https://github.com/pstysz/repentitor/issues/1132)) ([0770223](https://github.com/pstysz/repentitor/commit/0770223a453634a8df52384ba8351e256da9ca10)), closes [#1094](https://github.com/pstysz/repentitor/issues/1094)


### Bug Fixes

* **app:** keep admin status containers mounted ([#1164](https://github.com/pstysz/repentitor/issues/1164)) ([dfc3723](https://github.com/pstysz/repentitor/commit/dfc37233c8797a199b678818df668dad69573183)), closes [#1163](https://github.com/pstysz/repentitor/issues/1163)
* **app:** keep focus after an empty last audit log page ([#1153](https://github.com/pstysz/repentitor/issues/1153)) ([284050f](https://github.com/pstysz/repentitor/commit/284050f9e219086f99e89d09442d3fa24be0ddf6)), closes [#1144](https://github.com/pstysz/repentitor/issues/1144)
* **app:** keep focus on buttons that turn off on their own press ([#1160](https://github.com/pstysz/repentitor/issues/1160)) ([0c80505](https://github.com/pstysz/repentitor/commit/0c805056e732f3a29f59be46c1b76631356d4f42)), closes [#1145](https://github.com/pstysz/repentitor/issues/1145)
* **app:** remove the extra space below the tab labels ([#1139](https://github.com/pstysz/repentitor/issues/1139)) ([3d66691](https://github.com/pstysz/repentitor/commit/3d6669198b104e02ca96ad823290dab68f162369)), closes [#798](https://github.com/pstysz/repentitor/issues/798)
* **app:** reread progress when the page becomes visible ([#1106](https://github.com/pstysz/repentitor/issues/1106)) ([ad15ffc](https://github.com/pstysz/repentitor/commit/ad15ffc920537f03c6828b91a48f403dfbceaef8)), closes [#1100](https://github.com/pstysz/repentitor/issues/1100)
* **app:** reveal the action row above the keyboard on a phone ([#1097](https://github.com/pstysz/repentitor/issues/1097)) ([36787ac](https://github.com/pstysz/repentitor/commit/36787ac45c3c518d29aa3db1ebe8dbf218876f50)), closes [#910](https://github.com/pstysz/repentitor/issues/910)
* **functions:** advance a reminder with an unreadable time zone ([#1109](https://github.com/pstysz/repentitor/issues/1109)) ([757bc61](https://github.com/pstysz/repentitor/commit/757bc6109328cbea418628e196c421eee2e12932)), closes [#1104](https://github.com/pstysz/repentitor/issues/1104)
* **functions:** clear the actor uid of a deleted account in auditLog ([#1105](https://github.com/pstysz/repentitor/issues/1105)) ([7eeebe8](https://github.com/pstysz/repentitor/commit/7eeebe8e60c1790dd031c38cd5b5f37cab90e50e)), closes [#1102](https://github.com/pstysz/repentitor/issues/1102)
* **functions:** file no code issue for a failed report patch ([#1146](https://github.com/pstysz/repentitor/issues/1146)) ([83f44fb](https://github.com/pstysz/repentitor/commit/83f44fba3f03ddc275b63d40900f3aa1bc89af60)), closes [#1120](https://github.com/pstysz/repentitor/issues/1120)
* **functions:** keep a grant stored during a sync run ([#1107](https://github.com/pstysz/repentitor/issues/1107)) ([d91e658](https://github.com/pstysz/repentitor/commit/d91e658a411c6e531574286c6d13d4c9cfb85045)), closes [#1101](https://github.com/pstysz/repentitor/issues/1101)
* **functions:** reject a report whose patch fails ([#1157](https://github.com/pstysz/repentitor/issues/1157)) ([4f8616f](https://github.com/pstysz/repentitor/commit/4f8616f0b58ac1204f821943893bf6419b9fa449)), closes [#1147](https://github.com/pstysz/repentitor/issues/1147)
* **functions:** release the batch reservation after the unlink commits ([#1108](https://github.com/pstysz/repentitor/issues/1108)) ([e7aaec7](https://github.com/pstysz/repentitor/commit/e7aaec7988297e774881b784b9acae7666eafcca)), closes [#1103](https://github.com/pstysz/repentitor/issues/1103)
* keep focus on Show older while an older page loads ([#1154](https://github.com/pstysz/repentitor/issues/1154)) ([a1553da](https://github.com/pstysz/repentitor/commit/a1553da5a57f759f134129e3176aecf3667d22ac)), closes [#1136](https://github.com/pstysz/repentitor/issues/1136)
* keep focus when an older report page adds no row ([#1137](https://github.com/pstysz/repentitor/issues/1137)) ([784b9c9](https://github.com/pstysz/repentitor/commit/784b9c9aa2ed0d7642cb0dbcdbda0db65ad57cd3)), closes [#1130](https://github.com/pstysz/repentitor/issues/1130)
* read the report retry and the admin queue in pages ([#1128](https://github.com/pstysz/repentitor/issues/1128)) ([cf35c8b](https://github.com/pstysz/repentitor/commit/cf35c8b7e2f8d7890a5a7c838b4e7199a6f69b36)), closes [#1121](https://github.com/pstysz/repentitor/issues/1121)

## [0.13.1](https://github.com/pstysz/repentitor/compare/v0.13.0...v0.13.1) (2026-12-21)


### Bug Fixes

* **app:** keep the summary session line readable for long sessions ([#1086](https://github.com/pstysz/repentitor/issues/1086)) ([61ef7ba](https://github.com/pstysz/repentitor/commit/61ef7bad76e6068aa0394f00f0284f5a073a9860)), closes [#1067](https://github.com/pstysz/repentitor/issues/1067)
* **app:** keep the top band above the session line ([#1073](https://github.com/pstysz/repentitor/issues/1073)) ([aaa773d](https://github.com/pstysz/repentitor/commit/aaa773d4f5692591441b41f9dd4856b8774a52a5)), closes [#1066](https://github.com/pstysz/repentitor/issues/1066)
* **app:** offer Ask after a failed translate check ([#1089](https://github.com/pstysz/repentitor/issues/1089)) ([2607c4d](https://github.com/pstysz/repentitor/commit/2607c4dc1001f1bf048064df60db60ec82480aeb)), closes [#1058](https://github.com/pstysz/repentitor/issues/1058)
* **app:** offer remove after an answer in More ([#1087](https://github.com/pstysz/repentitor/issues/1087)) ([a889c20](https://github.com/pstysz/repentitor/commit/a889c204b43cad4ee35f007893f50417ba1d754d)), closes [#1057](https://github.com/pstysz/repentitor/issues/1057)
* **app:** show one gap segment per answer word ([#1061](https://github.com/pstysz/repentitor/issues/1061)) ([c6c0006](https://github.com/pstysz/repentitor/commit/c6c000659f8d7fac16567c6bc3db6d9a8581cb18)), closes [#1054](https://github.com/pstysz/repentitor/issues/1054)
* **app:** time out the session toast and give it its own space ([#1084](https://github.com/pstysz/repentitor/issues/1084)) ([00b938d](https://github.com/pstysz/repentitor/commit/00b938dc06dc866361b1240d06bf575ca2305977)), closes [#1065](https://github.com/pstysz/repentitor/issues/1065)
* **core:** accept a zero answer in a gap ([#1078](https://github.com/pstysz/repentitor/issues/1078)) ([4867f07](https://github.com/pstysz/repentitor/commit/4867f07d9e5addaae35ac4a345fab196abdb0c92)), closes [#1056](https://github.com/pstysz/repentitor/issues/1056)
* **pipeline:** keep item notes to what the card shows ([#1055](https://github.com/pstysz/repentitor/issues/1055)) ([#1072](https://github.com/pstysz/repentitor/issues/1072)) ([220ca9d](https://github.com/pstysz/repentitor/commit/220ca9da7742344485e18a86287535643c4194a6))
* **pipeline:** keep the zero answer in alt in generated lessons ([#1088](https://github.com/pstysz/repentitor/issues/1088)) ([e2c377f](https://github.com/pstysz/repentitor/commit/e2c377f25caca790636075c9c7a83acd3460758f)), closes [#1076](https://github.com/pstysz/repentitor/issues/1076)

## [0.13.0](https://github.com/pstysz/repentitor/compare/v0.12.0...v0.13.0) (2026-12-18)


### Features

* **app:** merge the linked Docs into one section ([#1036](https://github.com/pstysz/repentitor/issues/1036)) ([3023c95](https://github.com/pstysz/repentitor/commit/3023c95b202fe21c1614fc4dd9ec2253c9afa3b2)), closes [#970](https://github.com/pstysz/repentitor/issues/970)
* **app:** show loading as a thin line indicator ([#950](https://github.com/pstysz/repentitor/issues/950)) ([#1031](https://github.com/pstysz/repentitor/issues/1031)) ([bf2e138](https://github.com/pstysz/repentitor/commit/bf2e1380a0ccb8e0fe11b7d9dea6881bc16bd0fc))
* **app:** show the app version in Profile ([#1020](https://github.com/pstysz/repentitor/issues/1020)) ([2fb55e1](https://github.com/pstysz/repentitor/commit/2fb55e160d5ed1660e93b8854bcc8e52e2071f13)), closes [#817](https://github.com/pstysz/repentitor/issues/817)
* **app:** tell the learner when a Doc is already linked ([#1035](https://github.com/pstysz/repentitor/issues/1035)) ([e0d8062](https://github.com/pstysz/repentitor/commit/e0d8062a1ae3a57305d766d8c958f0db7420ae6f)), closes [#972](https://github.com/pstysz/repentitor/issues/972)


### Bug Fixes

* **app:** limit the interests input to the core caps ([#1039](https://github.com/pstysz/repentitor/issues/1039)) ([02d1616](https://github.com/pstysz/repentitor/commit/02d16169e739fb90e42af6adf9a54f27bf795f5d)), closes [#1023](https://github.com/pstysz/repentitor/issues/1023)
* **app:** make the selected segment distinct in the dark theme ([#811](https://github.com/pstysz/repentitor/issues/811)) ([#1017](https://github.com/pstysz/repentitor/issues/1017)) ([fb59e50](https://github.com/pstysz/repentitor/commit/fb59e505d7f9007039d89f198ccad958f89abb7e))
* **app:** show the blocked message after a forced sign-out ([#1030](https://github.com/pstysz/repentitor/issues/1030)) ([38b4e00](https://github.com/pstysz/repentitor/commit/38b4e006a7bc070aa04ab297bc88beabb3541d77)), closes [#967](https://github.com/pstysz/repentitor/issues/967)
* **app:** show the blocked message at a cold start ([#1045](https://github.com/pstysz/repentitor/issues/1045)) ([296321b](https://github.com/pstysz/repentitor/commit/296321b6097aec48c1f7578ab297b51031948818)), closes [#1029](https://github.com/pstysz/repentitor/issues/1029)
* **app:** start every dialog scrim below the status bar strip ([#1042](https://github.com/pstysz/repentitor/issues/1042)) ([2b1ad93](https://github.com/pstysz/repentitor/commit/2b1ad93efbd153e5daee305ecfc373961c04aea2)), closes [#1008](https://github.com/pstysz/repentitor/issues/1008)
* **functions:** define readConfig once ([#885](https://github.com/pstysz/repentitor/issues/885)) ([#1025](https://github.com/pstysz/repentitor/issues/1025)) ([880b8bc](https://github.com/pstysz/repentitor/commit/880b8bc107c4971435c00694f59d9432fbf10780))
* **functions:** read the rate limits from parameters.md ([#884](https://github.com/pstysz/repentitor/issues/884)) ([#1021](https://github.com/pstysz/repentitor/issues/1021)) ([5e3a159](https://github.com/pstysz/repentitor/commit/5e3a1590cf5d489066a7a706cfe50c97457b05ae))
* **functions:** retry a failed run of the report trigger ([#1022](https://github.com/pstysz/repentitor/issues/1022)) ([820ce47](https://github.com/pstysz/repentitor/commit/820ce47c2a372078114b4c3a87de0a15d733f451)), closes [#882](https://github.com/pstysz/repentitor/issues/882)
* **functions:** store the section hash with the lesson ([#1015](https://github.com/pstysz/repentitor/issues/1015)) ([4ee79f2](https://github.com/pstysz/repentitor/commit/4ee79f275472ba6499e64e984b38653fba93b29b)), closes [#807](https://github.com/pstysz/repentitor/issues/807)
* **functions:** validate the learner profile in the report patch ([#883](https://github.com/pstysz/repentitor/issues/883)) ([#1024](https://github.com/pstysz/repentitor/issues/1024)) ([cf170f0](https://github.com/pstysz/repentitor/commit/cf170f081d0a544fa51197ed3195fa9c12d3b823))
* **pipeline:** order a top homework by its own number ([#1016](https://github.com/pstysz/repentitor/issues/1016)) ([516644b](https://github.com/pstysz/repentitor/commit/516644b6b2f19923d059cc7793e944764fded1eb)), closes [#810](https://github.com/pstysz/repentitor/issues/810)
* **pipeline:** send the stored lesson of a new section ([#809](https://github.com/pstysz/repentitor/issues/809)) ([#1019](https://github.com/pstysz/repentitor/issues/1019)) ([61afd33](https://github.com/pstysz/repentitor/commit/61afd33bff3210bb36891b430f2fa2ac9fddb3ad))
* **pipeline:** set the request path of a Doc link run ([#808](https://github.com/pstysz/repentitor/issues/808)) ([#1013](https://github.com/pstysz/repentitor/issues/1013)) ([4a4ccc0](https://github.com/pstysz/repentitor/commit/4a4ccc09459b55c167668936233974f2980a2ea9))

## [0.12.0](https://github.com/pstysz/repentitor/compare/v0.11.0...v0.12.0) (2026-12-16)


### Features

* delete an account with a second pass and a safety net trigger ([#987](https://github.com/pstysz/repentitor/issues/987)) ([e888dd5](https://github.com/pstysz/repentitor/commit/e888dd5ebf790640f38a9cebf2542b580acb39ea)), closes [#868](https://github.com/pstysz/repentitor/issues/868)
* **tools:** add the link day source seed ([#1000](https://github.com/pstysz/repentitor/issues/1000)) ([4a3d354](https://github.com/pstysz/repentitor/commit/4a3d354109cfe09f610b75186ea3ff5167d8d272)), closes [#993](https://github.com/pstysz/repentitor/issues/993)
* **tools:** screenshot the app on iPhone models in the iOS Simulator ([#1011](https://github.com/pstysz/repentitor/issues/1011)) ([378a785](https://github.com/pstysz/repentitor/commit/378a78528446c232548f4add235925d3ac03f75c)), closes [#799](https://github.com/pstysz/repentitor/issues/799)


### Bug Fixes

* **app:** delete the perf monitoring storage on opt-out and sign-out ([#998](https://github.com/pstysz/repentitor/issues/998)) ([608399f](https://github.com/pstysz/repentitor/commit/608399f85c2a8d77ff30d12111ee35e2011d41ff)), closes [#684](https://github.com/pstysz/repentitor/issues/684)
* **app:** keep pages and dialogs inside the iPhone safe area ([#1009](https://github.com/pstysz/repentitor/issues/1009)) ([298660e](https://github.com/pstysz/repentitor/commit/298660e67c882af7b4b34cf8630eb0ac8094c67b)), closes [#787](https://github.com/pstysz/repentitor/issues/787)
* **app:** mark the language of form fields that hold card text ([#1003](https://github.com/pstysz/repentitor/issues/1003)) ([bc12f55](https://github.com/pstysz/repentitor/commit/bc12f55e5b91d89290662d4c6505db72f01b4a1f)), closes [#782](https://github.com/pstysz/repentitor/issues/782)
* close the open Dependabot alerts ([#746](https://github.com/pstysz/repentitor/issues/746)) ([#1005](https://github.com/pstysz/repentitor/issues/1005)) ([c596d22](https://github.com/pstysz/repentitor/commit/c596d22847e640bd2e9da27cbd1b557ecf405a5b))
* count every section an issue names in the stage planning order ([#999](https://github.com/pstysz/repentitor/issues/999)) ([4c98fa8](https://github.com/pstysz/repentitor/commit/4c98fa8044aa3b22789f8a5b4dfcfe3fffd694f4)), closes [#996](https://github.com/pstysz/repentitor/issues/996)
* **functions:** free the lesson ids of a paused source after a probe ([#1010](https://github.com/pstysz/repentitor/issues/1010)) ([65d7e8a](https://github.com/pstysz/repentitor/commit/65d7e8a7a6d3094e6aef36725175e39c03ea4263)), closes [#806](https://github.com/pstysz/repentitor/issues/806)
* **pipeline:** make each sentences gap admit one target meaning ([#991](https://github.com/pstysz/repentitor/issues/991)) ([3974b9c](https://github.com/pstysz/repentitor/commit/3974b9cc278c51b5902f3c03bfe667932e4af929)), closes [#678](https://github.com/pstysz/repentitor/issues/678)
* **rules:** check the type and size of push ids in the account rules ([#1002](https://github.com/pstysz/repentitor/issues/1002)) ([578ecb5](https://github.com/pstysz/repentitor/commit/578ecb5da4ae2ee96b05b296802328ef152e37ef)), closes [#737](https://github.com/pstysz/repentitor/issues/737)

## [0.11.0](https://github.com/pstysz/repentitor/compare/v0.10.3...v0.11.0) (2026-12-15)


### Features

* add the model feature switch and the model per task class ([#978](https://github.com/pstysz/repentitor/issues/978)) ([95031b3](https://github.com/pstysz/repentitor/commit/95031b364aacce58a8ffa24947810f1fc0bf10b7)), closes [#860](https://github.com/pstysz/repentitor/issues/860)
* **app:** create sanitized issues from the admin report queue ([#961](https://github.com/pstysz/repentitor/issues/961)) ([cf1f737](https://github.com/pstysz/repentitor/commit/cf1f737a25d786fc03e553c504ba328d869b355e)), closes [#862](https://github.com/pstysz/repentitor/issues/862)
* **app:** list, block, unblock and unlink accounts in the admin panel ([#968](https://github.com/pstysz/repentitor/issues/968)) ([96b2c18](https://github.com/pstysz/repentitor/commit/96b2c1800b12523e1d1d4c81501fe097368adb76)), closes [#863](https://github.com/pstysz/repentitor/issues/863)
* **app:** show the statistics and the model cost in the admin panel ([#963](https://github.com/pstysz/repentitor/issues/963)) ([2ecb122](https://github.com/pstysz/repentitor/commit/2ecb12294d92963b5fc26af673c8d5c9c9e5912a)), closes [#866](https://github.com/pstysz/repentitor/issues/866)
* **app:** show the telemetry counters in the admin panel ([#962](https://github.com/pstysz/repentitor/issues/962)) ([61a73cf](https://github.com/pstysz/repentitor/commit/61a73cf5f4ffe6ac2026a96b680ca3d6fe5eacd3)), closes [#861](https://github.com/pstysz/repentitor/issues/861)
* count errors and API calls and show them in the Health tab ([#980](https://github.com/pstysz/repentitor/issues/980)) ([d7c80ef](https://github.com/pstysz/repentitor/commit/d7c80ef0993d673a959eb3d13adfe13e6666d5a2)), closes [#867](https://github.com/pstysz/repentitor/issues/867)
* defer first imports when the daily import pool is drained ([#955](https://github.com/pstysz/repentitor/issues/955)) ([cf1ecba](https://github.com/pstysz/repentitor/commit/cf1ecba1451fd59ecde3282a3973d884e46aab75)), closes [#855](https://github.com/pstysz/repentitor/issues/855)
* **functions:** add the registration close, account cap and switch ([#960](https://github.com/pstysz/repentitor/issues/960)) ([66e92b2](https://github.com/pstysz/repentitor/commit/66e92b2a1f39763c0ae80fa92dffdaba651f5050)), closes [#859](https://github.com/pstysz/repentitor/issues/859)
* **functions:** raise the service state from budget messages ([#977](https://github.com/pstysz/repentitor/issues/977)) ([0d544fc](https://github.com/pstysz/repentitor/commit/0d544fc148bd728fe0720f49ea23ef89b6190629)), closes [#857](https://github.com/pstysz/repentitor/issues/857)
* override the limits of one learner from the admin panel ([#969](https://github.com/pstysz/repentitor/issues/969)) ([5281391](https://github.com/pstysz/repentitor/commit/52813912d3576b71d29e2e9c7ec1713f1b9f2ffd)), closes [#864](https://github.com/pstysz/repentitor/issues/864)
* regenerate lessons after a prompt change from the admin panel ([#971](https://github.com/pstysz/repentitor/issues/971)) ([868d5b6](https://github.com/pstysz/repentitor/commit/868d5b693a85a9653ddc26f4e7e198f0aac83d0c)), closes [#865](https://github.com/pstysz/repentitor/issues/865)
* set the service state and pause the scheduled jobs in hardStop ([#965](https://github.com/pstysz/repentitor/issues/965)) ([64e9bcb](https://github.com/pstysz/repentitor/commit/64e9bcb48054211bc2209c06e1c48d747343d304)), closes [#856](https://github.com/pstysz/repentitor/issues/856)


### Bug Fixes

* **pipeline:** make the describe hint add a fact about the target word ([#974](https://github.com/pstysz/repentitor/issues/974)) ([4a37212](https://github.com/pstysz/repentitor/commit/4a37212e242364554924bc74410cfb4f83ea2cac)), closes [#919](https://github.com/pstysz/repentitor/issues/919)

## [0.10.3](https://github.com/pstysz/repentitor/compare/v0.10.2...v0.10.3) (2026-12-14)


### Bug Fixes

* **app:** compact the phone layout and fit training above the keyboard ([#943](https://github.com/pstysz/repentitor/issues/943)) ([56b321d](https://github.com/pstysz/repentitor/commit/56b321d83fc6fc3975a127f062c1b1255e12eb0c)), closes [#940](https://github.com/pstysz/repentitor/issues/940)
* **app:** end a hung home-screen sign-in and wait for App Check ([#949](https://github.com/pstysz/repentitor/issues/949)) ([#953](https://github.com/pstysz/repentitor/issues/953)) ([5519a28](https://github.com/pstysz/repentitor/commit/5519a2881c81df44e860477029bf7ff500fbc137))
* **app:** keep the phone layout below the status bar with the keyboard ([#948](https://github.com/pstysz/repentitor/issues/948)) ([4e2bcd8](https://github.com/pstysz/repentitor/commit/4e2bcd8357eddca2c22cccb95b8c837b5842072c)), closes [#947](https://github.com/pstysz/repentitor/issues/947)
* **app:** show the meaning as the cue of a gap task ([#945](https://github.com/pstysz/repentitor/issues/945)) ([e032dac](https://github.com/pstysz/repentitor/commit/e032dac50b4a3339fab021f4de4a04801c932745)), closes [#941](https://github.com/pstysz/repentitor/issues/941)

## [0.10.2](https://github.com/pstysz/repentitor/compare/v0.10.1...v0.10.2) (2026-12-11)


### Bug Fixes

* **app:** revert the keyboard inset of the training screen ([#938](https://github.com/pstysz/repentitor/issues/938)) ([bf3ea9a](https://github.com/pstysz/repentitor/commit/bf3ea9a9856361e874fb5b6a7844b6a564fc147c)), closes [#937](https://github.com/pstysz/repentitor/issues/937)

## [0.10.1](https://github.com/pstysz/repentitor/compare/v0.10.0...v0.10.1) (2026-12-11)


### Bug Fixes

* **functions:** run syncSource and its queue in europe-west1 ([#934](https://github.com/pstysz/repentitor/issues/934)) ([047bf9d](https://github.com/pstysz/repentitor/commit/047bf9dea7e16b54eaf4c3d6ac8a47cbb7431f9e)), closes [#933](https://github.com/pstysz/repentitor/issues/933)

## [0.10.0](https://github.com/pstysz/repentitor/compare/v0.9.0...v0.10.0) (2026-12-11)


### Features

* **app:** replace No more hints with an I don't know step ([#925](https://github.com/pstysz/repentitor/issues/925)) ([d616191](https://github.com/pstysz/repentitor/commit/d6161916eb31c7de6816df779ac6db54088cb991)), closes [#918](https://github.com/pstysz/repentitor/issues/918)
* **app:** show the sync status in Profile and the sync view ([#921](https://github.com/pstysz/repentitor/issues/921)) ([1f4c002](https://github.com/pstysz/repentitor/commit/1f4c0029325be5d9c8d12178ce10c70873b54f17)), closes [#774](https://github.com/pstysz/repentitor/issues/774)
* **functions:** log the sync schedule and test sync log fields ([#772](https://github.com/pstysz/repentitor/issues/772)) ([#912](https://github.com/pstysz/repentitor/issues/912)) ([25fa792](https://github.com/pstysz/repentitor/commit/25fa792c1aac762ad292cdb950cb27266144bb75))
* **functions:** pause the sync schedule of inactive learners ([#851](https://github.com/pstysz/repentitor/issues/851)) ([#924](https://github.com/pstysz/repentitor/issues/924)) ([bc7223d](https://github.com/pstysz/repentitor/commit/bc7223d03792e7637c531728bbc04d4bbaf3f659))
* **functions:** suggest the learner's level after a first import ([#913](https://github.com/pstysz/repentitor/issues/913)) ([7eb916d](https://github.com/pstysz/repentitor/commit/7eb916d37863be94dcead583a03a8e9a315854f1)), closes [#771](https://github.com/pstysz/repentitor/issues/771)
* **tools:** add the uptime check and its alert policy ([#852](https://github.com/pstysz/repentitor/issues/852)) ([#927](https://github.com/pstysz/repentitor/issues/927)) ([9dcdb75](https://github.com/pstysz/repentitor/commit/9dcdb751f4feee155eafcc299f444a7ecbaca55b))
* **tools:** email the operator on function and sync failures ([#773](https://github.com/pstysz/repentitor/issues/773)) ([#916](https://github.com/pstysz/repentitor/issues/916)) ([eba7d79](https://github.com/pstysz/repentitor/commit/eba7d793031a8138f095d6d1f908b9837468408e))


### Bug Fixes

* **app:** fit the training answer screen on a phone ([#922](https://github.com/pstysz/repentitor/issues/922)) ([37001e9](https://github.com/pstysz/repentitor/commit/37001e9a05f274ffe3b9c7333d62d027e09bf5b8)), closes [#910](https://github.com/pstysz/repentitor/issues/910)
* **core:** accept a vocab item without a context ([#917](https://github.com/pstysz/repentitor/issues/917)) ([cf753b9](https://github.com/pstysz/repentitor/commit/cf753b9fc07746e571b89c07c215439d2330d4ad)), closes [#915](https://github.com/pstysz/repentitor/issues/915)
* **tools:** drop an empty item context in the legacy import ([#907](https://github.com/pstysz/repentitor/issues/907)) ([#920](https://github.com/pstysz/repentitor/issues/920)) ([f3e8d15](https://github.com/pstysz/repentitor/commit/f3e8d15b2003cf8e8e910ed3d65fe1555759dbef))
* **tools:** rewrite imported notes that quote a past answer ([#923](https://github.com/pstysz/repentitor/issues/923)) ([742f9f9](https://github.com/pstysz/repentitor/commit/742f9f98cfc4c88cf317ea4cc1b1b5caa97b2416)), closes [#911](https://github.com/pstysz/repentitor/issues/911)

## [0.9.0](https://github.com/pstysz/repentitor/compare/v0.8.0...v0.9.0) (2026-12-10)


### Features

* **functions:** enforce App Check on every callable ([#853](https://github.com/pstysz/repentitor/issues/853)) ([#897](https://github.com/pstysz/repentitor/issues/897)) ([d5de009](https://github.com/pstysz/repentitor/commit/d5de009b76668a0737540077b77142fac63a21ca))
* **functions:** enqueue sync runs from three triggers ([#770](https://github.com/pstysz/repentitor/issues/770)) ([#909](https://github.com/pstysz/repentitor/issues/909)) ([4c68b47](https://github.com/pstysz/repentitor/commit/4c68b4764d3f0c914b136b68f6eb2052b1be727e))
* **functions:** pause a source after failed sync runs ([#908](https://github.com/pstysz/repentitor/issues/908)) ([d27c1db](https://github.com/pstysz/repentitor/commit/d27c1dba399a3b1d33c6c7062cd7b411e897eebe)), closes [#769](https://github.com/pstysz/repentitor/issues/769)
* **functions:** run one sync of a source in the syncSource task ([#904](https://github.com/pstysz/repentitor/issues/904)) ([92877a4](https://github.com/pstysz/repentitor/commit/92877a47b0cf6305902db7c2cd50818770d9bb08)), closes [#768](https://github.com/pstysz/repentitor/issues/768)
* **functions:** store the learner's Doc grant and read the Doc with it ([#887](https://github.com/pstysz/repentitor/issues/887)) ([59e883e](https://github.com/pstysz/repentitor/commit/59e883eed3212b1d1fda4618de3dead1d12573d4)), closes [#839](https://github.com/pstysz/repentitor/issues/839)
* **functions:** sum the active learners and telemetry per day ([#850](https://github.com/pstysz/repentitor/issues/850)) ([#901](https://github.com/pstysz/repentitor/issues/901)) ([310bbdf](https://github.com/pstysz/repentitor/commit/310bbdf137186bc0b0c6a5705df0cc28e96db4c0))
* **pipeline:** skip a changed section below the short threshold ([#767](https://github.com/pstysz/repentitor/issues/767)) ([#872](https://github.com/pstysz/repentitor/issues/872)) ([c3a209e](https://github.com/pstysz/repentitor/commit/c3a209e6cd420435ac1531f68d3168f8ef2365cd))
* **platform:** add the admin panel with admin actions and the audit log ([#905](https://github.com/pstysz/repentitor/issues/905)) ([a8b3661](https://github.com/pstysz/repentitor/commit/a8b3661b0fca47709a4c083599d5ec165916e4ce)), closes [#854](https://github.com/pstysz/repentitor/issues/854)
* **platform:** book the model cost and requests of each UTC hour ([#892](https://github.com/pstysz/repentitor/issues/892)) ([a1e9ece](https://github.com/pstysz/repentitor/commit/a1e9ece390b750f7232d4c596cd7260cd67c288d)), closes [#849](https://github.com/pstysz/repentitor/issues/849)
* **tools:** restore one account from a backup database ([#880](https://github.com/pstysz/repentitor/issues/880)) ([8ee2b17](https://github.com/pstysz/repentitor/commit/8ee2b1782356239c51dc2391276bfea4753d4741)), closes [#775](https://github.com/pstysz/repentitor/issues/775)

## [0.8.0](https://github.com/pstysz/repentitor/compare/v0.7.0...v0.8.0) (2026-12-09)


### Features

* **app:** ask for heartbeat consent before the app starts ([#844](https://github.com/pstysz/repentitor/issues/844)) ([38375a6](https://github.com/pstysz/repentitor/commit/38375a6a342c98166a11ba40e244c336ea0c1539)), closes [#697](https://github.com/pstysz/repentitor/issues/697)
* **functions:** link a Doc without a share with doc-sync ([#840](https://github.com/pstysz/repentitor/issues/840)) ([a410cac](https://github.com/pstysz/repentitor/commit/a410cac85b462a33f0abbe94de1e86c7662f2754)), closes [#838](https://github.com/pstysz/repentitor/issues/838)
* **tools:** measure the effort and max_tokens cap of report patches ([#871](https://github.com/pstysz/repentitor/issues/871)) ([741e11c](https://github.com/pstysz/repentitor/commit/741e11cb7cb56d96804026d504270e8e4c02badf)), closes [#722](https://github.com/pstysz/repentitor/issues/722)

## [0.7.0](https://github.com/pstysz/repentitor/compare/v0.6.0...v0.7.0) (2026-12-08)


### Features

* **app:** link several docs per account and list them in profile ([#820](https://github.com/pstysz/repentitor/issues/820)) ([97649f6](https://github.com/pstysz/repentitor/commit/97649f6c67b6bbc7f821e50f68dad5f07aca05ff)), closes [#794](https://github.com/pstysz/repentitor/issues/794)
* **flow:** cap the slots that the issues of one label hold ([#832](https://github.com/pstysz/repentitor/issues/832)) ([3273409](https://github.com/pstysz/repentitor/commit/3273409208228b25c626ecda387928dc0f38d079)), closes [#751](https://github.com/pstysz/repentitor/issues/751)
* **flow:** file a worker-found owner step as an issue ([#830](https://github.com/pstysz/repentitor/issues/830)) ([af3a19d](https://github.com/pstysz/repentitor/commit/af3a19dc46c44ea662bca2a02bc2ef16a781f614)), closes [#761](https://github.com/pstysz/repentitor/issues/761)
* **flow:** port the yaao-only tick checks and board fix ([#763](https://github.com/pstysz/repentitor/issues/763)) ([#837](https://github.com/pstysz/repentitor/issues/837)) ([13f7138](https://github.com/pstysz/repentitor/commit/13f71387ad1a43a4a6d562830a5d8470cee4e9ce))
* **tools:** show the owner queue count in an owner tab ([#827](https://github.com/pstysz/repentitor/issues/827)) ([f4d9f1d](https://github.com/pstysz/repentitor/commit/f4d9f1d7bcc8698785c60cd9530399ee54333ade)), closes [#760](https://github.com/pstysz/repentitor/issues/760)


### Bug Fixes

* **app:** show the google account chooser at every sign-in ([#821](https://github.com/pstysz/repentitor/issues/821)) ([d4e4e31](https://github.com/pstysz/repentitor/commit/d4e4e316e67c4f121be6e674f51b165f22fc0126)), closes [#801](https://github.com/pstysz/repentitor/issues/801)

## [0.6.0](https://github.com/pstysz/repentitor/compare/v0.5.0...v0.6.0) (2026-12-08)


### Features

* **app:** show the learner's reports and new answers in Profile ([#802](https://github.com/pstysz/repentitor/issues/802)) ([8016a3d](https://github.com/pstysz/repentitor/commit/8016a3d252dd559afe7e5092a07fc0f3a59a76a6)), closes [#720](https://github.com/pstysz/repentitor/issues/720)
* **functions:** fix reported content with a model patch ([#804](https://github.com/pstysz/repentitor/issues/804)) ([2713fff](https://github.com/pstysz/repentitor/commit/2713fff90088656f3fb8f2f6176e139a4a16fd8d)), closes [#718](https://github.com/pstysz/repentitor/issues/718)
* **functions:** retry open and limited reports once a day ([#815](https://github.com/pstysz/repentitor/issues/815)) ([0f12ee8](https://github.com/pstysz/repentitor/commit/0f12ee80ff635139daeec6cdc6462a8b87561f8b)), closes [#721](https://github.com/pstysz/repentitor/issues/721)
* **tools:** approve or reject queued reports with a script ([#816](https://github.com/pstysz/repentitor/issues/816)) ([788f818](https://github.com/pstysz/repentitor/commit/788f8187c152c65af5259924f3ef239bd6dabfd1)), closes [#719](https://github.com/pstysz/repentitor/issues/719)


### Bug Fixes

* **app:** draw under the ios status bar and add a diagnostics view ([#814](https://github.com/pstysz/repentitor/issues/814)) ([cbe7f83](https://github.com/pstysz/repentitor/commit/cbe7f8322f1d0545c4491a42273d958c20fb396b)), closes [#797](https://github.com/pstysz/repentitor/issues/797)
* **app:** make the selected reminder days distinct in both themes ([#813](https://github.com/pstysz/repentitor/issues/813)) ([e28ceb2](https://github.com/pstysz/repentitor/commit/e28ceb2c6f463c4eeffa1d3e01f4680ae266a375)), closes [#800](https://github.com/pstysz/repentitor/issues/800)

## [0.5.0](https://github.com/pstysz/repentitor/compare/v0.4.0...v0.5.0) (2026-12-08)


### Features

* **flow:** push owner actions from an owner queue ([#783](https://github.com/pstysz/repentitor/issues/783)) ([33696b8](https://github.com/pstysz/repentitor/commit/33696b8f5e05d7826d87f6c7b59c1fd56d018314)), closes [#750](https://github.com/pstysz/repentitor/issues/750)
* **functions:** mirror and finalise reports with the report trigger ([#786](https://github.com/pstysz/repentitor/issues/786)) ([7f6d13d](https://github.com/pstysz/repentitor/commit/7f6d13df7a91f6697788dab3d76a9b81bade8dc7)), closes [#717](https://github.com/pstysz/repentitor/issues/717)


### Bug Fixes

* **app:** keep the top and bottom bars inside the iphone safe area ([#793](https://github.com/pstysz/repentitor/issues/793)) ([bf87d73](https://github.com/pstysz/repentitor/commit/bf87d73760dce821901d0ed65e2b5d0d9b7984e3)), closes [#780](https://github.com/pstysz/repentitor/issues/780)
* **app:** map Doc link refusals that carry the SDK status suffix ([#791](https://github.com/pstysz/repentitor/issues/791)) ([3afa793](https://github.com/pstysz/repentitor/commit/3afa7933ca4fbf7f2e47485c0849de9ace51c787)), closes [#790](https://github.com/pstysz/repentitor/issues/790)
* **app:** mark the language of card content outside the training views ([#785](https://github.com/pstysz/repentitor/issues/785)) ([0cfcb27](https://github.com/pstysz/repentitor/commit/0cfcb273628a0c746efea4d032925c801f94d6ba)), closes [#757](https://github.com/pstysz/repentitor/issues/757)
* **functions:** use the full service account email in every function ([#788](https://github.com/pstysz/repentitor/issues/788)) ([8b7c04f](https://github.com/pstysz/repentitor/commit/8b7c04f17ccd57949d0919d00f6a22a370117017)), closes [#781](https://github.com/pstysz/repentitor/issues/781)

## [0.4.0](https://github.com/pstysz/repentitor/compare/v0.3.0...v0.4.0) (2026-12-08)


### Features

* **flow:** pin the yaao plugin at v0.3.0 ([#756](https://github.com/pstysz/repentitor/issues/756)) ([6254d1d](https://github.com/pstysz/repentitor/commit/6254d1de58ae60071eb3078d067f2cd3c23fa28a)), closes [#728](https://github.com/pstysz/repentitor/issues/728)
* **flow:** record the given keys while required keys are missing ([#745](https://github.com/pstysz/repentitor/issues/745)) ([d8127d2](https://github.com/pstysz/repentitor/commit/d8127d296d769ef5ca9c34a89cef7e7adf4f11b3)), closes [#740](https://github.com/pstysz/repentitor/issues/740)


### Bug Fixes

* **app:** mark the language of card content for screen readers ([#758](https://github.com/pstysz/repentitor/issues/758)) ([e05d8c5](https://github.com/pstysz/repentitor/commit/e05d8c5a64d3a2e7f9b7a743a8bee697c2d71d5c)), closes [#700](https://github.com/pstysz/repentitor/issues/700)
* **functions:** deploy the model callables with a full service account ([#759](https://github.com/pstysz/repentitor/issues/759)) ([7845a73](https://github.com/pstysz/repentitor/commit/7845a73d634e4a50a5768ea23225987b464d9213)), closes [#754](https://github.com/pstysz/repentitor/issues/754)

## [0.3.0](https://github.com/pstysz/repentitor/compare/v0.2.0...v0.3.0) (2026-12-08)


### Features

* add the Progress view with its charts and the due forecast ([#524](https://github.com/pstysz/repentitor/issues/524)) ([7ea1fb2](https://github.com/pstysz/repentitor/commit/7ea1fb25031ca4e7b08b0b81508c3e1cc135504f)), closes [#453](https://github.com/pstysz/repentitor/issues/453)
* **app:** add App Check in monitor mode ([#359](https://github.com/pstysz/repentitor/issues/359)) ([c8df8d0](https://github.com/pstysz/repentitor/commit/c8df8d0156fbb1a729de5f86b32283cd8a8de435)), closes [#233](https://github.com/pstysz/repentitor/issues/233)
* **app:** add delta loading of the learner data ([#312](https://github.com/pstysz/repentitor/issues/312)) ([8da3358](https://github.com/pstysz/repentitor/commit/8da3358f89a8ac49407353a80edf2b88b64028e0)), closes [#309](https://github.com/pstysz/repentitor/issues/309)
* **app:** add Explain differently to the tricky view ([#618](https://github.com/pstysz/repentitor/issues/618)) ([ecb96f0](https://github.com/pstysz/repentitor/commit/ecb96f08b7ebd00547cc884ef9fb90965e35edfb)), closes [#419](https://github.com/pstysz/repentitor/issues/419)
* **app:** add own words with my words and the own word form ([#519](https://github.com/pstysz/repentitor/issues/519)) ([bfb66b7](https://github.com/pstysz/repentitor/commit/bfb66b7de4e34fe19b43324aaaedb54454cbd90d)), closes [#450](https://github.com/pstysz/repentitor/issues/450)
* **app:** add the lesson views and lesson search ([#317](https://github.com/pstysz/repentitor/issues/317)) ([972200c](https://github.com/pstysz/repentitor/commit/972200cd7428bf4d2e612848a7ee029dc6e24dd7)), closes [#228](https://github.com/pstysz/repentitor/issues/228)
* **app:** add the offline follow-ups of ADR 0004 ([#355](https://github.com/pstysz/repentitor/issues/355)) ([d8265c7](https://github.com/pstysz/repentitor/commit/d8265c7a428c4a879989e22b2de7d4156aae279a)), closes [#230](https://github.com/pstysz/repentitor/issues/230)
* **app:** add the review view and the practise buttons ([#360](https://github.com/pstysz/repentitor/issues/360)) ([3a9100f](https://github.com/pstysz/repentitor/commit/3a9100fc0ce29e1f4f8d5c5f31a658413ac02415)), closes [#321](https://github.com/pstysz/repentitor/issues/321) [#229](https://github.com/pstysz/repentitor/issues/229)
* **app:** add the Settings view with the reminders editor ([#504](https://github.com/pstysz/repentitor/issues/504)) ([086e1ca](https://github.com/pstysz/repentitor/commit/086e1ca2508d6fc00f2adc085bc5851fe38627bd)), closes [#454](https://github.com/pstysz/repentitor/issues/454)
* **app:** add the stage 6 navigation and routes ([#488](https://github.com/pstysz/repentitor/issues/488)) ([70ad6db](https://github.com/pstysz/repentitor/commit/70ad6db9c0921a0c566c03a061b2dcac3c9c344d)), closes [#449](https://github.com/pstysz/repentitor/issues/449)
* **app:** add the training session view ([#354](https://github.com/pstysz/repentitor/issues/354)) ([6bfedc7](https://github.com/pstysz/repentitor/commit/6bfedc718f177607dd64d317460be47e0fa26b79)), closes [#320](https://github.com/pstysz/repentitor/issues/320)
* **app:** check a typed answer with Claude ([#527](https://github.com/pstysz/repentitor/issues/527)) ([e7fd485](https://github.com/pstysz/repentitor/commit/e7fd485bc1ac9c9ee5613122dfca5406551f97a8)), closes [#417](https://github.com/pstysz/repentitor/issues/417)
* **app:** export lessons and own words as an Anki file ([#597](https://github.com/pstysz/repentitor/issues/597)) ([360eb88](https://github.com/pstysz/repentitor/commit/360eb88bdfce48097e6b93064352b27b0efbfeeb)), closes [#458](https://github.com/pstysz/repentitor/issues/458)
* **app:** keep the auth handler out of the navigation fallback ([#713](https://github.com/pstysz/repentitor/issues/713)) ([b830cfb](https://github.com/pstysz/repentitor/commit/b830cfb733018fc82691f306174b5950f268a8e1))
* **app:** mark tricky entries and add the tricky view ([#604](https://github.com/pstysz/repentitor/issues/604)) ([3a0fe83](https://github.com/pstysz/repentitor/commit/3a0fe83da784b473f8ccb4b8fb8157fee8261b14)), closes [#451](https://github.com/pstysz/repentitor/issues/451)
* **app:** publish the privacy policy and the terms as static pages ([#682](https://github.com/pstysz/repentitor/issues/682)) ([3690a84](https://github.com/pstysz/repentitor/commit/3690a8490df786ae87411fe5237d853a54712df1)), closes [#658](https://github.com/pstysz/repentitor/issues/658)
* **app:** record the learner's consent to the policy and the terms ([#694](https://github.com/pstysz/repentitor/issues/694)) ([014ceba](https://github.com/pstysz/repentitor/commit/014ceba86eedfc48d406f7aa811bd9d820925274)), closes [#661](https://github.com/pstysz/repentitor/issues/661)
* **app:** register the device for push reminders ([#710](https://github.com/pstysz/repentitor/issues/710)) ([2f10413](https://github.com/pstysz/repentitor/commit/2f104138b48937d5bd80c72df713422a91cf037a)), closes [#455](https://github.com/pstysz/repentitor/issues/455)
* **app:** remove a task and restore it from Profile ([#385](https://github.com/pstysz/repentitor/issues/385)) ([8f5a388](https://github.com/pstysz/repentitor/commit/8f5a388e35607e03d002333a19662e49e0fc35f8)), closes [#261](https://github.com/pstysz/repentitor/issues/261)
* **app:** report an error from the verdict band and the lesson view ([#617](https://github.com/pstysz/repentitor/issues/617)) ([8fb4381](https://github.com/pstysz/repentitor/commit/8fb4381051176a9c193589fa41cbfc542287dfbf)), closes [#452](https://github.com/pstysz/repentitor/issues/452)
* **app:** report client errors and add a performance opt-in ([#353](https://github.com/pstysz/repentitor/issues/353)) ([812c986](https://github.com/pstysz/repentitor/commit/812c9868eb8785e5fc215d503710485149b6ecf5)), closes [#232](https://github.com/pstysz/repentitor/issues/232)
* **app:** select all or none in the Anki export list ([#646](https://github.com/pstysz/repentitor/issues/646)) ([f96cbbd](https://github.com/pstysz/repentitor/commit/f96cbbdc57b88cb03f128f59c261c4cb3cd6140d)), closes [#589](https://github.com/pstysz/repentitor/issues/589)
* **app:** ship App Check to production and record the storage inventory ([#688](https://github.com/pstysz/repentitor/issues/688)) ([a81162b](https://github.com/pstysz/repentitor/commit/a81162b81f289c4e8f94af2fb087baea694f83b0)), closes [#234](https://github.com/pstysz/repentitor/issues/234)
* **app:** suggest an own word with Claude from the own word form ([#529](https://github.com/pstysz/repentitor/issues/529)) ([ea424fc](https://github.com/pstysz/repentitor/commit/ea424fca8afec6d90a865a519324f4ce4132812b)), closes [#421](https://github.com/pstysz/repentitor/issues/421)
* **app:** train new sentences from the hard entries view ([#615](https://github.com/pstysz/repentitor/issues/615)) ([e9bf101](https://github.com/pstysz/repentitor/commit/e9bf1016b2e763c6b2fcf80c40ef283814075efe)), closes [#424](https://github.com/pstysz/repentitor/issues/424)
* **app:** write the learner data of a training answer ([#342](https://github.com/pstysz/repentitor/issues/342)) ([0c344dd](https://github.com/pstysz/repentitor/commit/0c344dde2bed053b5c2df1b6805db95b1680cfee)), closes [#319](https://github.com/pstysz/repentitor/issues/319)
* **app:** write the telemetry day counters ([#366](https://github.com/pstysz/repentitor/issues/366)) ([1705804](https://github.com/pstysz/repentitor/commit/1705804936bd23bcbaa3ad24c09e366085fcc529)), closes [#231](https://github.com/pstysz/repentitor/issues/231)
* **core:** add the training session logic ([#324](https://github.com/pstysz/repentitor/issues/324)) ([c9094c3](https://github.com/pstysz/repentitor/commit/c9094c3a66f68e9205427457b9108188a3278bf4)), closes [#318](https://github.com/pstysz/repentitor/issues/318)
* describe the answer as a level 2 hint ([#511](https://github.com/pstysz/repentitor/issues/511)) ([a405049](https://github.com/pstysz/repentitor/commit/a405049b1dd647593b65cd9e962ca6046c5ce6d9)), closes [#416](https://github.com/pstysz/repentitor/issues/416)
* export all account data as JSON ([#536](https://github.com/pstysz/repentitor/issues/536)) ([318b0ff](https://github.com/pstysz/repentitor/commit/318b0ff24daaa3f3137b6b1ef0faaed92c69af6f)), closes [#457](https://github.com/pstysz/repentitor/issues/457)
* **flow:** add unclaim to return a released issue to the pick ([#741](https://github.com/pstysz/repentitor/issues/741)) ([40aa2b9](https://github.com/pstysz/repentitor/commit/40aa2b99bb6306493eeec0650cb8fba0a53d8c0a)), closes [#716](https://github.com/pstysz/repentitor/issues/716)
* **functions:** add the explain callable ([#489](https://github.com/pstysz/repentitor/issues/489)) ([4935376](https://github.com/pstysz/repentitor/commit/49353766f0f1e0c560d6a2ba3f11b0222eef7abe)), closes [#418](https://github.com/pstysz/repentitor/issues/418)
* **functions:** add the newSentences callable ([#513](https://github.com/pstysz/repentitor/issues/513)) ([b5c5fb1](https://github.com/pstysz/repentitor/commit/b5c5fb11c49a12bd880a8ced1963164326d9fc21)), closes [#423](https://github.com/pstysz/repentitor/issues/423)
* **functions:** add the suggestWord callable ([#503](https://github.com/pstysz/repentitor/issues/503)) ([70a5fd9](https://github.com/pstysz/repentitor/commit/70a5fd972fc76bd18b67d6b4a295f50fdf5f2040)), closes [#420](https://github.com/pstysz/repentitor/issues/420)
* **functions:** run interactive model calls through one guarded path ([#477](https://github.com/pstysz/repentitor/issues/477)) ([c57b74c](https://github.com/pstysz/repentitor/commit/c57b74c6ba585a4e50e7bd74767b2925c421086b))
* **functions:** send push reminders from a scheduled function ([#738](https://github.com/pstysz/repentitor/issues/738)) ([b5c9084](https://github.com/pstysz/repentitor/commit/b5c9084b843dea733fb358f3f47e741d8216cfda)), closes [#456](https://github.com/pstysz/repentitor/issues/456)
* guard model calls with a Firestore cost guard and burst limit ([#436](https://github.com/pstysz/repentitor/issues/436)) ([8ebcce2](https://github.com/pstysz/repentitor/commit/8ebcce2d4cf5ecb9aa912cdc46cd137b32165ae6)), closes [#411](https://github.com/pstysz/repentitor/issues/411)
* **import-legacy:** seed the Doc source in the legacy import ([#535](https://github.com/pstysz/repentitor/issues/535)) ([5c921ef](https://github.com/pstysz/repentitor/commit/5c921ef9b7b78734d81b83a6e5f714ec2b4f17eb)), closes [#492](https://github.com/pstysz/repentitor/issues/492)
* link a Google Doc from Profile after the Picker check ([#704](https://github.com/pstysz/repentitor/issues/704)) ([47513bb](https://github.com/pstysz/repentitor/commit/47513bb9a6e30737f0f2f0a5d9fcd92aded52390)), closes [#412](https://github.com/pstysz/repentitor/issues/412)
* **pipeline:** add golden tests of the six interactive task classes ([#686](https://github.com/pstysz/repentitor/issues/686)) ([f4de31f](https://github.com/pstysz/repentitor/commit/f4de31f27f1ed842e333e224fe1a3238a89017cd)), closes [#426](https://github.com/pstysz/repentitor/issues/426)
* **pipeline:** add golden tests per allowlisted model ([#349](https://github.com/pstysz/repentitor/issues/349)) ([5368a29](https://github.com/pstysz/repentitor/commit/5368a2925533a0a03cb172e123f2ac7a67515032)), closes [#293](https://github.com/pstysz/repentitor/issues/293)
* **pipeline:** add the output schema table per task class ([#307](https://github.com/pstysz/repentitor/issues/307)) ([0207ea4](https://github.com/pstysz/repentitor/commit/0207ea43fc9a6e20154f2647a464d9867db1e2e3)), closes [#287](https://github.com/pstysz/repentitor/issues/287)
* **pipeline:** build the lesson requests with structured outputs ([#313](https://github.com/pstysz/repentitor/issues/313)) ([d25220f](https://github.com/pstysz/repentitor/commit/d25220fb21035ff2c5cf820a23278f7d14d4a162)), closes [#289](https://github.com/pstysz/repentitor/issues/289)
* **pipeline:** check each model response before a lesson is written ([#316](https://github.com/pstysz/repentitor/issues/316)) ([9ab5680](https://github.com/pstysz/repentitor/commit/9ab568032c1b38892aaa05e96b324bad185694e8)), closes [#290](https://github.com/pstysz/repentitor/issues/290)
* **pipeline:** choose the request path of a run from its trigger ([#390](https://github.com/pstysz/repentitor/issues/390)) ([2c2a1e4](https://github.com/pstysz/repentitor/commit/2c2a1e48895176f79084d6fd9e78ca408d712d80)), closes [#294](https://github.com/pstysz/repentitor/issues/294)
* **pipeline:** run a source through the pipeline from the CLI ([#325](https://github.com/pstysz/repentitor/issues/325)) ([a2f4a7a](https://github.com/pstysz/repentitor/commit/a2f4a7a99ecfa120f798334a14863af8a17c0147)), closes [#291](https://github.com/pstysz/repentitor/issues/291)
* **pipeline:** run sync and first imports through the Batch API ([#388](https://github.com/pstysz/repentitor/issues/388)) ([879e634](https://github.com/pstysz/repentitor/commit/879e634c5e92a2b3c3681e13169d80744c30323a)), closes [#254](https://github.com/pstysz/repentitor/issues/254)
* **pipeline:** send pipeline requests as single streamed calls ([#326](https://github.com/pstysz/repentitor/issues/326)) ([b752bbf](https://github.com/pstysz/repentitor/commit/b752bbfe7ed292d30f2e3d8cdb89e94b4e62ba9e)), closes [#292](https://github.com/pstysz/repentitor/issues/292)
* suggest the learner's level from Profile ([#517](https://github.com/pstysz/repentitor/issues/517)) ([85e1131](https://github.com/pstysz/repentitor/commit/85e1131d7b495e664b6e0425f482d5221f82d408)), closes [#425](https://github.com/pstysz/repentitor/issues/425)
* **tools:** add the due count script for the cutover ([#532](https://github.com/pstysz/repentitor/issues/532)) ([1055c61](https://github.com/pstysz/repentitor/commit/1055c61424a429d71c2b0d68d51cc9d0d2e4a99d)), closes [#493](https://github.com/pstysz/repentitor/issues/493)
* **tools:** add the seed script and the Training empty state ([#305](https://github.com/pstysz/repentitor/issues/305)) ([3d36663](https://github.com/pstysz/repentitor/commit/3d3666375fc5c85560b898e1065c98c7f8e930c5)), closes [#227](https://github.com/pstysz/repentitor/issues/227)
* **tools:** measure model, effort and cap per interactive task class ([#679](https://github.com/pstysz/repentitor/issues/679)) ([2ffbe43](https://github.com/pstysz/repentitor/commit/2ffbe43f191e68430eb68728d38c9335c0f34c5d)), closes [#255](https://github.com/pstysz/repentitor/issues/255)


### Bug Fixes

* **app:** clear the local cache after every sign-out ([#363](https://github.com/pstysz/repentitor/issues/363)) ([c270a00](https://github.com/pstysz/repentitor/commit/c270a0050fcc42acc3bca4469f79bd41322a5d68)), closes [#358](https://github.com/pstysz/repentitor/issues/358)
* **app:** load learner data despite an unknown zone or full storage ([#348](https://github.com/pstysz/repentitor/issues/348)) ([96d5aa2](https://github.com/pstysz/repentitor/commit/96d5aa210cbf94e9d1c053d7168a9ffe81844926)), closes [#328](https://github.com/pstysz/repentitor/issues/328)
* **app:** read learner data again when an offline start comes online ([#382](https://github.com/pstysz/repentitor/issues/382)) ([8195c20](https://github.com/pstysz/repentitor/commit/8195c20c9e54721c597368aecb177af1e2c19fe4)), closes [#329](https://github.com/pstysz/repentitor/issues/329)
* **app:** save the chosen UI language in Profile ([#345](https://github.com/pstysz/repentitor/issues/345)) ([0be7eb3](https://github.com/pstysz/repentitor/commit/0be7eb39c70b6b091eaf9ada301055314c4b16bb)), closes [#331](https://github.com/pstysz/repentitor/issues/331)
* **app:** show a task again after another device restores it ([#408](https://github.com/pstysz/repentitor/issues/408)) ([3286b2c](https://github.com/pstysz/repentitor/commit/3286b2cb566db9de2711a2b93c33e6364018a432)), closes [#399](https://github.com/pstysz/repentitor/issues/399)
* **app:** show tomorrow by calendar day on a clock change ([#405](https://github.com/pstysz/repentitor/issues/405)) ([3439c50](https://github.com/pstysz/repentitor/commit/3439c50fe8a4ed00c3614c3502758428c44d4546)), closes [#401](https://github.com/pstysz/repentitor/issues/401)
* **ci:** delete the preview channels of closed prs ([#506](https://github.com/pstysz/repentitor/issues/506)) ([320ef91](https://github.com/pstysz/repentitor/commit/320ef91a523f8321d1372fc70c214fb1b8e2f7ad)), closes [#505](https://github.com/pstysz/repentitor/issues/505)
* **core:** accept both full forms of 's and 'd contractions ([#422](https://github.com/pstysz/repentitor/issues/422)) ([c596777](https://github.com/pstysz/repentitor/commit/c5967770c6ed7f9de66bb55d06ec5612432cbee4)), closes [#400](https://github.com/pstysz/repentitor/issues/400)
* **core:** derive the legacy box days from the interval edges ([#343](https://github.com/pstysz/repentitor/issues/343)) ([bba8ecf](https://github.com/pstysz/repentitor/commit/bba8ecf2c10f7a215a208bc5575c421cfbf5e114)), closes [#333](https://github.com/pstysz/repentitor/issues/333)
* **core:** grade a typo after a leading to, a or an as a typo ([#346](https://github.com/pstysz/repentitor/issues/346)) ([73031ec](https://github.com/pstysz/repentitor/commit/73031ec3fbcd661a3f7a56855b006fa76638f9d2)), closes [#327](https://github.com/pstysz/repentitor/issues/327)
* **core:** leave removed lessons out of the stats summary ([#347](https://github.com/pstysz/repentitor/issues/347)) ([4f1a594](https://github.com/pstysz/repentitor/commit/4f1a594703f57bc309b031e4f0a0631b49556107)), closes [#332](https://github.com/pstysz/repentitor/issues/332)
* **core:** move maxItems into the description of structured outputs ([#314](https://github.com/pstysz/repentitor/issues/314)) ([c4df2de](https://github.com/pstysz/repentitor/commit/c4df2dee77b93672cbd57532f387251f29463b02)), closes [#304](https://github.com/pstysz/repentitor/issues/304)
* **functions:** exempt the admin from the per-learner model limits ([#635](https://github.com/pstysz/repentitor/issues/635)) ([9daf4a0](https://github.com/pstysz/repentitor/commit/9daf4a070d9016cf728bcdbac86ee751c4d1b97a)), closes [#429](https://github.com/pstysz/repentitor/issues/429)
* **functions:** log a failed config read in the sign-up check ([#344](https://github.com/pstysz/repentitor/issues/344)) ([c4d8522](https://github.com/pstysz/repentitor/commit/c4d8522dcc9cfe6770a508f8211a5f28a17d7f7a)), closes [#330](https://github.com/pstysz/repentitor/issues/330)
* **hooks:** report why the format hook skipped a file ([#474](https://github.com/pstysz/repentitor/issues/474)) ([ee23285](https://github.com/pstysz/repentitor/commit/ee232857999f49ebc07faf00cb8e4fa130f33376)), closes [#445](https://github.com/pstysz/repentitor/issues/445)
* **pipeline:** count a timed-out single call toward the section hold ([#352](https://github.com/pstysz/repentitor/issues/352)) ([a613a1b](https://github.com/pstysz/repentitor/commit/a613a1bc3a7f45dd3bb721a2175db326f02cc7f5)), closes [#338](https://github.com/pstysz/repentitor/issues/338)
* **pipeline:** keep a failed first import a first import ([#370](https://github.com/pstysz/repentitor/issues/370)) ([0fe2d77](https://github.com/pstysz/repentitor/commit/0fe2d778cc8d072f7bbf5830c7b49da145aa37fe)), closes [#337](https://github.com/pstysz/repentitor/issues/337)
* **pipeline:** keep finished lessons when the cost guard throws ([#365](https://github.com/pstysz/repentitor/issues/365)) ([0fcf5c6](https://github.com/pstysz/repentitor/commit/0fcf5c6da674471601ab21ac4753bde74f7d1632)), closes [#336](https://github.com/pstysz/repentitor/issues/336)
* **pipeline:** lift the test time limit of the ledger and key file tests ([#595](https://github.com/pstysz/repentitor/issues/595)) ([aab1768](https://github.com/pstysz/repentitor/commit/aab1768dd47e5d183c669cda142205d6fa05e0f5)), closes [#588](https://github.com/pstysz/repentitor/issues/588)
* **pipeline:** write the CLI ledger atomically under a lock ([#372](https://github.com/pstysz/repentitor/issues/372)) ([4fc3de6](https://github.com/pstysz/repentitor/commit/4fc3de6fe83e93fe6c42dd59d9f550eae9ecf6ed)), closes [#339](https://github.com/pstysz/repentitor/issues/339)
* **rules:** cap the text size of a report ([#367](https://github.com/pstysz/repentitor/issues/367)) ([4385ca8](https://github.com/pstysz/repentitor/commit/4385ca8a425e26f9068cf4076b0b285317d2ba9d)), closes [#335](https://github.com/pstysz/repentitor/issues/335)
* **test:** drop the wall-clock timeouts of the repo test project ([#392](https://github.com/pstysz/repentitor/issues/392)) ([aa91c24](https://github.com/pstysz/repentitor/commit/aa91c24ecadc68332679b8fb68519b47724e29d5)), closes [#389](https://github.com/pstysz/repentitor/issues/389)
* **test:** run the fake gh once before the hook tests ([#465](https://github.com/pstysz/repentitor/issues/465)) ([694e055](https://github.com/pstysz/repentitor/commit/694e0556537da843bb9c7a12d2a78c7003ff5686)), closes [#444](https://github.com/pstysz/repentitor/issues/444)
* **tools:** drop an empty accept list of a legacy choice exercise ([#587](https://github.com/pstysz/repentitor/issues/587)) ([9f0359a](https://github.com/pstysz/repentitor/commit/9f0359a7bb328426ef473b5c0f91847f41b74767)), closes [#497](https://github.com/pstysz/repentitor/issues/497)
* **tools:** map legacy items without alt to an empty alt list ([#534](https://github.com/pstysz/repentitor/issues/534)) ([729be0b](https://github.com/pstysz/repentitor/commit/729be0bd11f088fa3369ab5444ab57c4885cf496)), closes [#496](https://github.com/pstysz/repentitor/issues/496)
* **tools:** run the e2e emulators through the worktree runner ([#645](https://github.com/pstysz/repentitor/issues/645)) ([9a3ff4b](https://github.com/pstysz/repentitor/commit/9a3ff4b5ae5b05172a6cc46f4ef56464153597d5)), closes [#561](https://github.com/pstysz/repentitor/issues/561)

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
