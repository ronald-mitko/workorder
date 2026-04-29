"""
Stub authentication for development.
Replace with MSAL/Entra ID integration for production.
"""

from fastapi import APIRouter, Depends
from auth.models import UserInfo
from config import get_settings, Settings

router = APIRouter()

# Mock user for development
MOCK_USER = UserInfo(
    email="dev@advantagesolutions.net",
    name="Dev User",
    roles=["creator", "approver", "admin"],
)


def get_current_user(
    settings: Settings = Depends(get_settings),
) -> UserInfo:
    """
    Returns the current authenticated user.
    In dev mode, returns a mock user.
    Replace with MSAL token validation for production.
    """
    if settings.is_dev:
        return MOCK_USER
    # TODO: Validate bearer token via MSAL / Entra ID
    raise NotImplementedError("Production auth not yet configured")


@router.get("/me")
def get_me(user: UserInfo = Depends(get_current_user)):
    return user


@router.get("/login")
def login():
    """In dev mode, login is a no-op. In prod, redirects to Entra ID."""
    return {"message": "Dev mode — no login required", "user": MOCK_USER}


@router.post("/logout")
def logout():
    return {"message": "Logged out"}
