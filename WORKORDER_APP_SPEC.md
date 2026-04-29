# Work Order Automation Platform — Project Specification

## Overview

An Azure-hosted internal web application that automates the end-to-end work order lifecycle: client intake → pricing calculation → document generation → internal approval → client approval → field team distribution. Replaces manual Excel-based work orders, manual pricing calculations, manual email sends, and manual distribution of work details.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React (Vite + TypeScript) with Tailwind CSS |
| Backend | Python (FastAPI) |
| Database | Microsoft Fabric Lakehouse (SQL analytics endpoint) for store lists; Azure SQL Database (or Fabric table) for work order state |
| Auth | Microsoft Entra ID (Azure AD) SSO — MSAL library |
| Email | Microsoft Graph API (send as logged-in user) |
| Documents | `python-docx` for Word generation, WeasyPrint or `reportlab` for PDF |
| Hosting | Azure App Service (Linux, B1 tier) |
| Secrets | Azure Key Vault (or App Service environment variables to start) |

---

## Environment Variables / Secrets Needed

```env
# Entra ID / Auth
AZURE_CLIENT_ID=<from app registration>
AZURE_CLIENT_SECRET=<from app registration>
AZURE_TENANT_ID=<from app registration>
REDIRECT_URI=<app url>/auth/callback

# Fabric Lakehouse SQL Endpoint
FABRIC_SQL_ENDPOINT=<sql endpoint hostname>
FABRIC_SQL_DATABASE=<database name>
# Auth to Fabric uses the same app registration service principal

# Microsoft Graph (email)
# Uses delegated permissions via logged-in user token — no extra config

# App Database (work order state)
APP_DATABASE_URL=<connection string for Azure SQL or second Fabric table>

# Optional
KEY_VAULT_URI=<if using Key Vault>
```

---

## Data Model

### Existing: Fabric Lakehouse — Store List Table

> **NOTE TO DEVELOPER**: The actual table name and column names will be provided at implementation time. The app should query this table via the Fabric SQL analytics endpoint. Below is the assumed shape — adjust column names to match the real schema.

```sql
-- Expected columns (names may differ)
stores (
    store_id,
    store_name,
    store_number,
    address,
    city,
    state,
    zip,
    region,
    district,
    -- possibly: team_assignment, lat, lon, client_id, etc.
)
```

### New: App Database — Work Order Tables

