[**English**](README.md) | [简体中文](README.zh-CN.md)

# Calendar Journal · 日迹

Calendar Journal is an open-source, self-hosted journal for daily writing, photo diaries, and travel memories. Write in Markdown, find your entries on a calendar, and keep the journal on a server you control.

[Project website](https://gbcdef.github.io/calendar-journal/en/?lang=en) · [Docker quick start](#quick-start) · [Android](#android-app) · [Contributing](#contributing)

[![License AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-blue)](LICENSE)
[![Project website deployment](https://github.com/gbcdef/calendar-journal/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/gbcdef/calendar-journal/actions/workflows/pages.yml)

![Desktop web app showing notebooks, an entry timeline, and a photo journal entry](site/assets/journal-small.webp)

<a name="手机桌面编辑与连续日历"></a><a name="在正文中放置媒体"></a><a name="照片时间与定位"></a><a name="旅行足迹"></a>

## What you can do

- **Keep a journal.** Organize entries into notebooks, browse by date, and find entries by text, tag, or place. Add photos, video, audio, and PDFs to Markdown entries.
- **Write on the web or on Android.** The web app works on desktop browsers and can be added to the home screen on mobile, including from Safari on iPhone. The web editor can keep drafts and new attachments through a connection loss. Android also lets you browse cached entries and write offline after your first sign-in. Edits sync when you reconnect, and conflicts preserve your local draft.
- **Revisit a trip.** Import GPX tracks into a separate travel library, replay routes on a map, and download the originals or a standalone interactive replay. The shared travel library requires a connection to your server.
- **Choose a language.** The website, web app, Android app, and travel player support Simplified Chinese and English. System mode uses Simplified Chinese when Chinese is your first system language and English otherwise. Choose a language without interrupting an active edit or changing its attachments.

<a name="全新部署"></a><a name="本地部署更新"></a>

## Quick start

On the computer that will run the journal, install Git and Docker with the Compose plugin. Run these commands from a shell as your regular user.

```sh
git clone https://github.com/gbcdef/calendar-journal.git
cd calendar-journal
(
  umask 077
  mkdir -p data
  printf 'APP_UID=%s\nAPP_GID=%s\n' "$(id -u)" "$(id -g)" > .env
)
docker compose build
docker compose run --rm -T web node server/cli.ts init
docker compose up -d --wait
```

Open <http://127.0.0.1:8717/> on that computer and sign in as `admin` with the password printed by `init`. Keep the password private and change it in the account menu. Run `init` only for a new instance. The administrator can create other accounts from the same menu.

Compose binds to loopback and stores data in `./data` by default. If the port is in use, set `PORT` in `.env` before starting and use that port in your browser. See the [deployment guide](deploy/README.md) for configuration, updates, and rollback.

<a name="备份与开发"></a><a name="备份及恢复"></a>

## Security and backups

- For access from another device, use an HTTPS reverse proxy that preserves the original `Host` header, and set `SECURE_COOKIE=1` in `.env`. Allow for large uploads when setting proxy limits and timeouts.
- Back up the entire `DATA_DIR` (default `./data`) while the service is stopped. It holds the SQLite database, media originals, travel files, and session key. Protect the directory and its backups. The app stores the database and media without application-level encryption. Use the full backup for recovery.
- If you lose the administrator password, run `docker compose exec web node server/cli.ts reset-admin` from a trusted host terminal and secure the newly printed password.
- Online map providers receive tile requests and IP addresses. Place searches send the search term and, when available, an approximate search area to [Photon](https://photon.komoot.io/). Travel replay also has a no-basemap mode.

## Android app

Install an APK built by your server administrator. Enter your instance's HTTPS URL and sign in with the same account you use on the web. See the [Android guide](mobile/README.md) for setup, offline sync, and build instructions.

<img src="site/assets/android-calendar.webp" alt="Android calendar with photo thumbnails and the selected day's entry" width="220">

## Day One ZIP

In the web sidebar, choose the Day One import option and upload an unencrypted Day One JSON 1.0 ZIP, with media if available. The upload limit is 8 GiB compressed, 16 GiB unpacked, and less than 128 MiB per JSON file. The web account menu can export journal entries and media as a Day One ZIP. Import in Day One's own apps still needs verification.

<a name="构建离线地点库"></a><a name="开发及命令行"></a>

See the [data tools guide](docs/data-tools.zh-CN.md) (Chinese) for command-line import, offline place indexing, and travel archive recovery.

## Contributing

Report bugs or suggest improvements in [GitHub Issues](https://github.com/gbcdef/calendar-journal/issues). For fixes and documentation changes, open a pull request. Use synthetic entries, media, and tracks when describing a bug or testing a change.

The web app uses React, Fastify, and SQLite with strict TypeScript on Node.js 24. GPX processing uses Rust, and the Android client uses Flutter. See the [project notes and test commands](docs/project-memory.md#验证入口) and the [Android build instructions](mobile/README.md#代码与构建).

<a name="许可证"></a>

## License

Calendar Journal's own code is licensed under [AGPL-3.0-only](LICENSE). See the [third-party notices](docs/third-party-notices.md) for dependencies, map resources, and other materials.
