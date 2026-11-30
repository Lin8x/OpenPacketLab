# Privacy

OpenPacketLab doesn't collect anything about you. There's no telemetry, analytics, ads or
tracking, and no account is needed.

## What leaves your device, and only when

| What | When | Where to |
| --- | --- | --- |
| A request for the latest release metadata | Once a day if update checks are on (Settings > About and updates) | GitHub. No ID, no data about you; your IP address is visible to GitHub as with any web request |
| Downloads of updates | When you update | GitHub |
| Your labs | Only if you turn on sync | The server you chose |
| Your labs | Only to backup destinations you add | Those destinations |
| Release metadata, from the server | Every 6 hours unless `OPL_UPDATE=off` | GitHub |

## On your device

Labs, local backups, settings and the sync outbox are stored on the device (app data folder, or
the browser's storage). Passwords and tokens for backup destinations are kept in a file only your
user can read (desktop) or in the browser's local storage (web). Logs stay on the device and are
scrubbed of addresses, emails, tokens and home folder names. **Copy diagnostics** in
*About and updates* copies only versions, platform and settings, for you to paste into an issue.

## On a sync server

The server stores your account name, a hash of your password (Argon2id), a hash of each device's
token with its name and last-seen time, and your labs' change history. Whoever runs the server can
read the labs. Remove your account with `openpacketlab-server user delete <name>`, which also
deletes everything synced to it.

## Crash reports

There's no automatic crash reporting. If something goes wrong, **Copy diagnostics** and a
prefilled GitHub issue are there for you to send, if you choose to.