```sql
-- Pricing rate configuration (admin-managed)
CREATE TABLE rate_config (
    id INT PRIMARY KEY IDENTITY,
    project_type VARCHAR(100) NOT NULL,
    hourly_rate DECIMAL(10,2) NOT NULL,
    included_visits INT NOT NULL DEFAULT 1,
    drive_time_charge DECIMAL(10,2) NOT NULL DEFAULT 0,
    is_active BIT DEFAULT 1,
    created_at DATETIME DEFAULT GETUTCDATE(),
    updated_at DATETIME DEFAULT GETUTCDATE()
);

-- Work orders
CREATE TABLE work_orders (
    id INT PRIMARY KEY IDENTITY,
    work_order_number VARCHAR(50) UNIQUE NOT NULL,  -- auto-generated, e.g. WO-2026-0001
    client_name VARCHAR(255) NOT NULL,
    client_email VARCHAR(255),
    client_contact_name VARCHAR(255),
    project_name VARCHAR(255) NOT NULL,
    project_type VARCHAR(100) NOT NULL,
    project_description TEXT,
    
    -- Pricing inputs
    project_time_minutes INT NOT NULL,
    number_of_visits INT NOT NULL,
    store_count INT NOT NULL,
    
    -- Pricing (calculated)
    hourly_rate DECIMAL(10,2) NOT NULL,
    included_visits INT NOT NULL,
    base_labor_cost DECIMAL(12,2) NOT NULL,
    drive_time_charges DECIMAL(12,2) NOT NULL DEFAULT 0,
    total_cost DECIMAL(12,2) NOT NULL,
    
    -- Dates
    project_start_date DATE,
    project_end_date DATE,
    
    -- Status workflow
    status VARCHAR(50) NOT NULL DEFAULT 'draft',
    -- Allowed: draft, pending_internal_approval, internally_approved, 
    --          revision_requested, pending_client_approval, client_approved, 
    --          client_revision_requested, dispatched
    
    -- Approval tracking
    created_by VARCHAR(255) NOT NULL,          -- Entra user email
    internal_approver_email VARCHAR(255),
    internal_approved_by VARCHAR(255),
    internal_approved_at DATETIME,
    internal_approval_notes TEXT,
    client_approved_at DATETIME,
    client_approval_notes TEXT,
    
    -- Timestamps
    created_at DATETIME DEFAULT GETUTCDATE(),
    updated_at DATETIME DEFAULT GETUTCDATE()
);

-- Store assignments per work order
CREATE TABLE work_order_stores (
    id INT PRIMARY KEY IDENTITY,
    work_order_id INT FOREIGN KEY REFERENCES work_orders(id),
    store_id VARCHAR(50) NOT NULL,       -- FK to Fabric store table
    store_name VARCHAR(255),
    store_number VARCHAR(50),
    address VARCHAR(500),
    city VARCHAR(100),
    state VARCHAR(50),
    zip VARCHAR(20),
    region VARCHAR(100),
    district VARCHAR(100),
    -- Field team assignment
    assigned_team VARCHAR(255),
    assigned_team_lead VARCHAR(255),
    execution_status VARCHAR(50) DEFAULT 'pending',  -- pending, in_progress, completed
    notes TEXT
);

-- Revision / comment history
CREATE TABLE work_order_comments (
    id INT PRIMARY KEY IDENTITY,
    work_order_id INT FOREIGN KEY REFERENCES work_orders(id),
    author VARCHAR(255) NOT NULL,
    comment TEXT NOT NULL,
    comment_type VARCHAR(50) NOT NULL,  -- 'internal_revision', 'client_revision', 'general'
    created_at DATETIME DEFAULT GETUTCDATE()
);
```

---

## Pricing Logic

This is the core calculation engine. Implement as a shared utility used by both the API and the frontend (for live preview).

### Inputs
| Field | Type | Description |
|-------|------|-------------|
| `project_type` | string | Lookup key for rate config |
| `project_time_minutes` | int | Total estimated project time per store in minutes |
| `number_of_visits` | int | How many times the team visits each store |
| `store_count` | int | Number of stores on the work order |

### Calculation

```python
def calculate_pricing(project_type, project_time_minutes, number_of_visits, store_count, rate_config):
    """
    rate_config = {
        "hourly_rate": Decimal,
        "included_visits": int,
        "drive_time_charge": Decimal  # flat fee per extra visit per store
    }
    """
    # Convert minutes to hours
    project_time_hours = project_time_minutes / 60

    # Base labor cost: hourly rate × hours × store count
    base_labor_cost = rate_config["hourly_rate"] * project_time_hours * store_count

    # Drive time charges: only if visits exceed included visits
    extra_visits = max(0, number_of_visits - rate_config["included_visits"])
    drive_time_charges = extra_visits * rate_config["drive_time_charge"] * store_count

    # Total
    total_cost = base_labor_cost + drive_time_charges

    return {
        "hourly_rate": rate_config["hourly_rate"],
        "project_time_hours": round(project_time_hours, 2),
        "base_labor_cost": round(base_labor_cost, 2),
        "included_visits": rate_config["included_visits"],
        "extra_visits": extra_visits,
        "drive_time_charge_per_visit": rate_config["drive_time_charge"],
        "drive_time_charges": round(drive_time_charges, 2),
        "store_count": store_count,
        "total_cost": round(total_cost, 2),
    }
```

> **IMPORTANT**: Pricing should update in real-time on the frontend as the user fills in the form, so they see the total before submitting.

---

## Application Pages & Features

### 1. Dashboard (`/`)

- Summary cards: work orders by status (draft, pending approval, approved, dispatched)
- Recent work orders table with quick-action buttons
- Filter by status, client, date range
- Role-aware: approvers see items awaiting their approval at the top

### 2. Create Work Order (`/work-orders/new`)

