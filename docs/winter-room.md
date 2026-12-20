# Winter Room

Host integration of https://github.com/MoonlitVee/winter-room at upstream commit
3d176e34e9b131f647c1360e23bc9dbc279d6b51. The original MIT source, 66 object
assets, eight backgrounds, sample rooms, music engine and scores are retained
unchanged in vendor/winter-room. src/winter-room.js provides the Lumi adapter.

The winter_room tool supports catalog, read and save. It is registered through
the existing business-tool chain in both normal chat and autonomous activity.
No additional model requests, personality edits, memory writes or session
rebuilds are performed. A newly added tool changes the tool prefix once.

Plans are JSON only, stored outside the checkout at
$LUMI_DATA_DIR/winter-room/plans.json (0600). Model-created private plans, gifts
and diaries must never be added to Git. Saves require expected_revision and a
stable operation_id; matching retries reuse the receipt and conflicting writes
return 409. The shared front-end entry uses the default chat's room; tool stores
remain isolated by chat. Empty rooms are neutral and await the main model's own
choices. This adapter supports all bundled art and original score data; custom
external art URLs and scripts are not accepted.

The native chat menu's 冬日小屋 opens the original scene through the existing
HttpOnly companion-session cookie. Room documents, plan scripts and all assets
require the session. The session is scoped to this service, expires after two
hours and is renewed by the existing refresh button. Other companion services
retain their existing proxy behavior. Every 30 seconds and on visibility
changes, the room checks for a changed revision without requesting a model.

No required new environment variable. Set LUMI_WINTER_ROOM_ENABLED=false to
remove the tool and disable the private page. Existing plans remain on disk.
The date, previous-day timeline, locked future dates, gifts, mascot dialogue
and BGM rendering use the unmodified upstream room.js/music.js/synth.js.

Validation:
- node --test test/winter-room.test.js test/companion-pages.test.js
- SDK provider, route-resume and chat/wake/cache regressions
- In vendor/winter-room: node check.cjs
- Native iOS build and installation (build 80).
