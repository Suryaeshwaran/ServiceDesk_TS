from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from database import get_db
from models import AuditLog, Employee
from schemas import (
    EmployeeCorrectNameRequest,
    EmployeeIdentifyRequest,
    EmployeeIdentifyResponse,
    EmployeePublic,
)

router = APIRouter(prefix="/api/employee", tags=["employee-portal"])


def _normalise(name: str) -> str:
    return " ".join(name.split()).casefold()


@router.post("/identify", response_model=EmployeeIdentifyResponse)
def identify(payload: EmployeeIdentifyRequest, db: Session = Depends(get_db)):
    """Look up an employee by Employee ID only. Read-only: creates nothing."""
    employee = db.scalar(
        select(Employee).where(Employee.employee_id == payload.employee_id)
    )

    if employee is None:
        return EmployeeIdentifyResponse(
            is_existing=False,
            employee_id=payload.employee_id,
            full_name=payload.full_name,
            name_mismatch=False,
        )

    return EmployeeIdentifyResponse(
        is_existing=True,
        employee_id=employee.employee_id,
        full_name=employee.full_name,
        name_mismatch=_normalise(employee.full_name) != _normalise(payload.full_name),
    )


@router.post("/correct-name", response_model=EmployeePublic)
def correct_name(
    payload: EmployeeCorrectNameRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Explicit, audited correction of a stored employee name."""
    employee = db.scalar(
        select(Employee).where(Employee.employee_id == payload.employee_id)
    )
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found"
        )

    if employee.full_name != payload.full_name:
        old_name = employee.full_name
        employee.full_name = payload.full_name
        db.add(
            AuditLog(
                admin_id=None,
                action="employee_name_corrected",
                entity_type="employee",
                entity_id=employee.employee_id,
                details={"old_name": old_name, "new_name": payload.full_name},
                ip_address=request.client.host if request.client else None,
                user_agent=(request.headers.get("user-agent") or "")[:500] or None,
            )
        )
        db.commit()

    return employee