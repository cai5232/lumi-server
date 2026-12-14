# AskToUnlock native app lock

Adapted from https://github.com/Elias-0202/AskToUnlock (PolyForm Noncommercial 1.0.0; original license and attribution retained in both vendors).

Native Lumi > existing 应用限制 entry now opens the Screen Time integration. Authorize individual Family Controls, select apps, name each app, sync. Stable monotonically allocated slots are never reused. Maximum 50 apps. Existing Shortcuts configuration remains available through 旧版快捷指令应用锁. Removing an app releases its local shield. 解除全部限制 releases both mechanisms; revoking Screen Time permission in iOS Settings is also available.

Main app, existing notification service, Shield Configuration, Shield Action and Device Activity Monitor share `group.com.cai5232.LumiPush.app-lock` and Family Controls entitlements. Development provisioning verified for all five targets. Existing notification sender identity and private-reasoning filtering preserved. API token uses the existing build-time injection, never source control. No new backend environment variables.

Backend `/api/lock/{apps,rules,state,do,request,emergency,ack}` uses existing push API Bearer authentication. Native lock state is independent `/data/ask-to-unlock.json` (atomic, mode 0600, serialized writes). Backend clock: Asia/Shanghai. Default lock 2h, unattended unlock request 10min, emergency 3x30min per app/day. Legacy explicit durations still work. No artificial extra model calls: pending requests and emergency reports appear in normal/autonomous request suffix; model can respond using `lock_app`. Autonomous controls honor existing user opt-in. Original legacy tools/tags route selected apps to native locks.

APNs uses existing delivery infrastructure with mutable-content locks payload; state committed first. Return `pending_device_ack` does not claim the phone has applied a shield. Foreground reconciliation repairs missed pushes, retains local locks on network failure, refreshes supported expired tokens and schedules expiration monitors. Deny retains original lock expiry and clears the request, never sends an unlock. Backend tick releases expired locks / unanswered requests every 30s. DeviceActivity monitoring is subject to iOS scheduling and minimum 15-minute interval; emergency default is 30min. APNs/Network outage can delay remote operations; local emergency escape remains available.

No model/persona/session/memory/compression changes. Only current-message suffix carries lock state; historical messages are not rewritten. No app is selected/locked automatically as part of installation.

Validation: 22 app-lock, tag-action, automatic-reply-exclusion and light-interaction tests passed. Signed arm64 build75 including all extensions passed. Native permission/picker/shield behavior must be confirmed on the user's physical iPhone after individual authorization; simulator cannot substitute for Screen Time enforcement.

Host HTTP integration additionally verifies routing before the existing Duetto /api proxy, auth denial, roster registration, lock/request/unlock roundtrip. Original chat-wake-chat system/tools/session cache regression passes. The older standalone cache-keepalive prefix assertion at line205 fails identically on pre-upgrade ce440f7 and this branch; left unchanged.
