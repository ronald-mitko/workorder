# Phase 1 Implementation Plan — Foundation

## Decisions
- **Database**: Azure SQL (will need connection string as env var)
- **Auth**: Stub/mock auth for dev — wire up real Entra ID later
- **Typography**: Inter (Google Fonts) + Arial fallback
- **Store Data**: Mock data seeded locally — Fabric Lakehouse connection later

---

## Step 1: Project Scaffolding

### Backend (`backend/`)
- FastAPI app with `uvicorn`
- SQLAlchemy (async) + `pyodbc` for Azure SQL
- Alembic for migrations
- Project structure per spec: `api/`, `services/`, `db/`, `auth/`, `templates/`
- `requirements.txt` with: fastapi, uvicorn, sqlalchemy, pyodbc, alembic, python-dotenv, pydantic
- `config.py` for environment variable loading via pydantic-settings
- `.env.example` with all required vars

### Frontend (`frontend/`)
- Vite + React + TypeScript
- Tailwind CSS v4 with brand color tokens (Cream, Greens, Purples, Oranges, Yellows from brand guidelines)
- React Router for page routing
- Axios for API calls
- Placeholder pages: Dashboard, CreateWorkOrder, WorkOrderDetail, AdminSettings
- Brand-themed layout shell with Advantage Solutions logo, sidebar nav, header

### Root
- `README.md` with setup instructions
- `.gitignore`
- `.env.example`

---

## Step 2: Stub Authentication

- `backend/auth/` module with a `get_current_user` dependency
- In dev mode: returns a hardcoded mock user (`{"email": "dev@advantage.com", "name": "Dev User", "roles": ["creator", "approver", "admin"]}`)
- Auth endpoints (`/auth/login`, `/auth/me`, `/auth/logout`) return mock data
- Frontend `AuthProvider.tsx` wraps app with mock user context
- `ProtectedRoute.tsx` passes through in dev mode
- Designed so MSAL can be dropped in later without changing downstream code

---

## Step 3: Database Setup + Migrations

- SQLAlchemy models for: `rate_config`, `work_orders`, `work_order_stores`, `work_order_comments`
- Alembic initial migration to create all tables
- Connection via `APP_DATABASE_URL` env var pointing to Azure SQL
- Use pyodbc driver string for Azure SQL connectivity
- Seed script for initial rate_config data (sample project types)

---

## Step 4: Mock Store Data Service

- `backend/services/store_service.py` with an in-memory or JSON-file store list (~50 sample stores)
- Stores have: store_id, store_name, store_number, address, city, state, zip, region, district
- API endpoints: `GET /api/stores` (with query filters), `GET /api/stores/regions`, `GET /api/stores/districts`
- Designed to swap in Fabric Lakehouse pyodbc queries later (same interface)

---

## Step 5: Rate Config Admin CRUD

### Backend
- `GET /api/admin/rates` — list all active rate configs
- `POST /api/admin/rates` — create new rate config
- `PUT /api/admin/rates/:id` — update rate config
- `DELETE /api/admin/rates/:id` — soft-delete (set `is_active = 0`)
- Pydantic request/response models

### Frontend (`AdminSettings.tsx`)
- Table listing project types with hourly rate, included visits, drive time charge
- Add/Edit modal form
- Delete (deactivate) with confirmation
- Brand-styled with Tailwind (Green 4 header, Cream background, Green 2 accents)

---

## Step 6: Pricing Engine

### Backend
- `backend/services/pricing_engine.py` — pure function matching the spec's `calculate_pricing()`
- `POST /api/pricing/calculate` — stateless endpoint for live preview
- Takes: project_type, project_time_minutes, number_of_visits, store_count
- Returns: full pricing breakdown (hourly_rate, base_labor_cost, drive_time_charges, total_cost, etc.)

### Frontend
- `PricingCalculator.tsx` component — calls the API on input change (debounced)
- Displays live pricing breakdown card
- Will be embedded in the CreateWorkOrder form in Phase 2

---

## File Structure Created

```
workorder-app/
├── .env.example
├── .gitignore
├── README.md
├── backend/
│   ├── requirements.txt
│   ├── main.py
│   ├── config.py
│   ├── auth/
│   │   ├── __init__.py
│   │   ├── dependencies.py
│   │   └── models.py
│   ├── api/
│   │   ├── __init__.py
│   │   ├── admin.py
│   │   ├── pricing.py
│   │   ├── stores.py
│   │   └── work_orders.py
│   ├── services/
│   │   ├── __init__.py
│   │   ├── pricing_engine.py
│   │   └── store_service.py
│   ├── db/
│   │   ├── __init__.py
│   │   ├── connection.py
│   │   ├── models.py
│   │   └── migrations/
│   │       └── (alembic files)
│   └── data/
│       └── mock_stores.json
└── frontend/
    ├── package.json
    ├── vite.config.ts
    ├── tailwind.config.js
    ├── index.html
    ├── public/
    │   └── logo.png
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── index.css
        ├── auth/
        │   ├── AuthProvider.tsx
        │   └── ProtectedRoute.tsx
        ├── pages/
        │   ├── Dashboard.tsx
        │   ├── CreateWorkOrder.tsx
        │   ├── WorkOrderDetail.tsx
        │   └── AdminSettings.tsx
        ├── components/
        │   ├── Layout.tsx
        │   ├── Sidebar.tsx
        │   ├── Header.tsx
        │   ├── PricingCalculator.tsx
        │   └── StatusBadge.tsx
        ├── services/
        │   └── api.ts
        └── types/
            └── index.ts
```

---

## Brand Styling Approach

Tailwind config will define custom colors from brand guidelines:
- `cream: #FFF3E3` — page backgrounds (replaces white per brand rules)
- `green-1: #AFFFD7` through `green-4: #14332D` — primary palette
- `purple-1` through `purple-3`, `orange-1` through `orange-3`, `yellow-1` through `yellow-3` — accents
- Font: Inter (Google Fonts) with Arial fallback
- Dark sidebar with Green 4 (`#14332D`), cream content area
- Green 2 (`#00C48D`) for primary action buttons
- Accessibility: minimum 3:1 contrast ratios per brand guidelines
