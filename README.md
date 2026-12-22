# Vita Stay Hostel Management ERP

A full-stack Enterprise Resource Planning (ERP) system for hostel and PG (Paying Guest) operators. Vita Stay centralizes property management, tenant lifecycle, rent collection, staff operations, complaints, visitors, inventory, and financial reporting in a single platform with role-based access for owners, supervisors, tenants, and staff.

---

## Features

### Property & Inventory
- **Multi-hostel management** — Create and manage multiple hostels with blocks, floors, amenities, and geo coordinates
- **Room & bed tracking** — Single, double, triple, and dormitory rooms with per-bed occupancy status
- **Vacant room search** — Filter available rooms by hostel, floor, and type
- **Inventory management** — Track stock levels, low-stock alerts, and adjustment transactions

### Tenant Operations
- **Tenant onboarding** — Register tenants with KYC details, emergency contacts, and document uploads
- **Bed assignments** — Assign and transfer beds with full assignment history
- **Move-out workflow** — Vacate beds and update room status automatically
- **Leave requests** — Tenants submit leave; supervisors approve or reject

### Finance
- **Rent billing** — Monthly rent invoices with due dates, partial payments, and penalties
- **Payment collection** — Record cash, UPI, card, bank, and online payments with receipts
- **Expense tracking** — Categorized expenses with bill uploads and approval workflow
- **Finance ledger** — Unified income/expense transaction log
- **Reports & exports** — Occupancy, rent collection, pending rent, expense, and Excel export

### Operations
- **Visitor management** — Pre-register visitors with ID proof, approval, and check-in/out
- **Complaints** — Tenant-submitted tickets with assignment, resolution timeline, and ratings
- **Maintenance** — Schedule and track room repairs with vendor and cost details
- **Notices & announcements** — Pin emergency notices; target by role or hostel
- **Staff management** — Attendance, leave requests, and role-based staff records

### Security & Administration
- **JWT authentication** — Access + refresh token flow with device tracking
- **Role-based access control (RBAC)** — Owner, supervisor, tenant, and staff roles
- **Account security** — Login history, account lock, password reset via OTP
- **Audit logging** — Track create/update/delete actions with before/after values
- **In-app notifications** — Per-user notification inbox with read/unread state
- **Rate limiting** — API throttling on auth and general endpoints

### Dashboards
- **Owner dashboard** — Portfolio-wide occupancy, revenue, and pending actions
- **Supervisor dashboard** — Hostel-scoped operations overview
- **Tenant dashboard** — Rent status, notices, and personal hostel info

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Backend API** | Node.js 18+, Express 4 |
| **ORM** | Sequelize 6 |
| **Database** | MySQL 8.0 |
| **Authentication** | JWT (access + refresh tokens), bcrypt |
| **Validation** | express-validator |
| **File uploads** | Multer |
| **Email** | Nodemailer (OTP, notifications) |
| **Reports** | ExcelJS, PDFKit |
| **Logging** | Winston |
| **Security** | Helmet, CORS, XSS-clean, express-rate-limit |
| **Frontend** | React 18, Vite, Material UI, Redux Toolkit, Chart.js |
| **Containerization** | Docker, Docker Compose |
| **Process manager (prod)** | PM2 |
| **Reverse proxy** | Nginx |
| **CI/CD** | GitHub Actions |

---

## Prerequisites

- **Node.js** >= 18.0.0
- **npm** >= 9
- **MySQL** 8.0+
- **Docker & Docker Compose** (optional, for containerized setup)

---

## Local Development Setup

### 1. Clone the repository

```bash
git clone https://github.com/your-org/nivas.git
cd nivas
```

### 2. Database setup

Create the MySQL database and apply the schema:

```bash
mysql -u root -p < backend/database/schema.sql
```

Or create a dedicated user:

```sql
CREATE USER 'nivas_user'@'localhost' IDENTIFIED BY 'nivas_pass';
GRANT ALL PRIVILEGES ON nivas_hostel.* TO 'nivas_user'@'localhost';
FLUSH PRIVILEGES;
```

### 3. Backend configuration

```bash
cd backend
cp .env.example .env
# Edit .env with your database credentials, JWT secrets, and SMTP settings
npm install
```

### 4. Seed sample data (optional)

```bash
npm run db:seed
```

> **Warning:** `db:seed` runs `sequelize.sync({ force: true })` and **drops all existing tables**. Use only in development.

### 5. Start the backend

```bash
# Development (with hot reload)
npm run dev

# Production
npm start
```

The API will be available at `http://localhost:5000`.

Verify with:

```bash
curl http://localhost:5000/api/health
```

### 6. Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

The frontend dev server runs at `http://localhost:5173`. Set `VITE_API_URL=http://localhost:5000/api` in `frontend/.env`.

### 7. Run tests

```bash
cd backend
npm test
```

---

## Docker Setup

Run the entire stack (MySQL, backend, frontend) with Docker Compose:

