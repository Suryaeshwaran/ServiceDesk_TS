from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, field_validator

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
    # Optional: required only for an Employee ID that is not registered yet
    full_name: EmployeeNameStr | None = None

    @field_validator("full_name", mode="before")
    @classmethod
    def blank_name_is_none(cls, value):
        if isinstance(value, str) and not value.strip():
            return None
        return value


class EmployeeIdentifyResponse(BaseModel):
    is_existing: bool
    employee_id: str
    # Stored name if the employee exists, otherwise the name that was entered
    full_name: str
    name_mismatch: bool

class EmployeeCorrectNameRequest(BaseModel):
    employee_id: EmployeeIdStr
    full_name: EmployeeNameStr


class EmployeeLoginRequest(BaseModel):
    employee_id: EmployeeIdStr
    # Upper bound stops absurdly long inputs from reaching the hasher
    password: str = Field(min_length=1, max_length=128)


class EmployeeChangePasswordRequest(BaseModel):
    current_password: str = Field(max_length=500)
    new_password: str = Field(max_length=500)


class EmployeeMePublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    employee_id: str
    full_name: str
    last_login_at: datetime | None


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

Status = Literal["Open", "In Progress", "Pending", "Resolved", "Closed"]


class AdminTicketSummary(BaseModel):
    ticket_number: str
    subject: str
    category_name: str
    status: str
    priority: str
    requested_priority: str
    employee_id: str
    employee_name: str
    assigned_admin_id: int | None
    assigned_admin_name: str | None
    created_at: datetime
    updated_at: datetime


class AdminTicketPage(BaseModel):
    items: list[AdminTicketSummary]
    total: int
    page: int
    page_size: int

class AdminHistoryEntry(BaseModel):
    action: str
    field_name: str | None
    old_value: str | None
    new_value: str | None
    actor_type: str
    actor_name: str | None
    created_at: datetime


class AdminTicketDetail(BaseModel):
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
    assigned_admin_id: int | None
    assigned_admin_name: str | None
    allowed_next_statuses: list[str]
    history: list[AdminHistoryEntry]

class AssignRequest(BaseModel):
    # Required, but null means "unassign"
    assigned_admin_id: Annotated[int, Field(gt=0)] | None


class PriorityUpdateRequest(BaseModel):
    priority: Priority


class StatusUpdateRequest(BaseModel):
    status: Status
    resolution_notes: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, max_length=5000)
        ]
        | None
    ) = None

class AdminCommentPublic(BaseModel):
    id: int
    author_type: str
    author_name: str | None
    comment: str
    created_at: datetime


class AdminAttachmentPublic(BaseModel):
    id: int
    original_filename: str
    content_type: str | None
    file_size_bytes: int
    uploader_type: str
    uploader_name: str | None
    uploaded_at: datetime

class DashboardSummary(BaseModel):
    total: int
    by_status: dict[str, int]
    active_by_priority: dict[str, int]
    unassigned: int
    assigned_to_me: int


class LookupCategory(BaseModel):
    id: int
    name: str
    is_active: bool


class LookupAdmin(BaseModel):
    id: int
    admin_id: str
    full_name: str
    is_active: bool


class AdminLookups(BaseModel):
    categories: list[LookupCategory]
    admins: list[LookupAdmin]

class AuditLogEntry(BaseModel):
    id: int
    created_at: datetime
    action: str
    entity_type: str
    entity_id: str | None
    admin_id: int | None
    actor: str | None
    details: dict | None
    ip_address: str | None
    user_agent: str | None


class AuditLogPage(BaseModel):
    items: list[AuditLogEntry]
    total: int
    page: int
    page_size: int


class AuditFilterOptions(BaseModel):
    actions: list[str]
    entity_types: list[str]

CategoryNameStr = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=100),
    AfterValidator(_collapse_spaces),
]

CategoryDescriptionStr = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=255)
]


class CategoryCreateRequest(BaseModel):
    name: CategoryNameStr
    description: CategoryDescriptionStr | None = None


class CategoryUpdateRequest(BaseModel):
    # A field that is left out is unchanged. For description, "" or null clears it.
    name: CategoryNameStr | None = None
    description: CategoryDescriptionStr | None = None


class CategoryAdminItem(BaseModel):
    id: int
    name: str
    description: str | None
    is_active: bool
    ticket_count: int

class AdminAccountItem(BaseModel):
    id: int
    admin_id: str
    full_name: str
    role_name: str
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime
    active_ticket_count: int


# The max lengths only stop huge inputs; readable rules are checked in the routes
class AdminCreateRequest(BaseModel):
    admin_id: str = Field(max_length=100)
    full_name: str = Field(max_length=300)
    password: str = Field(max_length=500)


class AdminUpdateRequest(BaseModel):
    full_name: str = Field(max_length=300)


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(max_length=500)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(max_length=500)
    new_password: str = Field(max_length=500)

class AdminEmployeeItem(BaseModel):
    # Never includes the password hash; only whether a password is set
    id: int
    employee_id: str
    full_name: str
    is_active: bool
    has_password: bool
    last_login_at: datetime | None
    password_changed_at: datetime | None
    created_at: datetime
    ticket_count: int


class AdminEmployeeCreateRequest(BaseModel):
    employee_id: str = Field(max_length=100)
    full_name: str = Field(max_length=300)
    password: str = Field(max_length=500)


class AdminEmployeeUpdateRequest(BaseModel):
    full_name: str = Field(max_length=300)


class AdminEmployeeResetPasswordRequest(BaseModel):
    new_password: str = Field(max_length=500)


class EmployeeImportRowError(BaseModel):
    row: int
    message: str


class EmployeeImportResult(BaseModel):
    # dry_run: nothing is saved, the file is only checked
    dry_run: bool
    # saved: True only when the rows were written to the database
    saved: bool
    total_rows: int
    valid_rows: int
    errors: list[EmployeeImportRowError]


class DailyCount(BaseModel):
    day: date
    created: int
    resolved: int


class CategoryStat(BaseModel):
    category_id: int
    name: str
    is_active: bool
    created: int
    active: int


class WorkloadStat(BaseModel):
    admin_id: int | None
    name: str
    is_active: bool
    active_tickets: int


class OldestTicket(BaseModel):
    ticket_number: str
    subject: str
    status: str
    priority: str
    assigned_admin_name: str | None
    created_at: datetime


class DashboardStatistics(BaseModel):
    days: int
    start_date: date
    end_date: date
    created_total: int
    resolved_total: int
    avg_resolution_seconds: float | None
    daily: list[DailyCount]
    by_category: list[CategoryStat]
    workload: list[WorkloadStat]
    oldest_active: list[OldestTicket]

class SummaryRow(BaseModel):
    group: str
    name: str
    created: int
    resolved: int
    active_now: int
    avg_resolution_seconds: float | None


class SummaryReport(BaseModel):
    today: date
    date_from: date
    date_to: date
    days: int
    created_total: int
    resolved_total: int
    avg_resolution_seconds: float | None
    by_category: list[SummaryRow]
    by_priority: list[SummaryRow]
    by_status: list[SummaryRow]

class WorkloadRow(BaseModel):
    admin_pk: int | None
    admin_id: str | None
    name: str
    is_active: bool
    active_now: int
    resolved: int
    avg_resolution_seconds: float | None

class WorkloadReport(BaseModel):
    date_from: date
    date_to: date
    days: int
    rows: list[WorkloadRow]   

class TicketExportCount(BaseModel):
    count: int
    limit: int
    date_from: date
    date_to: date     