**Step 1: Project Details**
- Client name (text input, with autocomplete from previous clients)
- Client contact name and email
- Project name and description
- Project type (dropdown — pulls from `rate_config` table)
- Project start / end dates
- Project time in minutes (number input — display converted hours beside it)
- Number of visits (number input)

**Step 2: Store Selection**
- Pull stores from Fabric Lakehouse
- Filter/search by region, state, district, store name, store number
- Select all / deselect all per filter group
- Show count of selected stores
- Table preview of selected stores

**Step 3: Pricing Review**
- Auto-calculated pricing summary (live, based on inputs from Step 1 + store count from Step 2)
- Breakdown: base labor, drive time charges, total
- Editable override fields (with "manual adjustment" flag and reason field)
- Notes / special instructions field

**Step 4: Review & Submit**
- Full preview of the work order (mirrors the generated document)
- Select internal approver (dropdown of eligible users — can be hardcoded list or pulled from Entra group)
- Submit for approval → status changes to `pending_internal_approval`
- Sends email notification to approver via Graph API

### 3. Work Order Detail (`/work-orders/:id`)

- Full work order view with all details, pricing, store list
- Status badge and workflow timeline
- Action buttons based on status and user role:
  - **Creator**: Edit (if draft), Resubmit (if revision requested)
  - **Approver**: Approve, Request Revision (with comment), Edit pricing
  - **Any authorized user**: Send to Client, Dispatch to Field Teams
- Comment / revision history thread
- Download as Word or PDF
- Store list table with sort/filter

### 4. Approval Actions

**Internal Approval:**
- Approver receives email with link to work order detail page
- Can approve or request revision (must add comment)
- On approve → status = `internally_approved`, creator notified
- On revision request → status = `revision_requested`, creator notified with comments

**Client Approval:**
- "Send to Client" button generates a client-facing version of the work order (no internal notes, clean formatting)
- Sends email via Graph API with the document attached and a summary in the email body
- Status = `pending_client_approval`
- Client replies via email (manual status update by creator for v1; could add a client portal in v2)
- On client approval → status = `client_approved`

### 5. Dispatch to Field Teams (`/work-orders/:id/dispatch`)

- Once `client_approved`, enable the "Dispatch" action
- Splits the store list by region/district/team assignment
- Generates per-team Excel or PDF packets containing:
  - Project overview (name, description, dates, visit count)
  - Their assigned store list with addresses
  - Execution checklist / notes
- Sends each packet via email to the team lead
- Status = `dispatched`

### 6. Admin / Settings (`/admin`)

- **Rate Configuration**: CRUD for project types and their pricing (hourly rate, included visits, drive time charge)
- **User Management**: Define who can approve (simple list for v1)
- **Email Templates**: Edit the templates used for approval requests, client sends, and field dispatch (stretch goal)

---

## API Endpoints

### Auth
```
GET  /auth/login          → Redirect to Entra ID login
GET  /auth/callback       → Handle OAuth callback, set session
GET  /auth/me             → Return current user info
POST /auth/logout         → Clear session
```

### Work Orders
```
GET    /api/work-orders                → List all (with filters: status, client, date)
POST   /api/work-orders               → Create new work order
GET    /api/work-orders/:id            → Get detail
PUT    /api/work-orders/:id            → Update work order
DELETE /api/work-orders/:id            → Delete (draft only)
```

### Workflow Actions
```
POST /api/work-orders/:id/submit-for-approval    → Submit to internal approver
POST /api/work-orders/:id/approve                 → Internal approve
POST /api/work-orders/:id/request-revision        → Request revision (with comment)
POST /api/work-orders/:id/send-to-client          → Generate doc + send email to client
POST /api/work-orders/:id/client-approved          → Mark as client approved
POST /api/work-orders/:id/client-revision          → Mark client revision requested
POST /api/work-orders/:id/dispatch                 → Generate field packets + send emails
```

### Pricing
```
POST /api/pricing/calculate    → Calculate pricing (stateless, for live preview)
```

### Stores
```
GET /api/stores                → Query Fabric Lakehouse store list (with filters)
GET /api/stores/regions        → Get distinct regions for filter dropdowns
GET /api/stores/districts      → Get distinct districts (optionally filtered by region)
```

