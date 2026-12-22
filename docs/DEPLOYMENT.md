# Production Deployment Guide — Ubuntu Server

This guide covers deploying **Nivas Hostel Management ERP** on Ubuntu 22.04 LTS (or 24.04 LTS) with MySQL, Node.js, PM2, Nginx, and Let's Encrypt SSL. CI/CD is handled via GitHub Actions (see `.github/workflows/deploy.yml`).

---

## Table of Contents

1. [Server Requirements](#server-requirements)
2. [Initial Server Setup](#initial-server-setup)
3. [MySQL Setup](#mysql-setup)
4. [Application Deployment](#application-deployment)
5. [PM2 Process Manager](#pm2-process-manager)
6. [Nginx Reverse Proxy](#nginx-reverse-proxy)
7. [SSL with Let's Encrypt](#ssl-with-lets-encrypt)
8. [Environment Variables](#environment-variables)
9. [GitHub Actions CI/CD](#github-actions-cicd)
10. [Backup Strategy](#backup-strategy)
11. [Monitoring](#monitoring)
12. [Troubleshooting](#troubleshooting)

---

## Server Requirements

### Minimum (single hostel, < 100 tenants)

| Resource | Specification |
|----------|---------------|
| CPU | 2 vCPU |
| RAM | 4 GB |
| Storage | 40 GB SSD |
| OS | Ubuntu 22.04 / 24.04 LTS |
| Network | Static public IP, ports 80/443 open |

### Recommended (multi-hostel, production)

| Resource | Specification |
|----------|---------------|
| CPU | 4 vCPU |
| RAM | 8 GB |
| Storage | 100 GB SSD (+ separate volume for uploads/backups) |
| OS | Ubuntu 22.04 / 24.04 LTS |

### Software Versions

| Component | Version |
|-----------|---------|
| Node.js | 18.x or 20.x LTS |
| MySQL | 8.0+ |
| Nginx | 1.18+ |
| PM2 | Latest |
| Certbot | Latest |

---

## Initial Server Setup

SSH into your server and run:

```bash
# Update system packages
sudo apt update && sudo apt upgrade -y

# Install essential tools
sudo apt install -y curl git ufw fail2ban unzip

# Configure firewall
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable

# Create application user
sudo adduser --disabled-password --gecos "" nivas
sudo usermod -aG sudo nivas

# Create application directories
sudo mkdir -p /var/www/nivas
sudo mkdir -p /var/backups/nivas
sudo mkdir -p /var/log/nivas
sudo chown -R nivas:nivas /var/www/nivas /var/backups/nivas /var/log/nivas
```

---

## MySQL Setup

### Install MySQL 8.0

```bash
sudo apt install -y mysql-server
sudo mysql_secure_installation
```

### Create database and user

```bash
sudo mysql -u root -p
```

```sql
CREATE DATABASE nivas_hostel CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER 'nivas_user'@'localhost' IDENTIFIED BY 'STRONG_PASSWORD_HERE';
GRANT ALL PRIVILEGES ON nivas_hostel.* TO 'nivas_user'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```

### Apply schema

```bash
mysql -u nivas_user -p nivas_hostel < /var/www/nivas/backend/database/schema.sql
```

### MySQL hardening (production)

Edit `/etc/mysql/mysql.conf.d/mysqld.cnf`:

```ini
[mysqld]
bind-address = 127.0.0.1
max_connections = 200
innodb_buffer_pool_size = 1G
character-set-server = utf8mb4
collation-server = utf8mb4_unicode_ci
```

Restart MySQL:

```bash
sudo systemctl restart mysql
sudo systemctl enable mysql
```

---

## Application Deployment

### Install Node.js

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # Should show v20.x
npm -v
```

### Clone and configure

```bash
sudo -u nivas bash
cd /var/www/nivas
git clone https://github.com/your-org/nivas.git .
cd backend
cp .env.example .env
nano .env   # Configure production values (see Environment Variables section)
```

### Install dependencies and start

```bash
cd /var/www/nivas/backend
npm ci --only=production

# Create required directories
mkdir -p uploads logs
chmod 755 uploads logs

# Verify database connection
node -e "require('./models').sequelize.authenticate().then(() => console.log('DB OK')).catch(console.error)"
```

### Build frontend (when available)

```bash
cd /var/www/nivas/frontend
npm ci
npm run build
# Output: frontend/dist/
```

---

## PM2 Process Manager

### Install PM2 globally

```bash
sudo npm install -g pm2
```

### Create ecosystem file

Use `deploy/pm2/ecosystem.config.cjs` from this repo. It keeps one API process. A second process raises two rent invoices for the same month and splits uploaded files.

Create `/var/www/nivas/ecosystem.config.js`:

```javascript
module.exports = {
  apps: [
    {
      name: 'nivas-api',
      cwd: '/var/www/nivas/backend',
      script: 'server.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        PORT: 5000,
      },
      max_memory_restart: '512M',
      error_file: '/var/log/nivas/api-error.log',
      out_file: '/var/log/nivas/api-out.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
    },
  ],
};
```

### Start and persist across reboots

```bash
cd /var/www/nivas
pm2 start ecosystem.config.js
pm2 save
pm2 startup systemd -u nivas --hp /home/nivas
# Run the command PM2 outputs with sudo
```

### Useful PM2 commands

```bash
pm2 status
pm2 logs nivas-api
pm2 reload nivas-api    # Zero-downtime reload after deploy
pm2 monit
```

---

## Nginx Reverse Proxy

### Install Nginx

```bash
sudo apt install -y nginx
```

### Site configuration

Create `/etc/nginx/sites-available/nivas`:

```nginx
upstream nivas_backend {
    server 127.0.0.1:5000;
    keepalive 32;
}

# Rate limiting zones
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=30r/s;
limit_req_zone $binary_remote_addr zone=auth_limit:10m rate=5r/s;

server {
    listen 80;
    listen [::]:80;
    server_name nivas.example.com;

    # Redirect HTTP to HTTPS (enable after SSL setup)
    # return 301 https://$server_name$request_uri;

    client_max_body_size 15M;

    # Frontend static files
    root /var/www/nivas/frontend/dist;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # API proxy
    location /api/ {
        limit_req zone=api_limit burst=50 nodelay;

        proxy_pass http://nivas_backend;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 90s;
    }

    # Stricter rate limit on auth endpoints
    location /api/auth/login {
        limit_req zone=auth_limit burst=10 nodelay;
        proxy_pass http://nivas_backend;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Uploaded files served by backend
    location /uploads/ {
        proxy_pass http://nivas_backend;
        proxy_set_header Host $host;
        expires 30d;
        add_header Cache-Control "public, immutable";
    }

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
}
```

Enable the site:

```bash
sudo ln -s /etc/nginx/sites-available/nivas /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo systemctl enable nginx
```

---

## SSL with Let's Encrypt

### Install Certbot

```bash
sudo apt install -y certbot python3-certbot-nginx
```

### Obtain certificate

Ensure your domain DNS A record points to the server IP, then:

```bash
sudo certbot --nginx -d nivas.example.com
```

Certbot will automatically update the Nginx config for HTTPS.

### Auto-renewal

```bash
sudo certbot renew --dry-run
sudo systemctl status certbot.timer
```

After SSL is active, uncomment the HTTP→HTTPS redirect in the Nginx config.

### Post-SSL Nginx additions

Certbot adds SSL blocks automatically. Verify these settings exist:

```nginx
ssl_protocols TLSv1.2 TLSv1.3;
ssl_prefer_server_ciphers off;
add_header Strict-Transport-Security "max-age=63072000" always;
```

---

## Environment Variables

Create `/var/www/nivas/backend/.env` with production values:

```env
NODE_ENV=production
PORT=5000

# Database
DB_HOST=localhost
DB_PORT=3306
DB_NAME=nivas_hostel
DB_USER=nivas_user
DB_PASSWORD=<strong-db-password>

# JWT — generate with: openssl rand -base64 64
JWT_SECRET=<64-char-random-string>
JWT_REFRESH_SECRET=<64-char-random-string>
JWT_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# SMTP
SMTP_HOST=smtp.your-provider.com
SMTP_PORT=587
SMTP_USER=noreply@nivas.example.com
SMTP_PASS=<smtp-password>
SMTP_FROM=Nivas Hostel <noreply@nivas.example.com>

# App URLs
APP_URL=https://nivas.example.com
API_URL=https://nivas.example.com

# Uploads
UPLOAD_MAX_SIZE=10485760

# Security
BCRYPT_ROUNDS=12
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX=100
SESSION_TIMEOUT_MINUTES=30

# OTP
OTP_EXPIRES_MINUTES=10
```

### GitHub Actions secrets

Configure these in your repository **Settings → Secrets and variables → Actions**:

| Secret | Description |
|--------|-------------|
| `SSH_HOST` | Server IP or hostname |
| `SSH_USER` | Deploy user (`nivas`) |
| `SSH_PRIVATE_KEY` | Private key for SSH deploy |
| `SSH_PORT` | SSH port (default `22`) |
| `DEPLOY_PATH` | `/var/www/nivas` |

---

## GitHub Actions CI/CD

The deployment workflow is defined at `.github/workflows/deploy.yml`. It triggers on pushes to `main` after CI passes.

### Workflow overview

1. SSH into production server
2. Pull latest code from `main`
3. Install backend dependencies (`npm ci --only=production`)
4. Build frontend (`npm ci && npm run build`)
5. Reload PM2 with zero downtime
6. Run health check against `/api/health`

See the full workflow file: [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)

### Manual deployment

```bash
ssh nivas@your-server
cd /var/www/nivas
git pull origin main
cd backend && npm ci --only=production
cd ../frontend && npm ci && npm run build
pm2 reload nivas-api
curl -f http://localhost:5000/api/health
```

---

## Backup Strategy

### Automated MySQL backups

Create `/usr/local/bin/nivas-backup.sh`:

```bash
#!/bin/bash
set -euo pipefail

BACKUP_DIR="/var/backups/nivas"
DATE=$(date +%Y%m%d_%H%M%S)
DB_NAME="nivas_hostel"
DB_USER="nivas_user"
DB_PASS="YOUR_DB_PASSWORD"
RETENTION_DAYS=30

mkdir -p "$BACKUP_DIR/db" "$BACKUP_DIR/uploads"

# Database dump
mysqldump -u "$DB_USER" -p"$DB_PASS" \
  --single-transaction \
  --routines \
  --triggers \
  "$DB_NAME" | gzip > "$BACKUP_DIR/db/nivas_${DATE}.sql.gz"

# Uploads archive
tar -czf "$BACKUP_DIR/uploads/nivas_uploads_${DATE}.tar.gz" \
  -C /var/www/nivas/backend uploads/

# Remove backups older than retention period
find "$BACKUP_DIR/db" -name "*.sql.gz" -mtime +$RETENTION_DAYS -delete
find "$BACKUP_DIR/uploads" -name "*.tar.gz" -mtime +$RETENTION_DAYS -delete

echo "[$(date)] Backup completed: nivas_${DATE}"
```

```bash
sudo chmod +x /usr/local/bin/nivas-backup.sh
```

### Schedule with cron

```bash
sudo crontab -e
```

```cron
# Daily database + uploads backup at 2:00 AM IST
0 2 * * * /usr/local/bin/nivas-backup.sh >> /var/log/nivas/backup.log 2>&1
```

### Off-site backup (recommended)

Sync backups to S3 or another server:

```bash
# Example: AWS S3 sync (install awscli first)
aws s3 sync /var/backups/nivas s3://your-bucket/nivas-backups/ --delete
```

Add to cron after the local backup script.

### Restore procedure

```bash
# Restore database
gunzip -c /var/backups/nivas/db/nivas_YYYYMMDD_HHMMSS.sql.gz | mysql -u nivas_user -p nivas_hostel

# Restore uploads
tar -xzf /var/backups/nivas/uploads/nivas_uploads_YYYYMMDD_HHMMSS.tar.gz -C /var/www/nivas/backend/
```

---

## Monitoring

### Health checks

The API exposes a public health endpoint:

```bash
curl https://nivas.example.com/api/health
# Expected: {"success":true,"message":"Nivas API is running","timestamp":"..."}
```

### PM2 monitoring

```bash
pm2 status
pm2 logs nivas-api --lines 100
pm2 monit
```

### Log rotation

Create `/etc/logrotate.d/nivas`:

```
/var/log/nivas/*.log {
    daily
    missingok
    rotate 14
    compress
    delaycompress
    notifempty
    create 0640 nivas nivas
    sharedscripts
    postrotate
        pm2 reloadLogs
    endscript
}
```

### Uptime monitoring

Use an external service (UptimeRobot, Better Stack, or Pingdom) to monitor:

- `https://nivas.example.com/api/health` — every 5 minutes
- Alert on 2 consecutive failures

### System metrics

Install and configure `node_exporter` or use your cloud provider's monitoring dashboard for:

- CPU and memory utilization
- Disk usage (especially `/var/www/nivas/backend/uploads`)
- MySQL connections and slow queries

### MySQL slow query log

```ini
# /etc/mysql/mysql.conf.d/mysqld.cnf
slow_query_log = 1
slow_query_log_file = /var/log/mysql/slow.log
long_query_time = 2
```

### Fail2ban (SSH protection)

Fail2ban is installed during initial setup. Verify:

```bash
sudo fail2ban-client status sshd
```

---

## Troubleshooting

| Issue | Solution |
|-------|----------|
| 502 Bad Gateway | Check PM2: `pm2 status`; verify backend on port 5000 |
| Database connection refused | Verify MySQL running; check `.env` credentials |
| CORS errors | Set `APP_URL` to exact frontend origin (including `https://`) |
| Upload failures | Check `client_max_body_size` in Nginx; verify `uploads/` permissions |
| JWT errors after deploy | Ensure `JWT_SECRET` hasn't changed; users must re-login |
| SSL renewal failed | Run `sudo certbot renew --dry-run`; check DNS and port 80 |

### Log locations

| Log | Path |
|-----|------|
| API stdout/stderr | `/var/log/nivas/api-out.log`, `api-error.log` |
| Nginx access | `/var/log/nginx/access.log` |
| Nginx errors | `/var/log/nginx/error.log` |
| MySQL | `/var/log/mysql/error.log` |
| Backup script | `/var/log/nivas/backup.log` |

---

## Security Checklist

- [ ] Change all default seeder passwords
- [ ] Generate strong `JWT_SECRET` and `JWT_REFRESH_SECRET`
- [ ] MySQL bound to `127.0.0.1` only
- [ ] UFW enabled (ports 22, 80, 443 only)
- [ ] SSL/TLS enabled with HSTS
- [ ] `.env` file permissions: `chmod 600`
- [ ] Automated daily backups with off-site copy
- [ ] Fail2ban active for SSH
- [ ] Rate limiting enabled in Nginx and Express
- [ ] Regular `apt upgrade` schedule
