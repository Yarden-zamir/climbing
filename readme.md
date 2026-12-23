# Climbing App

> **The club runs on one Active Site** ([issue 58](https://github.com/Yarden-zamir/climbing/issues/58)). The app is in [club/](club/README.md), with its [Worker](worker/README.md) and the [scripts of the move](scripts/move/README.md). The rest of this page describes the old server. It keeps running at `climbing-old` as the way back until the club confirms the move. Then it goes.

A modern, animated web app for browsing climbing albums, managing crew, and sharing memes. Features beautiful transitions, real-time push notifications, PWA installation, and a modular FastAPI backend on DuckDB.

---

## Highlights

- **Visual Flowchart:** [Excalidraw diagram](https://link.excalidraw.com/readonly/AtAowLIPvMThzN3XHsEf) on the main page
- **Albums:** Browse, filter, and auto-refresh climbing albums with animated particle effects
- **Crew:** Track crew member progress, skills, achievements, and levels
- **Memes:** Upload and browse memes in a dedicated gallery
- **Push Notifications:** Real-time notifications for new albums, crew additions, and memes with device management
- **PWA Ready:** Installable app with offline support, service worker caching, and app shortcuts
- **Admin Panel:** Manage users, stats, notification broadcasts, and trigger metadata refresh (admin only)
- **Hybrid Auth:** Supports both Google OAuth (session) and JWT Bearer tokens for API/mobile
- **Animated UI:** Skeleton loading, blur/fade-in, typewriter text, and particle animations for real-time feedback
- **Responsive Design:** Modern, RTL-ready, accessible, and mobile-friendly
- **Production-ready:** Modular FastAPI backend, single-file DuckDB storage with daily backups, and a role and ownership permission system

---

## Quickstart

1. **Clone & Install**
    ```bash
    git clone github.com/yarden-zamir/climbing
    cd climbing
    uv sync
    ```
2. **Set Secret Key**
    ```bash
    echo "SECRET_KEY=$(openssl rand -hex 32)" > .env
    ```
3. **Run the Server**
    ```bash
    uv run uvicorn main:app --host 0.0.0.0 --port 8001 --reload
    ```
4. **Browse**
    - Open [http://localhost:8001](http://localhost:8001)

---

## Project Structure

```
climbing/
├── main.py                # FastAPI app entrypoint
├── routes/                # Modular API endpoints (albums, crew, memes, notifications, admin, etc.)
├── middleware/            # Custom middleware (case-insensitive, cache-busting, pretty JSON)
├── models/                # Pydantic models for API
├── utils/                 # Logging, metadata parsing, background tasks, export
├── scripts/               # CLI scripts (migrate, admin, export, VAPID key generation)
├── store.py               # DuckDB data layer (all entities), schema.sql holds the DDL
├── dates.py               # Album date parsing (Google Photos display dates)
├── sw.js                  # Service worker for PWA and push notifications
├── static/                # HTML, CSS, JS, images, PWA manifest
│   ├── manifest.json      # PWA manifest for installable app
│   ├── js/
│   │   ├── notifications.js    # Push notification management
│   │   ├── pwa-manager.js      # PWA installation prompts
│   │   └── notification-health-manager.js  # Notification debugging
│   └── ...
├── pyproject.toml         # Python dependencies
├── club/                  # The new app, one Active Site (club/README.md)
├── worker/                # Google Photos previews and Web Push for the sites (worker/README.md)
├── demo/                  # Public sample club (demo/README.md)
```

---

## Key Features

- **Albums:**
  - Add albums via Google Photos URL
  - Crew selection and instant DB update
  - "Learned something new?": a ⚡ button on each selected crew chip records skills and achievements gained in that album. The album URL is stored per item as its source (`skill_sources`, `achievement_sources` on the climber).
  - Album dates are parsed once on the server (`date_iso`); the "new album" badge and sorting use that value, so old albums never show as new
  - Animated auto-refresh with change detection (particles for add/delete/update)
  - Album metadata scraping and image proxying

- **Crew:**
  - Add/edit/delete crew members with skills, achievements, and images
  - Real-time updates and particle animations for changes
  - Team stats exclude "Is Etherial" members
  - "NEW" badge for climbers whose first climb (album date, not upload date) is within 14 days, with tooltip for the first climb date. Recomputed on album writes and hourly

- **Memes:**
  - Upload, browse, and delete memes in a responsive gallery
  - Masonry layout, image preview, and context menu for deletion

- **Push Notifications:**
  - Real-time notifications for new albums, crew additions, and memes
  - Device-based subscriptions with customizable preferences
  - Admin broadcast notifications and reliability monitoring
  - Automatic cleanup of expired/invalid subscriptions

- **PWA Features:**
  - Installable as native app on mobile and desktop
  - Offline-first architecture with service worker caching
  - App shortcuts for quick access to albums, crew, and adding content
  - Background sync and push notification support

- **Admin:**
  - View system stats, manage users, refresh album metadata
  - Notification management: broadcast messages, device statistics, reliability metrics
  - Permission system with roles (user, admin, pending)

- **Authentication:**
  - Google OAuth for web; sessions last 30 days and refresh on activity
  - JWT Bearer tokens for API/mobile (see `JWT_API_AUTH.md`)
  - Hybrid endpoints support both session and JWT
  - Signed-out users who try a write action get a "Sign in" toast; after login they return to the same page and the modal reopens (`static/js/api.js`: `apiFetch`, `showToast`, `authManager.requireAuth`)

- **Backend:**
  - Modular FastAPI app (routes, middleware, models, utils)
  - One DuckDB file for all data (`store.py`, schema in `schema.sql`): climbers, albums, locations, users, ownership, images, push devices, API tokens
  - Derived facts stay derived: climb counts, levels, "new" climbers and per-user creation counts are computed in queries, never stored
  - Daily snapshot into `backups/` next to the database (14 kept); the admin panel downloads a snapshot on demand
  - `tests/` runs the whole HTTP surface against a temporary database (`uv run pytest`)

---

## Compose backups and checks

Kitshn backs up the Compose data folder when the installation enables backups. Keep its default pause so the database and write-ahead log stay consistent. A custom dump command skips that pause. Only the application process owns the writable DuckDB file.

The app also makes its own daily snapshots in `/data/backups`. Two manual Kitshn Actions require `control` on the production card.

```sh
kitshn do <card> health
kitshn do <card> check_snapshot max_hours=26
```

The first checks the app through its Unix socket. The second opens the newest local snapshot read-only and checks its age and schema. Set the age limit from 1 to 336 hours. Neither check reads member records into the log. Check Kitshn backup history separately with `kitshn op backup.list '{"cardId":"<card>"}'`.

## API & Scripts

- **API:**
  - `/api/crew` — Crew management (CRUD, skills, achievements)
  - `/api/albums` — Album management (submit, edit crew, enriched listing)
  - `/api/memes` — Meme gallery (list, upload, delete)
  - `/api/notifications` — Push notification subscriptions, device management, preferences
  - `/api/admin` — Admin stats, metadata refresh, notification broadcasts
  - `/api/auth` — Auth endpoints (login, user info, JWT)
  - `/api/utilities` — Health check, image endpoints
  - See `JWT_API_AUTH.md` for JWT usage and hybrid auth

- **Scripts:**
  - `scripts/enrich_locations.py` — Fill missing location data from `data/locations_enrichment.json` (dry run by default, `--apply` to write)
  - `scripts/migrate_redis_to_duckdb.py` — One-off import of the legacy Redis data (also runs on first start when the database is empty)
  - `scripts/make_admin.py <email>` — Promote user to admin
  - `scripts/list_users.py` — List all users
  - `scripts/generate_vapid_keys.py` — Generate VAPID keys for push notifications

---

## Push Notifications Setup

To enable push notifications, you'll need to generate VAPID keys:

```bash
# Generate VAPID keys for push notifications
uv run python scripts/generate_vapid_keys.py

# Keys will be saved to private_key.pem and public_key.pem
# The app will automatically detect and use them
```

Push notifications work automatically once VAPID keys are configured. Users can:
- Subscribe to notifications from the browser
- Manage device subscriptions and preferences
- Receive real-time updates for new albums, crew members, and memes

Admins can:
- View notification statistics and device breakdowns
- Send broadcast notifications to all users
- Monitor notification delivery reliability

---

## Deployment

The [checks](.github/workflows/check.yml) cover the new club, its Worker, Python, browser flows and the demo site. The [deployment workflow](.github/workflows/kitshn.yml) runs on the [production branch](https://github.com/Yarden-zamir/climbing/tree/main). Separate runners deploy the old server and then the [sites with their Worker](demo/README.md#deployment-isolation). Only the runner of the old server receives the GitHub production settings.

## Customization

- **Styles:** Edit `static/css/styles.css`
- **Text Effects:** Edit `static/js/albums.js` (typewriter, particles)
- **Add Data:** Use web UI or scripts for crew/albums/memes

---

## Accessibility & Performance

- Respects `prefers-reduced-motion` for accessibility
- Fast, responsive, and works on all modern browsers
- Single-file DuckDB storage, one query per page

---

## License

MIT

---

## Credits

- [FastAPI](https://fastapi.tiangolo.com/)
- [Uvicorn](https://www.uvicorn.org/)
- [DuckDB](https://duckdb.org/)
- [Excalidraw](https://excalidraw.com/)
- [Google Photos](https://photos.google.com/)
- [Poppins font](https://fonts.google.com/specimen/Poppins)
