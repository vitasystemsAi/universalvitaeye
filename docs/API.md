# Nivas Hostel ERP — REST API Reference

Complete REST API documentation for the **Nivas Hostel Management ERP** backend.

| Property | Value |
|----------|-------|
| Base URL (local) | `http://localhost:5000/api` |
| Base URL (production) | `https://your-domain.com/api` |
| Content-Type | `application/json` (unless noted for file uploads) |
| Authentication | JWT Bearer token |

---

## Table of Contents

1. [Conventions](#conventions)
2. [Authentication](#authentication)
3. [Health](#health)
4. [Dashboard](#dashboard)
5. [Hostels](#hostels)
6. [Rooms](#rooms)
7. [Tenants](#tenants)
8. [Rent & Payments](#rent--payments)
9. [Expenses](#expenses)
10. [Visitors](#visitors)
11. [Complaints](#complaints)
12. [Maintenance](#maintenance)
13. [Notices](#notices)
14. [Staff](#staff)
15. [Inventory](#inventory)
16. [Reports](#reports)
17. [Settings & Notifications](#settings--notifications)
18. [Error Codes](#error-codes)

---

## Conventions

### Response Envelope

All JSON responses follow this structure:

**Success:**

```json
{
  "success": true,
  "message": "Success",
  "data": { }
}
```

**Paginated success:**

```json
{
  "success": true,
  "message": "Success",
  "data": [ ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 42,
    "totalPages": 5
  }
}
```

**Error:**

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    { "msg": "Valid email is required", "param": "email", "location": "body" }
  ]
}
```

### Common Query Parameters

Most list endpoints support:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `page` | integer | `1` | Page number (1-based) |
| `limit` | integer | `10` | Items per page (max 100) |
| `sortBy` | string | varies | Sort field (endpoint-specific) |
| `sortOrder` | string | `DESC` | `ASC` or `DESC` |
| `search` | string | — | Full-text search (where supported) |
| `hostelId` | integer | — | Filter by hostel |
| `startDate` | date | — | Start of date range (`YYYY-MM-DD`) |
| `endDate` | date | — | End of date range (`YYYY-MM-DD`) |

### Authorization Header

```
Authorization: Bearer <access_token>
```

### Roles

| Role | Description |
|------|-------------|
| `owner` | Full system access |
| `supervisor` | Manages assigned hostels |
| `tenant` | Self-service tenant portal |
| `staff` | Limited operational access |

### Multipart Uploads

Endpoints accepting files use `Content-Type: multipart/form-data`. File fields are noted per endpoint.

---

## Authentication

Base path: `/auth`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| POST | `/login` | No | — | Authenticate and receive tokens |
| POST | `/refresh` | No | — | Refresh access token |
| POST | `/forgot-password` | No | — | Send password-reset OTP to email |
| POST | `/reset-password` | No | — | Reset password with OTP |
| POST | `/logout` | Yes | All | Revoke refresh token |
| GET | `/profile` | Yes | All | Get current user profile |
| POST | `/change-password` | Yes | All | Change password (requires current password) |
| GET | `/login-history` | Yes | All | Paginated login history for current user |

### POST `/auth/login`

Rate-limited. Returns access and refresh tokens.

**Request body:**

```json
{
  "email": "owner@nivas.com",
  "password": "Admin@123",
  "rememberMe": false
}
```

**Response `200`:**

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "user": {
      "id": 1,
      "email": "owner@nivas.com",
      "role": "owner",
      "first_name": "Rajesh",
      "last_name": "Kumar"
    },
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs...",
    "expiresIn": "15m"
  }
}
```

### POST `/auth/refresh`

**Request body:**

```json
{
  "refreshToken": "<refresh_token>"
}
```

**Response `200`:**

```json
{
  "success": true,
  "message": "Token refreshed",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "expiresIn": "15m"
  }
}
```

### POST `/auth/forgot-password`

**Request body:**

```json
{
  "email": "user@example.com"
}
```

Always returns a generic success message to prevent email enumeration.

### POST `/auth/reset-password`

**Request body:**

```json
{
  "email": "user@example.com",
  "otp": "123456",
  "newPassword": "NewSecure@123"
}
```

### POST `/auth/change-password`

**Request body:**

```json
{
  "currentPassword": "Admin@123",
  "newPassword": "NewSecure@123"
}
```

### POST `/auth/logout`

**Request body:**

```json
{
  "refreshToken": "<refresh_token>"
}
```

### GET `/auth/profile`

Returns user profile with role-specific data (`tenant`, `staff` associations when applicable).

### GET `/auth/login-history`

**Query:** `page`, `limit`

---

## Health

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/health` | No | API health check |

**Response `200`:**

```json
{
  "success": true,
  "message": "Nivas API is running",
  "timestamp": "2026-07-02T10:00:00.000Z"
}
```

---

## Dashboard

Base path: `/dashboard`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| GET | `/owner` | Yes | `owner` | Portfolio-wide KPIs and summaries |
| GET | `/supervisor` | Yes | `owner`, `supervisor` | Hostel-scoped operations dashboard |
| GET | `/tenant` | Yes | `tenant` | Tenant self-service dashboard |

### GET `/dashboard/supervisor`

**Query:** `hostelId` (optional — defaults to first assigned hostel)

---

## Hostels

Base path: `/hostels`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| GET | `/` | Yes | `owner`, `supervisor` | List hostels |
| GET | `/:id` | Yes | `owner`, `supervisor` | Get hostel by ID |
| POST | `/` | Yes | `owner` | Create hostel |
| PUT | `/:id` | Yes | `owner`, `supervisor` | Update hostel |
| DELETE | `/:id` | Yes | `owner` | Delete hostel |

### POST `/hostels`

**Content-Type:** `multipart/form-data`

**Fields:**

| Field | Required | Type | Description |
|-------|----------|------|-------------|
| `name` | Yes | string | Hostel name |
| `address` | Yes | string | Street address |
| `city` | Yes | string | City |
| `state` | Yes | string | State |
| `pincode` | Yes | string | Postal code |
| `code` | No | string | Unique hostel code |
| `description` | No | string | Description |
| `total_floors` | No | integer | Number of floors |
| `capacity` | No | integer | Total capacity |
| `amenities` | No | JSON array | List of amenities |
| `electricity_charge` | No | decimal | Monthly electricity charge |
| `water_charge` | No | decimal | Monthly water charge |
| `security_deposit` | No | decimal | Default security deposit |
| `contact_phone` | No | string | Contact phone |
| `contact_email` | No | string | Contact email |
| `images` | No | file[] | Up to 10 images |

**Query (GET `/`):** `page`, `limit`, `search`, `sortBy`, `sortOrder`

---

## Rooms

Base path: `/rooms`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| GET | `/vacant` | Yes | `owner`, `supervisor` | List vacant rooms with available beds |
| GET | `/` | Yes | `owner`, `supervisor` | List rooms |
| GET | `/:id` | Yes | `owner`, `supervisor` | Get room with beds |
| POST | `/` | Yes | `owner`, `supervisor` | Create room (auto-creates beds) |
| PUT | `/:id` | Yes | `owner`, `supervisor` | Update room |
| DELETE | `/:id` | Yes | `owner`, `supervisor` | Delete room |

### GET `/rooms/vacant`

**Query:** `hostelId` (required)

### POST `/rooms`

**Content-Type:** `multipart/form-data`

**Fields:**

| Field | Required | Type | Description |
|-------|----------|------|-------------|
| `hostel_id` | Yes | integer | Hostel ID |
| `room_number` | Yes | string | Room number (unique per hostel) |
| `floor` | Yes | integer | Floor number |
| `room_type` | Yes | enum | `single`, `double`, `triple`, `dormitory` |
| `rent` | Yes | decimal | Monthly rent |
| `block_id` | No | integer | Block ID |
| `is_ac` | No | boolean | AC room flag |
| `sharing_type` | No | integer | Required for dormitory (default 6) |
| `description` | No | string | Room description |
| `images` | No | file[] | Up to 5 images |

**Query (GET `/`):** `hostelId`, `status`, `floor`, `search`, `page`, `limit`, `sortBy`, `sortOrder`

---

## Tenants

Base path: `/tenants`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| GET | `/` | Yes | `owner`, `supervisor` | List tenants |
| GET | `/:id` | Yes | `owner`, `supervisor`, `tenant` | Get tenant details |
| POST | `/` | Yes | `owner`, `supervisor` | Register tenant and assign bed |
| PUT | `/:id` | Yes | `owner`, `supervisor` | Update tenant |
| POST | `/:id/move-out` | Yes | `owner`, `supervisor` | Process tenant move-out |
| DELETE | `/:id` | Yes | `owner` | Delete tenant |

### POST `/tenants`

Creates a user account, tenant profile, bed assignment, and optional first rent invoice.

**Request body:**

```json
{
  "email": "newtenant@example.com",
  "password": "Tenant@123",
  "first_name": "Ravi",
  "last_name": "Singh",
  "phone": "9876543210",
  "hostel_id": 1,
  "room_id": 2,
  "bed_id": 3,
  "monthly_rent": 8000,
  "deposit_amount": 10000,
  "move_in_date": "2026-07-01",
  "aadhar": "1234-5678-9012",
  "emergency_contact_name": "Parent Name",
  "emergency_contact_phone": "9876543299"
}
```

### POST `/tenants/:id/move-out`

**Request body:**

```json
{
  "move_out_date": "2026-07-15"
}
```

Vacates bed, updates room status, and closes active bed assignment.

**Query (GET `/`):** `hostelId`, `status`, `roomId`, `page`, `limit`, `sortBy`, `sortOrder`

---

## Rent & Payments

Base path: `/rent`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| GET | `/pending` | Yes | `owner`, `supervisor` | List pending/partial/overdue payments |
| GET | `/` | Yes | `owner`, `supervisor`, `tenant` | List rent payments |
| GET | `/:id` | Yes | `owner`, `supervisor`, `tenant` | Get payment details |
| POST | `/` | Yes | `owner`, `supervisor` | Create rent invoice |
| POST | `/:id/collect` | Yes | `owner`, `supervisor` | Record payment collection |

### POST `/rent`

**Request body:**

```json
{
  "tenant_id": 1,
  "amount": 8000,
  "due_date": "2026-08-05",
  "month_year": "2026-07",
  "penalty_amount": 0,
  "discount_amount": 0,
  "notes": "July rent"
}
```

### POST `/rent/:id/collect`

Records payment and creates a finance transaction (income).

**Request body:**

```json
{
  "paid_amount": 8000,
  "payment_method": "upi",
  "payment_reference": "UPI123456789",
  "paid_date": "2026-07-03"
}
```

**Payment methods:** `cash`, `upi`, `card`, `bank`, `online`

**Query (GET `/`):** `hostelId`, `tenantId`, `status`, `monthYear`, `page`, `limit`, `sortBy`, `sortOrder`

**Query (GET `/pending`):** `hostelId`

---

## Expenses

Base path: `/expenses`

All endpoints require `owner` or `supervisor` role.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/` | Yes | List expenses |
| GET | `/:id` | Yes | Get expense |
| POST | `/` | Yes | Create expense |
| PUT | `/:id` | Yes | Update expense |
| DELETE | `/:id` | Yes | Delete expense |

### POST `/expenses`

**Content-Type:** `multipart/form-data`

**Fields:**

| Field | Required | Type | Description |
|-------|----------|------|-------------|
| `hostel_id` | Yes | integer | Hostel ID |
| `category` | Yes | enum | `electricity`, `water`, `internet`, `food`, `maintenance`, `salary`, `fuel`, `cleaning`, `purchase`, `other` |
| `amount` | Yes | decimal | Expense amount |
| `expense_date` | Yes | date | Date of expense |
| `description` | No | string | Description |
| `vendor` | No | string | Vendor name |
| `payment_method` | No | enum | `cash`, `upi`, `card`, `bank`, `cheque` |
| `reference_number` | No | string | Payment reference |
| `bill` | No | file | Bill/receipt upload |

**Query (GET `/`):** `hostelId`, `category`, `page`, `limit`, `search`, `sortBy`, `sortOrder`

---

## Visitors

Base path: `/visitors`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| GET | `/` | Yes | `owner`, `supervisor`, `tenant` | List visitors |
| GET | `/:id` | Yes | `owner`, `supervisor`, `tenant` | Get visitor |
| POST | `/` | Yes | `owner`, `supervisor`, `tenant` | Register visitor |
| PUT | `/:id` | Yes | `owner`, `supervisor` | Update visitor |
| POST | `/:id/approve` | Yes | `owner`, `supervisor` | Approve visitor entry |
| POST | `/:id/checkout` | Yes | `owner`, `supervisor` | Check out visitor |
| DELETE | `/:id` | Yes | `owner`, `supervisor` | Delete visitor |

### POST `/visitors`

**Content-Type:** `multipart/form-data`

**Fields:**

| Field | Required | Type |
|-------|----------|------|
| `hostel_id` | Yes | integer |
| `tenant_id` | Yes | integer |
| `name` | Yes | string |
| `phone` | Yes | string |
| `id_proof_type` | Yes | enum (`aadhar`, `pan`, `passport`, `driving_license`, `voter_id`, `other`) |
| `id_proof_number` | Yes | string |
| `purpose` | Yes | string |
| `email` | No | string |
| `room_id` | No | integer |
| `photo` | No | file |

**Query (GET `/`):** `hostelId`, `tenantId`, `status`, `search`, `page`, `limit`

---

## Complaints

Base path: `/complaints`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| GET | `/` | Yes | `owner`, `supervisor`, `tenant` | List complaints |
| GET | `/:id` | Yes | `owner`, `supervisor`, `tenant` | Get complaint with timeline |
| POST | `/` | Yes | `owner`, `supervisor`, `tenant` | Create complaint |
| PUT | `/:id` | Yes | `owner`, `supervisor` | Update complaint |
| POST | `/:id/assign` | Yes | `owner`, `supervisor` | Assign to staff member |
| POST | `/:id/resolve` | Yes | `owner`, `supervisor` | Resolve complaint |
| DELETE | `/:id` | Yes | `owner`, `supervisor` | Delete complaint |

### POST `/complaints`

**Content-Type:** `multipart/form-data`

**Fields:**

| Field | Required | Type |
|-------|----------|------|
| `hostel_id` | Yes | integer |
| `tenant_id` | Yes | integer |
| `title` | Yes | string |
| `description` | Yes | string |
| `category` | No | enum (`room`, `electric`, `plumbing`, `cleaning`, `food`, `security`, `other`) |
| `priority` | No | enum (`low`, `medium`, `high`, `urgent`) |
| `room_id` | No | integer |
| `images` | No | file[] (up to 5) |

### POST `/complaints/:id/assign`

```json
{
  "assigned_to": 5
}
```

### POST `/complaints/:id/resolve`

```json
{
  "resolution": "Plumber fixed the leak. Verified by tenant."
}
```

**Query (GET `/`):** `hostelId`, `tenantId`, `status`, `priority`, `search`, `page`, `limit`

---

## Maintenance

Base path: `/maintenance`

All endpoints require `owner` or `supervisor` role.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/` | Yes | List maintenance work orders |
| GET | `/:id` | Yes | Get work order |
| POST | `/` | Yes | Create work order |
| PUT | `/:id` | Yes | Update work order |
| DELETE | `/:id` | Yes | Delete work order |

### POST `/maintenance`

**Content-Type:** `multipart/form-data`

**Fields:**

| Field | Required | Type |
|-------|----------|------|
| `hostel_id` | Yes | integer |
| `type` | Yes | enum (`room_repair`, `electric`, `plumbing`, `painting`, `furniture`, `other`) |
| `title` | Yes | string |
| `description` | No | string |
| `priority` | No | enum (`low`, `medium`, `high`, `urgent`) |
| `room_id` | No | integer |
| `vendor` | No | string |
| `cost` | No | decimal |
| `scheduled_date` | No | date |
| `assigned_to` | No | integer (user ID) |
| `images` | No | file[] (up to 5) |

**Query (GET `/`):** `hostelId`, `status`, `search`, `page`, `limit`

---

## Notices

Base path: `/notices`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| GET | `/` | Yes | All roles | List notices |
| GET | `/:id` | Yes | All roles | Get notice |
| POST | `/` | Yes | `owner`, `supervisor` | Create notice |
| PUT | `/:id` | Yes | `owner`, `supervisor` | Update notice |
| DELETE | `/:id` | Yes | `owner`, `supervisor` | Delete notice |

### POST `/notices`

```json
{
  "hostel_id": 1,
  "title": "Water supply maintenance",
  "content": "Water will be unavailable from 10 AM to 2 PM.",
  "type": "announcement",
  "is_emergency": false,
  "is_pinned": true,
  "event_date": "2026-07-10",
  "expires_at": "2026-07-15T23:59:59",
  "target_roles": ["tenant", "staff"]
}
```

**Notice types:** `announcement`, `emergency`, `event`, `festival`, `general`

**Query (GET `/`):** `hostelId`, `page`, `limit`, `search`

---

## Staff

Base path: `/staff`

All endpoints require `owner` or `supervisor` role.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/attendance` | Yes | List attendance records |
| POST | `/attendance` | Yes | Mark or update attendance |
| POST | `/leave` | Yes | Submit staff leave request |
| GET | `/` | Yes | List staff |
| GET | `/:id` | Yes | Get staff member |
| POST | `/` | Yes | Create staff member |
| PUT | `/:id` | Yes | Update staff |
| DELETE | `/:id` | Yes | Delete staff |

### POST `/staff`

Creates a linked user account.

```json
{
  "email": "staff@nivas.com",
  "password": "Staff@123",
  "first_name": "Suresh",
  "last_name": "Reddy",
  "phone": "9876543213",
  "hostel_id": 1,
  "staff_role": "security",
  "employee_id": "EMP002",
  "salary": 18000,
  "join_date": "2026-01-15"
}
```

**Staff roles:** `reception`, `cleaner`, `security`, `cook`, `maintenance`, `other`

### POST `/staff/attendance`

```json
{
  "staff_id": 1,
  "date": "2026-07-02",
  "check_in": "09:00:00",
  "check_out": "18:00:00",
  "status": "present",
  "late_minutes": 0,
  "remarks": ""
}
```

**Attendance status:** `present`, `absent`, `late`, `half_day`, `leave`

### POST `/staff/leave`

```json
{
  "staff_id": 1,
  "start_date": "2026-07-10",
  "end_date": "2026-07-12",
  "leave_type": "casual",
  "reason": "Personal work"
}
```

**Query (GET `/attendance`):** `date`, `staffId`, `hostelId`, `page`, `limit`

**Query (GET `/`):** `hostelId`, `staff_role`, `status`, `page`, `limit`

---

## Inventory

Base path: `/inventory`

All endpoints require `owner` or `supervisor` role.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/` | Yes | List inventory items |
| GET | `/:id` | Yes | Get item |
| POST | `/` | Yes | Create item |
| PUT | `/:id` | Yes | Update item |
| POST | `/:id/adjust` | Yes | Adjust stock quantity |
| DELETE | `/:id` | Yes | Delete item |

### POST `/inventory`

```json
{
  "hostel_id": 1,
  "name": "Ceiling Fan",
  "category": "fans",
  "quantity": 20,
  "min_stock": 5,
  "unit": "pcs",
  "unit_price": 1200,
  "location": "Store Room A"
}
```

**Categories:** `beds`, `mattress`, `chairs`, `fans`, `ac`, `tables`, `buckets`, `cleaning`, `other`

### POST `/inventory/:id/adjust`

```json
{
  "type": "in",
  "quantity": 10,
  "remarks": "New stock received"
}
```

**Adjustment types:** `in`, `out`, `adjustment`, `damage`

**Query (GET `/`):** `hostelId`, `category`, `search`, `page`, `limit`

---

## Reports

Base path: `/reports`

All endpoints require `owner` or `supervisor` role.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/search` | Yes | Global search across entities |
| GET | `/occupancy` | Yes | Room occupancy breakdown |
| GET | `/rent-collection` | Yes | Collected rent report |
| GET | `/pending-rent` | Yes | Outstanding rent report |
| GET | `/expenses` | Yes | Expense report with category totals |
| GET | `/finance-summary` | Yes | Monthly income vs expense summary |
| GET | `/export/excel` | Yes | Download Excel report |

### GET `/reports/search`

**Query:** `q` (minimum 2 characters)

Returns up to 5 matches each for tenants, rooms, visitors, staff, and complaints.

### GET `/reports/occupancy`

**Query:** `hostelId`

### GET `/reports/rent-collection`

**Query:** `hostelId`, `monthYear`, `startDate`, `endDate`

### GET `/reports/pending-rent`

**Query:** `hostelId`

### GET `/reports/expenses`

**Query:** `hostelId`, `category`, `startDate`, `endDate`

### GET `/reports/finance-summary`

**Query:** `hostelId`, `monthYear` (default: current month)

### GET `/reports/export/excel`

**Query:** `type` (`rent`), `hostelId`

Returns an `.xlsx` file download.

---

## Settings & Notifications

Base path: `/settings`

| Method | Path | Auth | Roles | Description |
|--------|------|------|-------|-------------|
| GET | `/notifications` | Yes | All | List user notifications |
| PATCH | `/notifications/:id/read` | Yes | All | Mark notification as read |
| PATCH | `/notifications/read-all` | Yes | All | Mark all notifications as read |
| GET | `/` | Yes | `owner` | Get system settings |
| PUT | `/` | Yes | `owner` | Update settings |
| POST | `/supervisors` | Yes | `owner` | Create supervisor account |
| PATCH | `/users/:id/lock` | Yes | `owner` | Lock or unlock user account |
| POST | `/users/:id/reset-password` | Yes | `owner` | Admin reset user password |

### GET `/settings/notifications`

**Query:** `page`, `limit`, `unreadOnly` (`true` to filter unread)

### GET `/settings`

**Query:** `group`, `hostelId` (omit for global settings)

### PUT `/settings`

```json
{
  "group": "company",
  "hostelId": null,
  "settings": {
    "name": "Nivas Hostel Management",
    "currency": "INR",
    "timezone": "Asia/Kolkata"
  }
}
```

### POST `/settings/supervisors`

```json
{
  "email": "newsupervisor@nivas.com",
  "password": "Supervisor@123",
  "first_name": "Anita",
  "last_name": "Desai",
  "phone": "9876543214",
  "hostelIds": [1, 2]
}
```

### PATCH `/settings/users/:id/lock`

```json
{
  "is_locked": true
}
```

### POST `/settings/users/:id/reset-password`

```json
{
  "newPassword": "TempPass@123"
}
```

---

## Error Codes

| HTTP Status | Meaning |
|-------------|---------|
| `200` | Success |
| `201` | Resource created |
| `400` | Bad request (invalid input, expired OTP) |
| `401` | Unauthorized (missing/invalid token, wrong credentials) |
| `403` | Forbidden (insufficient role, locked account) |
| `404` | Resource not found |
| `409` | Conflict (duplicate email) |
| `422` | Validation failed |
| `429` | Rate limit exceeded |
| `500` | Internal server error |

---

## Rate Limiting

| Scope | Limit |
|-------|-------|
| General API | 100 requests per 15 minutes per IP |
| `/auth/login` | Stricter limit via dedicated auth rate limiter |

When rate-limited, the API returns `429 Too Many Requests`.

---

## Static Files

Uploaded files are served at:

```
GET /uploads/<folder>/<filename>
```

Folders: `hostels`, `rooms`, `complaints`, `visitors`, `expenses`, `maintenance`

---

## Endpoint Summary

| Module | Endpoints |
|--------|-----------|
| Health | 1 |
| Auth | 8 |
| Dashboard | 3 |
| Hostels | 5 |
| Rooms | 6 |
| Tenants | 6 |
| Rent | 5 |
| Expenses | 5 |
| Visitors | 7 |
| Complaints | 7 |
| Maintenance | 5 |
| Notices | 5 |
| Staff | 8 |
| Inventory | 6 |
| Reports | 7 |
| Settings | 8 |
| **Total** | **86** |
