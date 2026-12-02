# Backups

OpenPacketLab keeps your work safe in two ways:

1. **On this device.** Every lab is saved locally every 15 seconds to 5 minutes while you edit,
   and before closing, updating or restoring. *File > Browse Backups* restores any version.
2. **Destinations.** Copies sent elsewhere, each on its own schedule: a folder or external drive,
   an SMB or NFS share, iCloud Drive (as a folder, on macOS), Amazon S3 and compatible
   storage (R2, B2, Wasabi, MinIO), Google Drive, OneDrive, Dropbox, WebDAV (Nextcloud, ownCloud,
   Box), SFTP, FTP/FTPS, any HTTP endpoint, and rclone's 70+ backends (desktop).

## Setting up a destination

*Backups > Destinations > Add Destination*, choose the kind, fill in the connection and click
**Test Connection**. Then pick a schedule. The presets are a good start:

| Preset | Schedule | Kept |
| --- | --- | --- |
| Nightly | 02:00 every day | the 30 newest |
| Hourly with history | every hour | 24 newest, plus one a day for 7 days, a week for 4 weeks, a month for 12 months |
| Weekly archive | Sundays 03:00 | one a week for 8 weeks, a month for 2 years, a year for 10 years |
| Every save | each time you save | the 50 newest |

Schedules can also be every few minutes up to every 30 days, daily, weekly on chosen days,
monthly (a day, or the last day), only manually, or a cron expression in local time
(`30 1 * * 1-5` is 1:30 on weekdays; `@daily`, `@weekly` and month and day names work too).

A run that was missed while the app was closed happens at the next start. A failed run is tried
again after 5, 10, 20 and up to 60 minutes. When a destination fails twice in a row, a red
**Backup failing** button stays in the toolbar until it works again, and you get a system
notification if you allowed them. On Android and iOS, backups also run in the background when the
system allows, optionally only on Wi-Fi or while charging.

## Compression and encryption

- **Compress** (on for new destinations) makes `.oplbackup` files, usually a fifth of the size.
  Turn it off to keep plain `.opl` files that any copy of OpenPacketLab opens directly.
- **Encrypt** (on for new destinations) protects the backup with your passphrase:
  XChaCha20-Poly1305 with a separate key for every file, derived by Argon2id (256 MiB, tuned to
  take about a second on your device). A meter warns about weak passphrases. The passphrase is
  stored only on this device, encrypted (see below). **Without it, nobody can open these backups,
  including you**, so keep it in your password manager. Turn Encrypt off to keep unencrypted copies.
- Destination passwords, keys and tokens are encrypted on the device: on desktop with a key held in
  the system keychain, in the browser with a key the browser can't export. The top of the
  destinations list says which applies.

## Checking backups

Every backup is unpacked and loaded in memory before it's sent, so a broken file is never
uploaded. With **Read back and check** (on by default), folders, S3 and WebDAV destinations also
read each file back after uploading and compare it. **Check the latest backup of this lab** fetches
the newest one and restores it in memory as a dry run.

## Restoring

- From this device: *File > Browse Backups*, then **Restore**.
- From a destination: open the `.opl` or `.oplbackup` file with *File > Open*. Encrypted backups
  ask for their password. A backup opens as a new, unsaved lab, so the backup file isn't changed.

## The file format

A plain backup is the lab itself (`.opl`, JSON). A compressed or encrypted backup is a small JSON
document with `"format": "openpacketlab-backup"`, a version number, the algorithm and key settings,
a key ID, and the data. Newer versions of the app read every older format, and exports use the same
format. The full specification, including how to decrypt a file without the app, is in
[backup-format.md](backup-format.md).
