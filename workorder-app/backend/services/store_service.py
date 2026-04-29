"""
Store data service.
Uses Fabric Lakehouse SQL when FABRIC_SQL_ENDPOINT + FABRIC_SQL_DATABASE are set,
otherwise falls back to the local mock JSON file.

Stores are cached in memory with a TTL to avoid hitting Fabric on every request.
"""

import json
import logging
import struct
import time
from pathlib import Path
from functools import lru_cache

from config import get_settings

logger = logging.getLogger(__name__)

_MOCK_DATA_PATH = Path(__file__).parent.parent / "data" / "mock_stores.json"

# In-memory cache for Fabric stores
_fabric_cache: list[dict] | None = None
_fabric_cache_time: float = 0
_CACHE_TTL = 3600  # 1 hour


def _using_fabric() -> bool:
    s = get_settings()
    return bool(s.fabric_sql_endpoint and s.fabric_sql_database)


def _get_fabric_connection():
    """Return a pyodbc connection using Entra token auth (DefaultAzureCredential)."""
    import pyodbc
    from azure.identity import DefaultAzureCredential

    s = get_settings()
    credential = DefaultAzureCredential()
    token = credential.get_token("https://database.windows.net/.default").token

    token_bytes = token.encode("utf-16-le")
    token_struct = struct.pack(f"<I{len(token_bytes)}s", len(token_bytes), token_bytes)

    conn_str = (
        f"Driver={{ODBC Driver 17 for SQL Server}};"
        f"Server={s.fabric_sql_endpoint},1433;"
        f"Database={s.fabric_sql_database};"
        f"Encrypt=yes;TrustServerCertificate=no;"
    )
    return pyodbc.connect(conn_str, attrs_before={1256: token_struct})


def _rows_to_dicts(cursor) -> list[dict]:
    columns = [col[0] for col in cursor.description]
    return [dict(zip(columns, row)) for row in cursor.fetchall()]


def _normalize_store(row: dict) -> dict:
    """Map Fabric column names to the shape the app expects."""
    return {
        "store_id":       str(row.get("StoreId", "")),
        "store_number":   str(row.get("StoreNumber", "")),
        "store_name":     row.get("StoreName", ""),
        "address":        row.get("Address", ""),
        "city":           row.get("City", ""),
        "state":          row.get("State", ""),
        "zip":            str(row.get("ZipCode", "")),
        "region":         row.get("ROMName", ""),
        "district":       row.get("RSName", ""),
        "store_priority": int(row.get("StorePriority", 1) or 1),
        "store_frequency": int(row.get("StoreFrequency", 0) or 0),
        "chain_id":       str(row.get("StoreArtsChainId", "") or ""),
        "master_chain":   row.get("ArtsMasterChainName", ""),
        "chain":          row.get("ArtsChainName", ""),
        "dro":            row.get("DROName", ""),
        "rsm":            row.get("RSMName", ""),
        "team":           row.get("Team", ""),
    }


_FABRIC_COLUMNS = (
    "StoreId, StoreNumber, StoreName, Address, City, State, ZipCode, "
    "StorePriority, StoreFrequency, StoreArtsChainId, ArtsMasterChainName, ArtsChainName, "
    "ROMName, RSName, DROName, RSMName, Team"
)


def _load_fabric_stores() -> list[dict]:
    global _fabric_cache, _fabric_cache_time

    now = time.time()
    if _fabric_cache is not None and (now - _fabric_cache_time) < _CACHE_TTL:
        return _fabric_cache

    s = get_settings()
    table = s.fabric_store_table

    team_filter = ""
    if s.fabric_store_team:
        team_filter = f"AND Team = '{s.fabric_store_team}'"

    query = f"""
        SELECT {_FABRIC_COLUMNS}
        FROM {table}
        WHERE Period = (SELECT MAX(Period) FROM {table})
        {team_filter}
    """

    t0 = time.time()
    conn = _get_fabric_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(query)
        rows = _rows_to_dicts(cursor)
        stores = [_normalize_store(r) for r in rows]
        logger.info("Loaded %d stores from Fabric in %.1fs", len(stores), time.time() - t0)
        _fabric_cache = stores
        _fabric_cache_time = now
        return stores
    finally:
        conn.close()


def invalidate_store_cache():
    """Force reload from Fabric on next request."""
    global _fabric_cache, _fabric_cache_time
    _fabric_cache = None
    _fabric_cache_time = 0


@lru_cache(maxsize=1)
def _load_mock_stores() -> list[dict]:
    with open(_MOCK_DATA_PATH, "r") as f:
        return json.load(f)


def _load_stores() -> list[dict]:
    if _using_fabric():
        try:
            return _load_fabric_stores()
        except Exception:
            logger.exception("Fabric store load failed, falling back to mock")
            return _load_mock_stores()
    return _load_mock_stores()


def get_stores(
    region: str | None = None,
    state: str | None = None,
    district: str | None = None,
    master_chain: str | None = None,
    chain: str | None = None,
    search: str | None = None,
) -> list[dict]:
    stores = _load_stores()

    if region:
        stores = [s for s in stores if s["region"].lower() == region.lower()]
    if state:
        stores = [s for s in stores if s["state"].lower() == state.lower()]
    if district:
        stores = [s for s in stores if s["district"].lower() == district.lower()]
    if master_chain:
        stores = [s for s in stores if s.get("master_chain", "").lower() == master_chain.lower()]
    if chain:
        stores = [s for s in stores if s.get("chain", "").lower() == chain.lower()]
    if search:
        q = search.lower()
        stores = [
            s for s in stores
            if q in s["store_name"].lower()
            or q in s["store_number"].lower()
            or q in s["city"].lower()
        ]

    return stores


def get_regions() -> list[str]:
    return sorted(set(s["region"] for s in _load_stores() if s["region"]))


def get_districts(region: str | None = None) -> list[str]:
    stores = _load_stores()
    if region:
        stores = [s for s in stores if s["region"].lower() == region.lower()]
    return sorted(set(s["district"] for s in stores if s["district"]))


def get_master_chains() -> list[str]:
    return sorted(set(s.get("master_chain", "") for s in _load_stores() if s.get("master_chain")))


def get_chains(master_chain: str | None = None) -> list[str]:
    stores = _load_stores()
    if master_chain:
        stores = [s for s in stores if s.get("master_chain", "").lower() == master_chain.lower()]
    return sorted(set(s.get("chain", "") for s in stores if s.get("chain")))


def get_states(master_chain: str | None = None, chain: str | None = None) -> list[str]:
    stores = _load_stores()
    if master_chain:
        stores = [s for s in stores if s.get("master_chain", "").lower() == master_chain.lower()]
    if chain:
        stores = [s for s in stores if s.get("chain", "").lower() == chain.lower()]
    return sorted(set(s["state"] for s in stores if s["state"]))