### Rate Config (Admin)
```
GET    /api/admin/rates        → List all rate configs
POST   /api/admin/rates        → Create rate config
PUT    /api/admin/rates/:id    → Update rate config
DELETE /api/admin/rates/:id    → Deactivate rate config
```

### Comments
```
GET  /api/work-orders/:id/comments    → Get comment history
POST /api/work-orders/:id/comments    → Add comment
```

---

## Document Generation

### Internal Work Order (Word/PDF)
- Company logo header
- Work order number, date, status
- Client info block
- Project details (name, type, description, dates, visits)
- Pricing table:
  | Line Item | Details | Amount |
  |-----------|---------|--------|
  | Base Labor | X hrs × $Y/hr × Z stores | $total |
  | Drive Time | N extra visits × $fee × Z stores | $total |
  | **Total** | | **$grand_total** |
- Full store list table (store #, name, address, city, state, zip, region)
- Notes / special instructions
- Approval signature lines

### Client-Facing Version
- Same as above but **without**:
  - Internal comments/revision history
  - Internal approver info
  - Any internal notes
- Professional formatting, suitable to send externally

### Field Team Packets (Excel)
- One file (or sheet) per team/region
- Header: project name, dates, visit count, project description
- Store list table: store #, name, full address
- Blank columns for: completion date, team member initials, notes
- Summary row with total store count

---

## Email Templates

### 1. Internal Approval Request
```
Subject: Work Order {WO_NUMBER} — Approval Needed: {PROJECT_NAME}
Body:
  - Brief: "{CREATOR_NAME} has submitted a work order for your approval."
  - Client: {CLIENT_NAME}
  - Project: {PROJECT_NAME}
  - Stores: {STORE_COUNT}
  - Total: {TOTAL_COST}
  - Link to review: {APP_URL}/work-orders/{ID}
```

### 2. Revision Requested
```
Subject: Revision Requested — {WO_NUMBER}: {PROJECT_NAME}
Body:
  - "{APPROVER_NAME} has requested revisions."
  - Comments: {REVISION_COMMENTS}
  - Link: {APP_URL}/work-orders/{ID}
```

### 3. Client Work Order
```
Subject: Work Order {WO_NUMBER} — {PROJECT_NAME}
Body:
  - Professional client-facing summary
  - Attached: Work order document (Word or PDF)
  - Call to action: "Please review and reply to confirm approval."
```

### 4. Field Team Dispatch
```
Subject: Field Assignment — {PROJECT_NAME} ({REGION/TEAM})
Body:
  - "You have been assigned the following project."
  - Project overview
  - Dates: {START} — {END}
  - Stores: {TEAM_STORE_COUNT}
  - Attached: Execution packet (Excel)
```

---

## Project Structure

```
workorder-app/
├── README.md
├── docker-compose.yml          # Local dev (optional)
│
├── backend/
│   ├── requirements.txt
│   ├── main.py                 # FastAPI app entry
│   ├── config.py               # Settings / env vars
│   ├── auth/
│   │   ├── entra.py            # MSAL authentication
│   │   ├── dependencies.py     # Auth dependency injection
│   │   └── models.py
│   ├── api/
│   │   ├── work_orders.py      # CRUD + workflow endpoints
│   │   ├── stores.py           # Fabric Lakehouse queries
│   │   ├── pricing.py          # Pricing calculation endpoint
│   │   ├── admin.py            # Rate config management
│   │   └── comments.py
│   ├── services/
│   │   ├── pricing_engine.py   # Core pricing logic
│   │   ├── document_gen.py     # Word/PDF generation
│   │   ├── email_service.py    # Graph API email sending
│   │   ├── dispatch_service.py # Field team packet generation
│   │   └── store_service.py    # Fabric Lakehouse queries
│   ├── db/
│   │   ├── connection.py       # Azure SQL connection
│   │   ├── fabric_connection.py # Fabric Lakehouse connection
│   │   ├── models.py           # SQLAlchemy models
│   │   └── migrations/         # Alembic migrations
│   └── templates/
│       ├── work_order_template.docx   # Base Word template
│       └── field_packet_template.xlsx # Base Excel template
│
├── frontend/
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── src/
│   │   ├── main.tsx
│   │   ├── App.tsx
│   │   ├── auth/
│   │   │   ├── AuthProvider.tsx     # MSAL React provider
│   │   │   └── ProtectedRoute.tsx
│   │   ├── pages/
│   │   │   ├── Dashboard.tsx
│   │   │   ├── CreateWorkOrder.tsx   # Multi-step form
│   │   │   ├── WorkOrderDetail.tsx
│   │   │   ├── DispatchView.tsx
│   │   │   └── AdminSettings.tsx
│   │   ├── components/
│   │   │   ├── PricingCalculator.tsx  # Live pricing preview
│   │   │   ├── StoreSelector.tsx      # Filterable store picker
│   │   │   ├── WorkOrderTable.tsx
│   │   │   ├── ApprovalActions.tsx
│   │   │   ├── StatusBadge.tsx
│   │   │   ├── WorkflowTimeline.tsx
│   │   │   └── CommentThread.tsx
│   │   ├── services/
│   │   │   └── api.ts               # API client
│   │   └── types/
│   │       └── index.ts             # TypeScript interfaces
│   └── public/
│       └── logo.png
│
└── infra/
    ├── bicep/                        # Azure infrastructure as code (optional)
    └── .github/
        └── workflows/
            └── deploy.yml            # CI/CD pipeline
```

---

## Implementation Order (Suggested Phases)

### Phase 1 — Foundation (get it running)
1. Project scaffolding (FastAPI + React + Vite)
2. Entra ID authentication (login/logout/session)
3. Fabric Lakehouse connection — query store list
4. App database setup — work orders + rate config tables
5. Rate config admin CRUD
6. Pricing engine implementation

### Phase 2 — Core Workflow
7. Create Work Order — multi-step form with store selection
8. Live pricing calculator on the form
9. Work order detail page
10. Dashboard with status filters

### Phase 3 — Approvals & Documents
11. Work order document generation (Word/PDF)
12. Internal approval workflow (submit → approve/revise)
13. Email notifications via Graph API
14. Client send (generate client doc + email)

### Phase 4 — Field Distribution
15. Dispatch logic — split stores by team/region
16. Field team packet generation (Excel)
17. Dispatch emails

### Phase 5 — Polish
18. Revision history / comment threads
19. Audit trail (who did what, when)
20. Error handling, loading states, edge cases
21. Mobile-responsive adjustments
22. Deployment pipeline (GitHub Actions → Azure App Service)

---

## Configuration Notes

### Connecting to Fabric Lakehouse via SQL
```python
# Uses pyodbc or SQLAlchemy with the Fabric SQL analytics endpoint
# Connection string format:
# Driver={ODBC Driver 18 for SQL Server};
# Server={endpoint}.datawarehouse.fabric.microsoft.com;
# Database={database_name};
# Encrypt=yes;
# TrustServerCertificate=no;
# Authentication=ActiveDirectoryServicePrincipal;
# UID={client_id};
# PWD={client_secret};
```

### Microsoft Graph API — Sending Email
```python
# POST https://graph.microsoft.com/v1.0/me/sendMail
# Requires delegated permission: Mail.Send
# Uses the user's access token from the auth session
# Attach generated documents as base64 attachments
```

### Entra ID Auth Flow
- Use Authorization Code Flow with PKCE (frontend-initiated)
- Backend validates tokens and maintains session
- MSAL.js on frontend, msal-python on backend
- Token cache for Graph API calls

---

## Open Questions to Resolve During Development

1. **Store table schema** — exact column names and any client-specific filtering needed
2. **Project types** — initial list of project types and their rates to seed `rate_config`
3. **Approver list** — hardcoded list, or pull from an Entra group?
4. **Field team mapping** — how are stores assigned to field teams? By region column in the store table? By a separate assignment table?
5. **Client approval** — v1 is manual status update; should v2 include a client-facing portal with a magic-link approval flow?
6. **Document branding** — company logo, colors, any specific formatting requirements?
7. **Work order numbering** — format preference? (e.g., WO-2026-0001, or client-prefix like ACME-WO-001)
