# Putting SunOrbit Mailer on an EC2 server

Everything runs on one EC2 server. No database is needed: templates, settings, the sent list and pictures are files in `backend/data`, on the server's disk.

    Browser ──https──> Caddy (ports 80/443) ──> frontend (127.0.0.1:3000) ──> backend (127.0.0.1:4000) ──> Gmail (Google Workspace)
                                                                                   └── backend/data (files)

Only Caddy can be reached from the internet. The frontend and backend listen on 127.0.0.1 only.

## On a server that already runs other apps and Nginx

Steps 1 to 7 below set up a fresh server with Caddy. On a shared server that already runs Nginx (for example the one with Plinth, PropTech and Token in `/var/www`), do this instead:

1. **Folder:** `sudo mkdir -p /var/www/SunOrbit-Mailer && sudo chown ubuntu:ubuntu /var/www/SunOrbit-Mailer`, then clone both repos into it (step 3).
2. **Free ports:** 3000 and 4000 are often taken. Check two free ones (no output means free):

       sudo ss -ltnp | grep -E ':(3410|4410) '

   In `backend/.env` set `PORT=4410` and `WEB_PORT=3410`. Create `frontend/.env` with `BACKEND_URL=http://127.0.0.1:4410`.
3. **Start:** `./backend/deploy/update.sh`, then `pm2 save`. Skip `pm2 startup` if pm2 already starts on boot for the other apps.
4. **Nginx, not Caddy:** follow the comments at the top of `deploy/nginx.conf` (copy it into `sites-available`, link it, `nginx -t`, reload), then `sudo certbot --nginx -d <your-domain>` for https.
5. Set `HTTPS=1` in `backend/.env`, then `pm2 restart sunorbit-mailer-backend`.

Do not install Caddy on such a server: it would fight Nginx for ports 80 and 443.

## 1. Create the server (AWS console)

| Setting | Value |
| --- | --- |
| Region | Asia Pacific (Mumbai) ap-south-1 |
| Image | Ubuntu Server 24.04 LTS |
| Type | t3.small (2 GB memory; building the frontend needs it) |
| Disk | 20 GB gp3 |
| Key pair | Create one and keep the .pem file safe |
| Security group | SSH (22) from **your IP only**; HTTP (80) and HTTPS (443) from anywhere |

Then:

1. **Elastic IP:** EC2 > Elastic IPs > Allocate, then Associate it with the server. The address no longer changes when the server restarts.
2. **Domain:** at your DNS provider, add an A record, for example `mailer.sunorbit.in`, pointing to the Elastic IP.

## 2. Install the software (on the server)

    ssh -i your-key.pem ubuntu@<elastic-ip>

    # Node.js 24 LTS
    curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
    sudo apt-get install -y nodejs

    # pm2, which keeps both programs running
    sudo npm install -g pm2

    # Caddy, which handles https
    sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
    sudo apt-get update && sudo apt-get install -y caddy

    sudo mkdir -p /opt/sunorbit-mailer && sudo chown ubuntu:ubuntu /opt/sunorbit-mailer

## 3. Get the code (on the server)

The code lives in two private GitHub repos. Clone them side by side:

    # GitHub CLI, to sign in to the private repos
    sudo apt-get install -y gh
    gh auth login                            # choose GitHub.com, HTTPS, and sign in with a browser code

    cd /opt/sunorbit-mailer
    gh repo clone prathamesh-patil-sunorbit/sunorbit-mailer-backend backend
    gh repo clone prathamesh-patil-sunorbit/sunorbit-mailer-frontend frontend

You now have `/opt/sunorbit-mailer/backend` and `/opt/sunorbit-mailer/frontend`.

The settings file is not in Git. Copy it from your laptop:

    scp -i your-key.pem backend/.env ubuntu@<elastic-ip>:/opt/sunorbit-mailer/backend/.env

To bring along the templates, pictures and drafts you already have on your laptop:

    rsync -av -e "ssh -i your-key.pem" backend/data/ ubuntu@<elastic-ip>:/opt/sunorbit-mailer/backend/data/

## 4. Settings on the server

    cd /opt/sunorbit-mailer
    chmod 600 backend/.env
    nano backend/.env

Change `HTTPS=0` to `HTTPS=1`. Keep `HOST=127.0.0.1` and `PORT=4000`. Everything else (the mail details, the password) stays as it is.

## 5. Start it

    cd /opt/sunorbit-mailer
    ./backend/deploy/update.sh

    # start both programs again after a reboot
    pm2 startup systemd      # then run the command it prints
    pm2 save

Check that it runs:

    curl -s http://127.0.0.1:4000/health     # {"ok":true}
    pm2 status                               # both "online"

## 6. Turn on https

    nano backend/deploy/Caddyfile            # change mailer.sunorbit.in to your domain
    sudo cp backend/deploy/Caddyfile /etc/caddy/Caddyfile
    sudo systemctl reload caddy

Caddy fetches the certificate by itself within a minute. Open `https://<your-domain>`, sign in, and use **Send me a test**.

## 7. Daily backups

EC2 > Lifecycle Manager > Create lifecycle policy:

- Target: the server's volume (add a tag such as `Backup=mailer` to the volume first)
- Every 24 hours, keep the last 7 snapshots

A snapshot holds the whole disk, including `backend/data`.

## Updating later

Push your changes to GitHub, then on the server:

    cd /opt/sunorbit-mailer
    git -C backend pull && git -C frontend pull
    ./backend/deploy/update.sh

`git pull` never touches `backend/.env` or `backend/data`: neither is in Git.

## When something is wrong

| Problem | Look at |
| --- | --- |
| Page does not open | `sudo systemctl status caddy`, `sudo journalctl -u caddy -n 50` |
| "The mailer cannot start" | `pm2 logs sunorbit-mailer-backend --lines 50` |
| Page errors | `pm2 logs sunorbit-mailer-frontend --lines 50` |
| Emails refused | The backend log. Gmail: check the app password and that 2-Step Verification is on for hello@sunorbit.in. SES: check that `MAIL_FROM` is verified and SES is out of sandbox mode |
| Certificate not issued | The DNS A record must point to the Elastic IP, and ports 80 and 443 must be open |

## Before the team uses it

- Turn on DKIM signing for sunorbit.in in the Google Admin console (Apps > Google Workspace > Gmail > Authenticate email), so emails are less likely to land in spam.
- Check that SPF and DMARC are set for sunorbit.in.
- Keep SSH open to your IP only.
