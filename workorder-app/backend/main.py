from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import get_settings
from api import comments, stores, store_list, work_orders

from auth.dependencies import router as auth_router

settings = get_settings()

app = FastAPI(
    title="Work Order Automation Platform",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.app_url, "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Routes
app.include_router(auth_router, prefix="/auth", tags=["auth"])
app.include_router(work_orders.router, prefix="/api/work-orders", tags=["work-orders"])
app.include_router(stores.router, prefix="/api/stores", tags=["stores"])
app.include_router(comments.router, prefix="/api/work-orders", tags=["comments"])
app.include_router(store_list.router, prefix="/api/mcc", tags=["mcc"])


@app.get("/health")
def health_check():
    s = get_settings()
    return {
        "status": "ok",
        "env": s.app_env,
        "fabric_endpoint": bool(s.fabric_sql_endpoint),
        "fabric_db": s.fabric_sql_database,
        "fabric_table": s.fabric_store_table,
    }
