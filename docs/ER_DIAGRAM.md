# Nivas Hostel ERP — Entity-Relationship Diagram

This document describes the complete database schema for **Nivas Hostel Management ERP** (MySQL 8.0+, database: `nivas_hostel`). The schema contains **32 tables** organized into logical domains.

Source of truth: `backend/database/schema.sql`

---

## High-Level Domain Map

```mermaid
flowchart TB
    subgraph Auth["Authentication & RBAC"]
        users
        refresh_tokens
        login_history
        otp_verifications
        permissions
        role_permissions
    end

    subgraph Property["Property Management"]
        hostels
        hostel_blocks
        rooms
        beds
        bed_assignments
        supervisor_hostels
    end

    subgraph Tenants["Tenant Management"]
        tenants
        tenant_documents
        leave_requests
    end

    subgraph Staff["Staff Management"]
        staff
        staff_attendance
        staff_leaves
    end

    subgraph Finance["Finance"]
        rent_payments
        expenses
        finance_transactions
    end

    subgraph Operations["Operations"]
        visitors
        complaints
        complaint_timeline
        maintenance
        notices
        inventory_items
        inventory_transactions
    end

    subgraph System["System"]
        documents
        notifications
        settings
        audit_logs
    end

    users --> hostels
    users --> tenants
    users --> staff
    hostels --> rooms
    rooms --> beds
    beds --> bed_assignments
    tenants --> bed_assignments
```

---

