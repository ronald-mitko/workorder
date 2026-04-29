from pydantic_settings import BaseSettings
from functools import lru_cache
from pathlib import Path

_ENV_FILE = Path(__file__).parent / ".env"


class Settings(BaseSettings):
    app_env: str = "development"
    app_url: str = "http://localhost:5173"

    # Database — defaults to local SQLite; set to Azure SQL connection string for production
    app_database_url: str = "sqlite:///./workorder.db"

    # Entra ID (unused while stub auth is active)
    azure_client_id: str = ""
    azure_client_secret: str = ""
    azure_tenant_id: str = ""
    redirect_uri: str = "http://localhost:8000/auth/callback"

    # Fabric Lakehouse (store list)
    fabric_sql_endpoint: str = ""
    fabric_sql_database: str = ""
    fabric_store_table: str = "stores"
    fabric_store_team: str = ""  # e.g. "SSF" — filters by Team column; blank = all teams

    # Fabric Warehouse (writable — for ClientStoreList)
    fabric_sql_wh: str = ""
    fabric_wh_database: str = ""

    # Internal approvers (comma-separated emails)
    internal_approvers: str = ""

    @property
    def is_dev(self) -> bool:
        return self.app_env == "development"

    model_config = {"env_file": str(_ENV_FILE), "env_file_encoding": "utf-8"}


@lru_cache
def get_settings() -> Settings:
    return Settings()
