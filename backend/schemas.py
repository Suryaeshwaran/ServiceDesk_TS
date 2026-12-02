from datetime import datetime
from typing import Annotated, Literal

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
Priority = Literal["Low", "Medium", "High", "Critical"]


class CategoryPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str | None


class TicketCreateRequest(BaseModel):
    employee_id: EmployeeIdStr
    full_name: EmployeeNameStr
    category_id: int = Field(gt=0)
    subject: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
    ]
    description: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)
    ]
    requested_priority: Priority = "Medium"


class TicketCreated(BaseModel):
    ticket_number: str
    subject: str
    category_name: str
    requested_priority: str
    priority: str
    status: str
    created_at: datetime
    employee_id: str
    employee_name: str

class TicketSummary(BaseModel):
    ticket_number: str
    subject: str
    category_name: str
    status: str
    priority: str
    created_at: datetime
    updated_at: datetime    

class TicketHistoryEntry(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    action: str
    field_name: str | None
    old_value: str | None
    new_value: str | None
    actor_type: str
    created_at: datetime


class TicketDetail(BaseModel):
    ticket_number: str
    subject: str
    description: str
    category_name: str
    requested_priority: str
    priority: str
    status: str
    resolution_notes: str | None
    due_at: datetime | None
    created_at: datetime
    updated_at: datetime
    resolved_at: datetime | None
    closed_at: datetime | None
    employee_id: str
    employee_name: str
    history: list[TicketHistoryEntry]

class CommentCreateRequest(BaseModel):
    comment: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
    ]

class CommentPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    author_type: str
    comment: str
    created_at: datetime        

class AttachmentPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    original_filename: str
    content_type: str | None
    file_size_bytes: int
    uploader_type: str
    uploaded_at: datetime