```bash
# From project root
cp backend/.env.example .env
# Set JWT_SECRET, JWT_REFRESH_SECRET, and DB passwords in .env

docker compose up -d --build
```

| Service | URL / Port |
|---------|------------|
| Frontend | http://localhost:80 |
| Backend API | http://localhost:5000 |
| MySQL | localhost:3306 |

Seed data after containers are healthy:

```bash
docker compose exec backend npm run db:seed
```

View logs:

```bash
docker compose logs -f backend
```

Stop the stack:

```bash
docker compose down
```

The API reads and writes AWS RDS. Uploads and logs stay in `./backend/uploads` and `./backend/logs`.

---

## Default Credentials

After running the seeder (`npm run db:seed`), use these accounts:

| Role | Email | Password |
|------|-------|----------|
| Owner | `owner@nivas.com` | `Admin@123` |
| Supervisor | `supervisor@nivas.com` | `Admin@123` |
| Tenant | `tenant@nivas.com` | `Admin@123` |

> Change all default passwords before deploying to production.

---

## API Overview

Base URL: `http://localhost:5000/api`

| Prefix | Description |
|--------|-------------|
| `/health` | Health check (public) |
| `/auth` | Login, logout, token refresh, profile, password management |
| `/dashboard` | Role-specific dashboards |
| `/hostels` | Hostel CRUD |
| `/rooms` | Room and bed management |
| `/tenants` | Tenant lifecycle |
| `/rent` | Rent invoices and payment collection |
| `/expenses` | Expense tracking |
| `/visitors` | Visitor registration and check-in/out |
| `/complaints` | Complaint tickets |
| `/maintenance` | Maintenance work orders |
| `/notices` | Announcements |
| `/staff` | Staff records, attendance, leave |
| `/inventory` | Inventory items and stock adjustments |
| `/reports` | Analytics and Excel export |
| `/settings` | System settings, notifications, user admin |

**Authentication:** Protected routes require `Authorization: Bearer <access_token>`.

**Response format:**

```json
{
  "success": true,
  "message": "Success",
  "data": { }
}
```

Paginated responses include a `pagination` object with `page`, `limit`, `total`, and `totalPages`.

Full endpoint reference: [docs/API.md](docs/API.md)

---

## Project Structure

```
nivas/
├── .github/
│   └── workflows/
│       ├── ci.yml                 # PR checks (tests + build)
│       └── deploy.yml             # Production deployment
├── backend/
│   ├── config/                    # App, database, logger config
│   ├── controllers/               # Route handlers
│   ├── database/
│   │   ├── schema.sql             # MySQL DDL (32 tables)
│   │   └── seeders/               # Development seed data
│   ├── helpers/                   # Audit, password, token utilities
│   ├── middleware/                # Auth, RBAC, upload, rate limit, validation
│   ├── models/                    # Sequelize models
│   ├── routes/                    # Express route definitions
│   ├── services/                  # Business logic (auth, dashboard, email)
│   ├── tests/                     # Jest + Supertest API tests
│   ├── uploads/                   # Uploaded files (gitignored)
│   ├── logs/                      # Application logs (gitignored)
│   ├── app.js                     # Express app setup
│   ├── server.js                  # HTTP server entry point
│   ├── Dockerfile
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/            # Reusable UI components
│   │   ├── hooks/                 # Custom React hooks
│   │   ├── layouts/               # Auth and dashboard layouts
│   │   ├── pages/                 # Route pages by module
│   │   ├── redux/                 # Global state (auth, theme, UI)
│   │   ├── services/              # API client and auth service
│   │   ├── styles/                # Global CSS and theme
│   │   └── utils/                 # Constants and helpers
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── vite.config.js
│   ├── .env.example
│   └── package.json
├── docs/
│   ├── API.md                     # REST API reference
│   ├── DEPLOYMENT.md              # Ubuntu production deployment
│   └── ER_DIAGRAM.md              # Database entity-relationship diagram
├── docker-compose.yml
├── .gitignore
└── README.md
```

---

## User Roles

| Role | Scope |
|------|-------|
| **Owner** | Full access across all hostels; settings, user management, financial reports |
| **Supervisor** | Manages assigned hostels — tenants, rent, staff, complaints, inventory |
| **Tenant** | Self-service — view rent, submit complaints/visitors, read notices |
| **Staff** | Limited read access — attendance, notices, maintenance visibility |

Supervisors are linked to hostels via the `supervisor_hostels` mapping table.

---

## Documentation

- [API Reference](docs/API.md) — All 86 REST endpoints with auth requirements
- [ER Diagram & Database Schema](docs/ER_DIAGRAM.md) — 32 tables with relationships and indexes
- [Production Deployment Guide](docs/DEPLOYMENT.md) — Ubuntu, MySQL, PM2, Nginx, SSL, CI/CD

---

## License

Proprietary — All rights reserved.
