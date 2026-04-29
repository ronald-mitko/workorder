"""Service for writing to the Fabric Warehouse (dbo.ClientStoreList)."""

import struct
from datetime import datetime, date, timedelta
from decimal import Decimal

import pyodbc
from azure.identity import DefaultAzureCredential

from config import get_settings


# ---------------------------------------------------------------------------
# Connection
# ---------------------------------------------------------------------------

def _get_wh_connection():
    """Return a writable pyodbc connection to the Fabric Warehouse."""
    s = get_settings()
    endpoint = s.fabric_sql_wh or s.fabric_sql_endpoint
    db = s.fabric_wh_database or s.fabric_sql_database

    credential = DefaultAzureCredential()
    token = credential.get_token("https://database.windows.net/.default").token
    token_bytes = token.encode("utf-16-le")
    token_struct = struct.pack(f"<I{len(token_bytes)}s", len(token_bytes), token_bytes)

    conn_str = (
        f"Driver={{ODBC Driver 17 for SQL Server}};"
        f"Server={endpoint},1433;"
        f"Database={db};"
        f"Encrypt=yes;TrustServerCertificate=no;"
    )
    return pyodbc.connect(conn_str, attrs_before={1256: token_struct})


# ---------------------------------------------------------------------------
# Reference data
# ---------------------------------------------------------------------------

def get_clients() -> list[dict]:
    """Return client list from t_Ref_Dim_Clients."""
    from services.store_service import _get_fabric_connection
    conn = _get_fabric_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT ClientID, ClientName FROM t_Ref_Dim_Clients ORDER BY ClientName")
    cols = [c[0] for c in cursor.description]
    results = [dict(zip(cols, row)) for row in cursor.fetchall()]
    conn.close()
    return results


def get_periods() -> list[dict]:
    """Return distinct periods with cycle start/end dates from dim_SynCalendarDates."""
    from services.store_service import _get_fabric_connection
    conn = _get_fabric_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT
            Period,
            MIN(StartOfCycle) AS StartOfCycle,
            MAX(EndOfCycle) AS EndOfCycle,
            MIN(CycleNumber) AS CycleNumber,
            MIN(YearOfCycle) AS YearOfCycle
        FROM dim_SynCalendarDates
        WHERE Period >= 202501
        GROUP BY Period
        ORDER BY Period
    """)
    cols = [c[0] for c in cursor.description]
    results = [dict(zip(cols, row)) for row in cursor.fetchall()]
    conn.close()
    return results


# ---------------------------------------------------------------------------
# Period lookup for date → Period mapping
# ---------------------------------------------------------------------------

def _load_calendar() -> list[dict]:
    """Load the calendar table for date→period mapping."""
    from services.store_service import _get_fabric_connection
    conn = _get_fabric_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT TransDate, Period, StartOfCycle, EndOfCycle
        FROM dim_SynCalendarDates
        WHERE Period >= 202501
        ORDER BY TransDate
    """)
    cols = [c[0] for c in cursor.description]
    results = [dict(zip(cols, row)) for row in cursor.fetchall()]
    conn.close()
    return results


def _lookup_period(calendar: list[dict], d: date) -> int:
    """Find the Period for a given date."""
    for row in calendar:
        if row["TransDate"] == d:
            return int(row["Period"])
    # Fallback: closest date
    closest = min(calendar, key=lambda r: abs((r["TransDate"] - d).days))
    return int(closest["Period"])


# ---------------------------------------------------------------------------
# Row expansion: generate one row per visit window per store
# ---------------------------------------------------------------------------

def _expand_visit_rows(
    stores: list[dict],
    tier_name: str,
    cadence: str,
    number_of_visits: int,
    tier_start: date,
    tier_end: date,
    client_name: str,
    master_client_id: str,
    team: str,
    revenue_type: str,
    coverage_type: str,
    hourly_rate: float,
    time_minutes: int,
    comment: str,
    author: str,
    calendar: list[dict],
    source_id: int | None = None,
) -> list[dict]:
    """Expand stores × visit windows into flat rows for ClientStoreList."""

    # Determine visit window duration in days
    if cadence == "Weekly":
        window_days = 7
    elif cadence == "Bi-Weekly":
        window_days = 14
    elif cadence == "Monthly":
        window_days = 30
    elif cadence == "Full Project Duration":
        window_days = max(1, (tier_end - tier_start).days)
    else:
        window_days = 7  # default to weekly

    # Generate visit windows
    windows = []
    current = tier_start
    visit_count = 0
    while current < tier_end and visit_count < number_of_visits:
        window_end = min(current + timedelta(days=window_days - 1), tier_end)
        windows.append((current, window_end))
        current = window_end + timedelta(days=1)
        visit_count += 1

    # Calculate cost per call
    hours = time_minutes / 60.0
    cost_per_call = hourly_rate * hours

    now = datetime.utcnow()
    rows = []

    for store in stores:
        store_id = store.get("store_id", "")
        chain_id = store.get("chain_id", "")
        freq = store.get("store_frequency", 0) or 0

        for win_start, win_end in windows:
            period = _lookup_period(calendar, win_start)
            period_text = f"{str(period)[:4]}-{str(period)[4:]}"

            # Build composite keys
            pt = str(period)
            sid = str(store_id)
            cid = master_client_id or ""

            row = {
                "Period": period,
                "Team": team,
                "Client": client_name,
                "StoreID": int(store_id) if str(store_id).isdigit() else 0,
                "Chain Id": chain_id,
                "Client Frequency": freq,
                "Client Time": time_minutes,
                "Comment": comment,
                "Revenue Type": revenue_type,
                "Master Client ID": master_client_id,
                "Time Frame": cadence,
                "Start Date": win_start,
                "End Date": win_end,
                "Exclude From Report": None,
                "Period Text": period_text,
                "Freq-RevenueType": f"{freq}-{revenue_type}",
                "Client-Freq": f"{client_name}-{freq}",
                "Period-Team-ClientID-StoreID-RevenueType": f"{pt}-{team}-{cid}-{sid}-{revenue_type}",
                "Period-Team-StoreID": f"{pt}-{team}-{sid}",
                "Period-Team-Client-StoreID": f"{pt}-{team}-{client_name}-{sid}",
                "Period-Team-ClientID-StoreID": f"{pt}-{team}-{cid}-{sid}",
                "Period-Team-Client-ChainID": f"{pt}-{team}-{client_name}-{chain_id}",
                "Period-Team-ClientID-ChainID": f"{pt}-{team}-{cid}-{chain_id}",
                "Name": None,
                "Coverage Type": coverage_type,
                "$ Rate per Visit": cost_per_call,
                "Copy previous Period forward": None,
                "Modified": now,
                "Created": now,
                "Author": author,
                "Editor": author,
                "source_id": source_id,
            }
            rows.append(row)

    return rows


