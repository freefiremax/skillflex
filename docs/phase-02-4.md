# Phase 02.4 · Lesson language and accessibility

Phase 02.3 accepted. Codex Cloud only. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED.

## Changes

- P2-12 · `apps/web/src/features/learn/LessonsPage.tsx`, `lib/auth.tsx` and `lib/i18n.ts` use the existing language preference with a labeled native selector. English, Hindi and Marathi persist locally and update the document language. The phrasebook is unchanged. The preference selects a recording where possible and does not translate authored titles or descriptions.
- P2-13 · `apps/api/src/lib/media.ts` shares playback eligibility with `modules/curriculum/routes.ts`. Both catalogue and detail select the requested language, then Hindi, then English. Only supported lesson videos eligible for a playback grant appear as options. Only the chosen video gets a URL. `playbackLanguage` and `playbackDurationSeconds` describe that asset. A missing duration stays null, including when the lesson has a planned duration. No level exists in the schema. `LessonPlayback.tsx` shares labels between the list and `LessonPage.tsx`. Tasks remain accessible without video. Provider metadata cannot independently verify spoken content or guarantee that remote bytes will load.
- P2-15 · Replaced obsolete tokens in `styles/global.css`, account, feedback list, live class, lesson list and plan pages with existing lavender line, surface and radius tokens.
- P2-16 · A single named lesson link replaces the nested button. Visible focus, wrapping metadata and responsive columns preserve keyboard and touch access.
- Regression coverage in `tests/security.test.mjs` and `tests/design-tokens.test.mjs`. Updated `tests/local-regression.mjs` and the `package.json` security suite. No schema, grant or dependency changes.

## Local verification

- `node --test tests/design-tokens.test.mjs` passed. No unresolved CSS variable references without fallback. The focused temporary PostgreSQL runner `node /tmp/p24-target.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin` passed 3/3 including synthetic registration and paired API reads for supported languages, absent media, pending, expired and wrong-kind objects, and unknown duration.
- `node tests/local-regression.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin` passed 64/64 on PostgreSQL 17.12 with no skips. Restricted business 1, legacy 1, main 41, sessions and audit 21. Private cluster removed.
- `npm run build` passed all four workspace TypeScript checks and production builds. Existing Zod annotation and bundle size warnings remain. `npm audit --omit=dev` and `npm audit` reported zero vulnerabilities.
- Local Chromium at 390×850 and 1366×850 verified preference and reload in all three languages, fallback, omitted unready assets, missing video, touch and Tab/Enter navigation, return and real playback of a synthetic local WebM. No horizontal overflow. Computed selector text contrast 12.76:1 and desktop focus outline contrast 7.41:1. No hosted media was tested.

After Chromium rendered the play glyph as an orange emoji, the link switched to an accessible decorative SVG. Both final browser runs confirmed white pixels, localized language and duration labels, 9.13:1 badge text contrast and visible borders. The final web build (`npm run build -w @skillflex/web`) and token check passed. Sanitized evidence is in the Cloud workspace under `SkillFlex-Phase-02-4-browser`.

## Next action

Await separate Phase 02.5 approval for P2-17 and cumulative recovery packaging. Keep the [hosted gate](hosted-verification-backlog.md) and Phase 05 duplicate provider call risk open.
