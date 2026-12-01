from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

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

def _collapse_spaces(value: str) -> str:
    return " ".join(value.split())


EmployeeIdStr = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_upper=True, min_length=1, max_length=50
    ),
]

EmployeeNameStr = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_upper=True, min_length=1, max_length=150
    ),
    AfterValidator(_collapse_spaces),
]


class EmployeeIdentifyRequest(BaseModel):
    employee_id: EmployeeIdStr
    full_name: EmployeeNameStr


class EmployeeIdentifyResponse(BaseModel):
    is_existing: bool
    employee_id: str
    # Stored name if the employee exists, otherwise the name that was entered
    full_name: str
    name_mismatch: bool

class EmployeeCorrectNameRequest(BaseModel):
    employee_id: EmployeeIdStr
    full_name: EmployeeNameStr


class EmployeePublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    employee_id: str
    full_name: str    