# ---------------------------------------------------------------------------
# Insert rows into warehouse
# ---------------------------------------------------------------------------

_INSERT_COLUMNS = [
    "Period", "Team", "Client", "StoreID", "[Chain Id]",
    "[Client Frequency]", "[Client Time]", "Comment", "[Revenue Type]",
    "[Master Client ID]", "[Time Frame]", "[Start Date]", "[End Date]",
    "[Exclude From Report]", "[Period Text]", "[Freq-RevenueType]",
    "[Client-Freq]", "[Period-Team-ClientID-StoreID-RevenueType]",
    "[Period-Team-StoreID]", "[Period-Team-Client-StoreID]",
    "[Period-Team-ClientID-StoreID]", "[Period-Team-Client-ChainID]",
    "[Period-Team-ClientID-ChainID]", "Name", "[Coverage Type]",
    "[$ Rate per Visit]", "[Copy previous Period forward]",
    "Modified", "Created", "Author", "Editor", "source_id",
]

_INSERT_KEYS = [
    "Period", "Team", "Client", "StoreID", "Chain Id",
    "Client Frequency", "Client Time", "Comment", "Revenue Type",
    "Master Client ID", "Time Frame", "Start Date", "End Date",
    "Exclude From Report", "Period Text", "Freq-RevenueType",
    "Client-Freq", "Period-Team-ClientID-StoreID-RevenueType",
    "Period-Team-StoreID", "Period-Team-Client-StoreID",
    "Period-Team-ClientID-StoreID", "Period-Team-Client-ChainID",
    "Period-Team-ClientID-ChainID", "Name", "Coverage Type",
    "$ Rate per Visit", "Copy previous Period forward",
    "Modified", "Created", "Author", "Editor", "source_id",
]


def insert_rows(rows: list[dict]) -> int:
    """Insert rows into dbo.ClientStoreList. Returns count of rows inserted."""
    if not rows:
        return 0

    conn = _get_wh_connection()
    cursor = conn.cursor()

    placeholders = ", ".join(["?"] * len(_INSERT_COLUMNS))
    sql = f"INSERT INTO dbo.ClientStoreList ({', '.join(_INSERT_COLUMNS)}) VALUES ({placeholders})"

    # Batch insert
    batch = []
    for row in rows:
        values = tuple(row.get(k) for k in _INSERT_KEYS)
        batch.append(values)

    cursor.fast_executemany = True
    cursor.executemany(sql, batch)
    conn.commit()
    count = len(batch)
    conn.close()
    return count


def delete_rows_by_source(source_id: int) -> int:
    """Delete existing rows from ClientStoreList by source_id."""
    conn = _get_wh_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM dbo.ClientStoreList WHERE source_id = ?", (source_id,))
    deleted = cursor.rowcount
    conn.commit()
    conn.close()
    return deleted


# ---------------------------------------------------------------------------
# High-level: publish a work order to warehouse
# ---------------------------------------------------------------------------

def publish_work_order(wo, tiers, stores_by_tier: dict, publish_opts: dict, author: str, source_id: int | None = None) -> int:
    """
    Publish a work order's stores to the warehouse.

    publish_opts keys: team, revenue_type, coverage_type, master_client_id
    stores_by_tier: {tier_id: [store_dicts]}
    """
    calendar = _load_calendar()

    all_rows = []
    for tier in tiers:
        tier_stores = stores_by_tier.get(tier.id, [])
        if not tier_stores:
            continue

        tier_start = tier.start_date or wo.project_start_date
        tier_end = tier.end_date or wo.project_end_date
        if not tier_start or not tier_end:
            continue

        hours = tier.project_time_minutes / 60.0
        cost_per_call = float(wo.hourly_rate) * hours

        rows = _expand_visit_rows(
            stores=tier_stores,
            tier_name=tier.name,
            cadence=tier.cadence or "Weekly",
            number_of_visits=tier.number_of_visits,
            tier_start=tier_start,
            tier_end=tier_end,
            client_name=wo.client_name,
            master_client_id=publish_opts.get("master_client_id", ""),
            team=publish_opts.get("team", ""),
            revenue_type=publish_opts.get("revenue_type", ""),
            coverage_type=publish_opts.get("coverage_type", ""),
            hourly_rate=float(wo.hourly_rate),
            time_minutes=tier.project_time_minutes,
            comment=wo.project_description or wo.project_name,
            author=author,
            calendar=calendar,
            source_id=source_id,
        )
        all_rows.extend(rows)

    return insert_rows(all_rows)
