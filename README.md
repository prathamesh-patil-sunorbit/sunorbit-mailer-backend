# SunOrbit Mailer: backend

The API behind the SunOrbit Mailer, the tool the sales team uses to send branded emails, quotations and follow-ups. It handles sign-in, templates, drafts, picture uploads, attached files, sending through Amazon SES, and the sent list.

The screens live in a separate repo: [sunorbit-mailer-frontend](https://github.com/prathamesh-patil-sunorbit/sunorbit-mailer-frontend). The browser only talks to the frontend, which passes every `/api/...` and `/uploads/...` request on to this backend. Sign-in cookies therefore stay on one address, and no CORS is needed.

Plain Node.js (`node:http`) with one dependency, nodemailer. No database: data is stored as files in `data/`.

## Set it up

You need Node.js 20.12 or newer.

    npm install
    cp .env.example .env      # Windows: copy .env.example .env

Fill in `.env`, then:

    npm run dev               # while developing (restarts on changes)
    npm start                 # for the real server

It listens on http://127.0.0.1:4000. `GET /health` returns `{"ok":true}` when it is running.

## Settings (`.env`)

| Setting | What it is |
| --- | --- |
| APP_PASSWORD | Password the sales team signs in with, 5 characters or more |
| SESSION_SECRET | Long random text, 32 characters or more |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS | The mail server that sends the emails: Google Workspace (smtp.gmail.com, 465, an app password), or Amazon SES SMTP |
| MAIL_FROM | Address clients see. With Gmail it must be SMTP_USER or one of its "Send mail as" addresses; with SES it must be verified in SES |
| HTTPS | Set to 1 when served over https |
| PORT, HOST | Where the API listens. Default `127.0.0.1:4000` |
| DATA_DIR | Optional. Folder for templates, pictures, drafts and files. Default: `data` |

`.env` and `data/` are never committed: `.env` holds passwords and `data/` holds client details.

## Where things are

- `src/server.js`: starts the server and adds security headers
- `src/routes.js`: every API route
- `src/auth.js`: password check, session cookie, rate limits
- `src/mail.js`: the SMTP connection
- `src/store.js`: storage. Change only this file to move to a database
- `assets/`: the logo and banner packed into every sent email
- `deploy/`: hosting on AWS EC2 (see below)

## API

| Method and path | What it does |
| --- | --- |
| GET /api/session | Whether you are signed in; if so, saved templates, settings and mail status |
| POST /api/login, POST /api/logout | Sign in and out |
| PUT, DELETE /api/templates/:id, /api/settings/:id and /api/drafts/:id | Save or delete a template, a setting or a draft |
| GET /api/drafts | Saved drafts, newest first |
| POST /api/upload | Upload a picture for the email: PNG, JPG or GIF (5 MB at most) |
| POST /api/attachments | Upload a file to attach, of any type. File name in the `X-File-Name` header |
| GET /api/attachments/:id | Open an attached file to check it. PDFs, pictures, video, audio and text show in the browser; other types download |
| GET /uploads/:name | An uploaded picture |
| POST /api/send | Send an email, with any attached files. If it came from a draft (`draftId`), that draft is removed |
| GET /api/sent | The last 200 sent emails |
| GET /health | Returns `{"ok":true}` when the backend is running |

Every request that changes something must carry the header `X-Mailer: 1`.

## Limits

- Everyone shares one password, so the sent list shows the name each person typed in Settings.
- Attached files: any type and any number, up to 25 MB together, the most Gmail can send in one email (about 35 MB once packed). Program and script files (.exe, .bat, .js and similar) are refused; zip them or share a link.
- 10 recipients per email and 60 emails an hour. This tool is for one-to-one sales emails, not bulk campaigns.
- Run one copy of the backend, because data is stored in files.

## Hosting on AWS EC2

See [deploy/DEPLOY.md](deploy/DEPLOY.md). Both repos are cloned side by side on one server (`/opt/sunorbit-mailer/backend` and `/opt/sunorbit-mailer/frontend`); `deploy/` has the pm2 setup, the Caddy (https) config and an update script for both.
