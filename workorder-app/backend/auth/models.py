from pydantic import BaseModel


class UserInfo(BaseModel):
    email: str
    name: str
    roles: list[str] = []
