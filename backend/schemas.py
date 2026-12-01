from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

AdminIdStr = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)
]


class LoginRequest(BaseModel):
    admin_id: AdminIdStr
    # Upper bound stops absurdly long inputs from reaching the hasher
    password: str = Field(min_length=1, max_length=128)


class AdminPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    admin_id: str
    full_name: str
    role_name: str
    last_login_at: datetime | None