## Complete ER Diagram

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "has"
    users ||--o{ login_history : "logs"
    users ||--o| tenants : "profile"
    users ||--o| staff : "profile"
    users ||--o{ hostels : "owns"
    users ||--o{ supervisor_hostels : "assigned"
    users ||--o{ notifications : "receives"
    users ||--o{ audit_logs : "performs"

    permissions ||--o{ role_permissions : "granted_to"

    hostels ||--o{ hostel_blocks : "contains"
    hostels ||--o{ rooms : "has"
    hostels ||--o{ tenants : "houses"
    hostels ||--o{ staff : "employs"
    hostels ||--o{ rent_payments : "bills"
    hostels ||--o{ expenses : "incurs"
    hostels ||--o{ finance_transactions : "records"
    hostels ||--o{ visitors : "registers"
    hostels ||--o{ complaints : "tracks"
    hostels ||--o{ maintenance : "schedules"
    hostels ||--o{ notices : "publishes"
    hostels ||--o{ inventory_items : "stocks"
    hostels ||--o{ settings : "configures"
    hostels ||--o{ supervisor_hostels : "supervised_by"

    hostel_blocks ||--o{ rooms : "groups"

    rooms ||--o{ beds : "contains"
    rooms ||--o{ tenants : "occupied_by"
    rooms ||--o{ rent_payments : "billed_for"
    rooms ||--o{ visitors : "visited"
    rooms ||--o{ complaints : "reported_in"
    rooms ||--o{ maintenance : "maintained"

    beds ||--o{ bed_assignments : "history"
    beds ||--o| tenants : "current_tenant"

    tenants ||--o{ bed_assignments : "assigned"
    tenants ||--o{ tenant_documents : "uploads"
    tenants ||--o{ leave_requests : "submits"
    tenants ||--o{ rent_payments : "pays"
    tenants ||--o{ visitors : "hosts"
    tenants ||--o{ complaints : "files"

    staff ||--o{ staff_attendance : "daily"
    staff ||--o{ staff_leaves : "requests"

    complaints ||--o{ complaint_timeline : "events"

    inventory_items ||--o{ inventory_transactions : "movements"

    users {
        int id PK
        varchar email UK
        varchar password
        enum role "owner|supervisor|tenant|staff"
        varchar first_name
        varchar last_name
        varchar phone
        varchar avatar
        boolean is_active
        boolean is_locked
        boolean email_verified
        datetime last_login
        datetime password_changed_at
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    refresh_tokens {
        int id PK
        int user_id FK
        varchar token UK
        varchar device_info
        varchar ip_address
        text user_agent
        datetime expires_at
        boolean is_revoked
        datetime created_at
    }

    login_history {
        int id PK
        int user_id FK
        varchar ip_address
        varchar device_info
        text user_agent
        enum status "success|failed|locked"
        varchar failure_reason
        datetime login_at
    }

    otp_verifications {
        int id PK
        varchar email
        varchar otp
        enum type "password_reset|email_verify|login"
        datetime expires_at
        boolean is_used
        datetime created_at
    }

    permissions {
        int id PK
        varchar name UK
        varchar module
        varchar action
        varchar description
        datetime created_at
    }

    role_permissions {
        int id PK
        enum role
        int permission_id FK
    }

    hostels {
        int id PK
        int owner_id FK
        varchar name
        varchar code UK
        text description
        text address
        varchar city
        varchar state
        varchar pincode
        varchar country
        decimal latitude
        decimal longitude
        int total_floors
        int capacity
        json amenities
        decimal electricity_charge
        decimal water_charge
        decimal security_deposit
        json images
        varchar contact_phone
        varchar contact_email
        enum status "active|inactive|maintenance"
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    hostel_blocks {
        int id PK
        int hostel_id FK
        varchar name
        text description
        int total_floors
        datetime created_at
        datetime updated_at
    }

    rooms {
        int id PK
        int hostel_id FK
        int block_id FK
        varchar room_number
        int floor
        enum room_type "single|double|triple|dormitory"
        int sharing_type
        boolean is_ac
        decimal rent
        enum status "occupied|vacant|maintenance|reserved"
        enum cleaning_status "clean|dirty|in_progress"
        enum maintenance_status "none|pending|in_progress|completed"
        json images
        text description
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    beds {
        int id PK
        int room_id FK
        varchar bed_number
        enum status "vacant|occupied|reserved|maintenance"
        datetime created_at
        datetime updated_at
    }

    bed_assignments {
        int id PK
        int bed_id FK
        int tenant_id FK
        datetime assigned_at
        datetime vacated_at
        enum status "active|vacated|transferred"
        text notes
        int assigned_by
        datetime created_at
    }

    tenants {
        int id PK
        int user_id FK UK
        int hostel_id FK
        int room_id FK
        int bed_id FK
        varchar employee_id
        varchar photo
        varchar aadhar
        varchar pan
        varchar passport
        varchar driving_license
        varchar emergency_contact_name
        varchar emergency_contact_phone
        varchar emergency_contact_relation
        varchar guardian_name
        varchar guardian_phone
        text guardian_address
        varchar company
        varchar college
        varchar blood_group
        text medical_conditions
        text address
        varchar city
        varchar state
        varchar pincode
        date move_in_date
        date move_out_date
        decimal deposit_amount
        decimal advance_amount
        decimal monthly_rent
        enum status "active|inactive|moved_out|pending"
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    tenant_documents {
        int id PK
        int tenant_id FK
        enum document_type
        varchar title
        varchar file_path
        int file_size
        varchar mime_type
        int uploaded_by
        datetime created_at
    }

    leave_requests {
        int id PK
        int tenant_id FK
        date start_date
        date end_date
        text reason
        enum status "pending|approved|rejected|cancelled"
        int approved_by
        datetime approved_at
        text rejection_reason
        datetime created_at
        datetime updated_at
    }

    staff {
        int id PK
        int user_id FK UK
        int hostel_id FK
        enum staff_role "reception|cleaner|security|cook|maintenance|other"
        varchar employee_id
        decimal salary
        date join_date
        text address
        varchar emergency_contact
        enum status "active|inactive|terminated"
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }

    staff_attendance {
        int id PK
        int staff_id FK
        date date
        time check_in
        time check_out
        enum status "present|absent|late|half_day|leave"
        int late_minutes
        text remarks
        int marked_by
        datetime created_at
        datetime updated_at
    }

    staff_leaves {
        int id PK
        int staff_id FK
        date start_date
        date end_date
        enum leave_type "casual|sick|earned|unpaid"
        text reason
        enum status "pending|approved|rejected"
        int approved_by
        datetime created_at
    }

    rent_payments {
        int id PK
        int tenant_id FK
        int hostel_id FK
        int room_id FK
        decimal amount
        decimal advance_amount
        decimal deposit_amount
        decimal penalty_amount
        decimal discount_amount
        decimal total_amount
        decimal paid_amount
        date due_date
        date paid_date
        enum payment_method "cash|upi|card|bank|online"
        varchar payment_reference
        enum status "pending|partial|paid|overdue|cancelled"
        varchar receipt_number UK
        varchar invoice_number UK
        varchar month_year
        text notes
        int collected_by
        datetime created_at
        datetime updated_at
    }

    expenses {
        int id PK
        int hostel_id FK
        enum category
        decimal amount
        text description
        varchar bill_path
        date expense_date
        varchar vendor
        enum payment_method
        varchar reference_number
        int created_by
        int approved_by
        enum status "pending|approved|rejected"
        datetime created_at
        datetime updated_at
    }

    finance_transactions {
        int id PK
        int hostel_id FK
        enum type "income|expense"
        varchar category
        decimal amount
        int reference_id
        varchar reference_type
        date transaction_date
        text description
        int created_by
        datetime created_at
    }

    visitors {
        int id PK
        int hostel_id FK
        int tenant_id FK
        int room_id FK
        varchar name
        varchar phone
        varchar email
        enum id_proof_type
        varchar id_proof_number
        varchar photo
        text purpose
        datetime in_time
        datetime out_time
        enum status "pending|approved|rejected|checked_in|checked_out"
        int approved_by
        datetime approved_at
        int created_by
        datetime created_at
        datetime updated_at
    }

    complaints {
        int id PK
        int hostel_id FK
        int tenant_id FK
        int room_id FK
        varchar title
        text description
        enum category
        enum priority "low|medium|high|urgent"
        enum status "open|assigned|in_progress|resolved|closed|rejected"
        int assigned_to
        json images
        text resolution
        datetime resolved_at
        int resolved_by
        int rating
        text feedback
        datetime created_at
        datetime updated_at
    }

    complaint_timeline {
        int id PK
        int complaint_id FK
        varchar action
        int performed_by
        text notes
        datetime created_at
    }

    maintenance {
        int id PK
        int hostel_id FK
        int room_id FK
        enum type
        varchar title
        text description
        enum status "pending|scheduled|in_progress|completed|cancelled"
        enum priority
        varchar vendor
        decimal cost
        date scheduled_date
        date completed_date
        json images
        text notes
        int created_by
        int assigned_to
        datetime created_at
        datetime updated_at
    }

    notices {
        int id PK
        int hostel_id FK
        varchar title
        text content
        enum type "announcement|emergency|event|festival|general"
        boolean is_emergency
        boolean is_pinned
        date event_date
        datetime expires_at
        json target_roles
        int created_by
        datetime created_at
        datetime updated_at
    }

    inventory_items {
        int id PK
        int hostel_id FK
        varchar name
        enum category
        int quantity
        int min_stock
        varchar unit
        decimal unit_price
        varchar location
        enum status "available|low_stock|out_of_stock"
        datetime created_at
        datetime updated_at
    }

    inventory_transactions {
        int id PK
        int item_id FK
        enum type "in|out|adjustment|damage"
        int quantity
        int previous_quantity
        int new_quantity
        text remarks
        int performed_by
        datetime created_at
    }

    documents {
        int id PK
        enum entity_type
        int entity_id
        varchar title
        varchar file_path
        varchar file_type
        int file_size
        text description
        int uploaded_by
        datetime created_at
    }

    notifications {
        int id PK
        int user_id FK
        varchar title
        text message
        enum type
        enum channel "in_app|email|sms|whatsapp|push"
        boolean is_read
        json data
        datetime read_at
        datetime created_at
    }

    settings {
        int id PK
        int hostel_id FK
        varchar group
        varchar key
        text value
        enum type "string|number|boolean|json"
        varchar description
        datetime created_at
        datetime updated_at
    }

    audit_logs {
        int id PK
        int user_id
        varchar action
        varchar entity_type
        int entity_id
        json old_values
        json new_values
        varchar ip_address
        text user_agent
        datetime created_at
    }

    supervisor_hostels {
        int id PK
        int supervisor_id FK
        int hostel_id FK
        datetime assigned_at
    }
```

---

## Relationship Descriptions

### Authentication & RBAC

| Relationship | Cardinality | Description |
|--------------|-------------|-------------|
| `users` → `refresh_tokens` | 1:N | Each user may have multiple active refresh tokens (one per device/session). Tokens are revoked on logout. |
| `users` → `login_history` | 1:N | Every login attempt (success, failure, lock) is recorded for security auditing. |
| `otp_verifications` → `users` | N:1 (by email) | OTP records are keyed by email, not user ID, to support password reset before login. |
| `permissions` → `role_permissions` | 1:N | Maps granular permissions to roles (`owner`, `supervisor`, `tenant`, `staff`). |

### Property Hierarchy

| Relationship | Cardinality | Description |
|--------------|-------------|-------------|
| `users` → `hostels` | 1:N | An owner (`owner_id`) can manage multiple hostels. |
| `hostels` → `hostel_blocks` | 1:N | Optional block/wing subdivision within a hostel. |
| `hostels` → `rooms` | 1:N | Rooms belong to exactly one hostel; optionally linked to a block. |
| `rooms` → `beds` | 1:N | Each room has one or more beds based on `sharing_type`. |
| `beds` → `bed_assignments` | 1:N | Full assignment history; only one `active` assignment per bed at a time (enforced in application logic). |
| `tenants` → `bed_assignments` | 1:N | Tracks tenant movement across beds over time. |
| `users` → `supervisor_hostels` → `hostels` | M:N | Supervisors are assigned to specific hostels they can manage. |

### Tenant & Staff

| Relationship | Cardinality | Description |
|--------------|-------------|-------------|
| `users` → `tenants` | 1:1 | Each tenant account maps to exactly one tenant profile. |
| `tenants` → `tenant_documents` | 1:N | KYC and agreement documents uploaded per tenant. |
| `tenants` → `leave_requests` | 1:N | Tenant leave/absence requests with approval workflow. |
| `users` → `staff` | 1:1 | Each staff member has a linked user account for login. |
| `staff` → `staff_attendance` | 1:N | One record per staff member per day (unique constraint). |
| `staff` → `staff_leaves` | 1:N | Staff leave requests with approval. |

### Finance

| Relationship | Cardinality | Description |
|--------------|-------------|-------------|
| `tenants` → `rent_payments` | 1:N | Monthly rent invoices per tenant; unique `receipt_number` and `invoice_number`. |
| `hostels` → `expenses` | 1:N | Operating expenses categorized by type (electricity, salary, etc.). |
| `hostels` → `finance_transactions` | 1:N | Polymorphic ledger; `reference_id` + `reference_type` link to rent or expense records. |

### Operations

| Relationship | Cardinality | Description |
|--------------|-------------|-------------|
| `tenants` → `visitors` | 1:N | Visitors are registered against the hosting tenant. |
| `tenants` → `complaints` | 1:N | Complaints filed by tenants; assigned to staff users via `assigned_to`. |
| `complaints` → `complaint_timeline` | 1:N | Audit trail of status changes, assignments, and notes. |
| `hostels` → `maintenance` | 1:N | Maintenance work orders; optionally scoped to a room. |
| `hostels` → `notices` | 1:N | Notices can be global (`hostel_id` NULL) or hostel-specific. |
| `inventory_items` → `inventory_transactions` | 1:N | Stock in/out/adjustment/damage log with quantity snapshots. |

### System

| Relationship | Cardinality | Description |
|--------------|-------------|-------------|
| `documents` | Polymorphic | Generic file store keyed by `entity_type` + `entity_id` (tenant, staff, hostel, etc.). |
| `users` → `notifications` | 1:N | Per-user in-app (and optional email/SMS) notifications. |
| `hostels` → `settings` | 1:N | Key-value settings grouped by `group`; NULL `hostel_id` = global default. |
| `audit_logs` | Polymorphic | Application-level audit trail; `user_id` is nullable for system actions. |

---

## Index Reference

Indexes are defined in `schema.sql` for query performance on frequently filtered columns.

### users
| Index | Columns | Purpose |
|-------|---------|---------|
| PRIMARY | `id` | Row identity |
| UNIQUE | `email` | Login lookup |
| `idx_users_role` | `role` | Role-based queries |
| `idx_users_email` | `email` | Redundant email lookup (covers UNIQUE) |
| `idx_users_active` | `is_active` | Filter active accounts |

### refresh_tokens
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_refresh_user` | `user_id` | List/revoke tokens per user |
| `idx_refresh_token` | `token` | Token validation on refresh |
| `idx_refresh_expires` | `expires_at` | Cleanup of expired tokens |

### login_history
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_login_user` | `user_id` | User login history pages |
| `idx_login_at` | `login_at` | Time-range security reports |

### otp_verifications
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_otp_email` | `email` | OTP lookup during reset |
| `idx_otp_expires` | `expires_at` | Expired OTP cleanup |

### role_permissions
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE `uk_role_permission` | `role`, `permission_id` | Prevent duplicate grants |

### hostels
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE | `code` | Hostel code lookup |
| `idx_hostel_owner` | `owner_id` | Owner's hostel list |
| `idx_hostel_status` | `status` | Filter active hostels |
| `idx_hostel_city` | `city` | Geographic search |

### hostel_blocks
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_block_hostel` | `hostel_id` | Blocks per hostel |

### rooms
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE `uk_room_hostel_number` | `hostel_id`, `room_number` | Prevent duplicate room numbers |
| `idx_room_hostel` | `hostel_id` | Rooms per hostel |
| `idx_room_status` | `status` | Vacant/occupied filters |
| `idx_room_floor` | `floor` | Floor-wise listing |

### beds
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE `uk_bed_room_number` | `room_id`, `bed_number` | Unique bed per room |
| `idx_bed_room` | `room_id` | Beds per room |
| `idx_bed_status` | `status` | Vacancy queries |

### bed_assignments
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_assignment_bed` | `bed_id` | Current/historical bed occupancy |
| `idx_assignment_tenant` | `tenant_id` | Tenant assignment history |
| `idx_assignment_status` | `status` | Active assignments filter |

### tenants
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE | `user_id` | One tenant profile per user |
| `idx_tenant_hostel` | `hostel_id` | Tenants per hostel |
| `idx_tenant_room` | `room_id` | Room occupancy |
| `idx_tenant_status` | `status` | Active/moved-out filters |

### tenant_documents
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_tdoc_tenant` | `tenant_id` | Documents per tenant |

### leave_requests
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_leave_tenant` | `tenant_id` | Leave history per tenant |
| `idx_leave_status` | `status` | Pending approval queue |

### staff
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE | `user_id` | One staff profile per user |
| `idx_staff_hostel` | `hostel_id` | Staff per hostel |
| `idx_staff_role` | `staff_role` | Role-based staff lists |

### staff_attendance
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE `uk_staff_date` | `staff_id`, `date` | One attendance record per day |
| `idx_attendance_date` | `date` | Daily attendance reports |

### staff_leaves
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_sleave_staff` | `staff_id` | Leave history per staff |

### rent_payments
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE | `receipt_number`, `invoice_number` | Unique financial documents |
| `idx_rent_tenant` | `tenant_id` | Tenant payment history |
| `idx_rent_hostel` | `hostel_id` | Hostel revenue reports |
| `idx_rent_status` | `status` | Pending/overdue filters |
| `idx_rent_due_date` | `due_date` | Due date reminders |
| `idx_rent_month` | `month_year` | Monthly collection reports |

### expenses
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_expense_hostel` | `hostel_id` | Expenses per hostel |
| `idx_expense_category` | `category` | Category-wise breakdown |
| `idx_expense_date` | `expense_date` | Date-range reports |

### finance_transactions
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_finance_hostel` | `hostel_id` | Ledger per hostel |
| `idx_finance_type` | `type` | Income vs expense split |
| `idx_finance_date` | `transaction_date` | Period reports |

### visitors
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_visitor_hostel` | `hostel_id` | Visitors per hostel |
| `idx_visitor_tenant` | `tenant_id` | Visitors per tenant |
| `idx_visitor_status` | `status` | Pending approval queue |
| `idx_visitor_in_time` | `in_time` | Daily visitor log |

### complaints
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_complaint_hostel` | `hostel_id` | Complaints per hostel |
| `idx_complaint_tenant` | `tenant_id` | Tenant complaint history |
| `idx_complaint_status` | `status` | Open ticket queue |
| `idx_complaint_priority` | `priority` | Priority sorting |

### complaint_timeline
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_ctimeline_complaint` | `complaint_id` | Events per complaint |

### maintenance
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_maint_hostel` | `hostel_id` | Work orders per hostel |
| `idx_maint_status` | `status` | Active maintenance queue |
| `idx_maint_type` | `type` | Type-based filtering |

### notices
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_notice_hostel` | `hostel_id` | Notices per hostel |
| `idx_notice_type` | `type` | Filter by notice type |
| `idx_notice_emergency` | `is_emergency` | Emergency banner queries |

### inventory_items
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_inventory_hostel` | `hostel_id` | Inventory per hostel |
| `idx_inventory_category` | `category` | Category reports |

### inventory_transactions
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_invtrans_item` | `item_id` | Transaction history per item |

### documents
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_doc_entity` | `entity_type`, `entity_id` | Polymorphic document lookup |

### notifications
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_notif_user` | `user_id` | User notification inbox |
| `idx_notif_read` | `is_read` | Unread count |
| `idx_notif_created` | `created_at` | Chronological ordering |

### settings
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE `uk_setting` | `hostel_id`, `group`, `key` | Prevent duplicate keys |

### audit_logs
| Index | Columns | Purpose |
|-------|---------|---------|
| `idx_audit_user` | `user_id` | Actions by user |
| `idx_audit_entity` | `entity_type`, `entity_id` | Entity change history |
| `idx_audit_created` | `created_at` | Time-range audit reports |

### supervisor_hostels
| Index | Columns | Purpose |
|-------|---------|---------|
| UNIQUE `uk_supervisor_hostel` | `supervisor_id`, `hostel_id` | Prevent duplicate assignments |

---

## Soft Deletes

The following tables support soft deletion via `deleted_at`:

- `users`
- `hostels`
- `rooms`
- `tenants`
- `staff`

Application queries should filter `WHERE deleted_at IS NULL` unless intentionally including archived records.

---

## Recommended Additional Indexes (Production)

Consider adding composite indexes based on query patterns at scale:

```sql
-- Pending rent by hostel and due date
CREATE INDEX idx_rent_hostel_status_due ON rent_payments (hostel_id, status, due_date);

-- Active tenants per hostel
CREATE INDEX idx_tenant_hostel_status ON tenants (hostel_id, status);

-- Unread notifications per user
CREATE INDEX idx_notif_user_read ON notifications (user_id, is_read, created_at);
```
