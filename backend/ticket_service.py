import os
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from models import (
    Employee,
    Ticket,
    TicketCategory,
    TicketHistory,
    TicketNumberCounter,
)

APP_TIMEZONE = os.getenv("APP_TIMEZONE", "Asia/Kolkata")


def get_or_create_employee(db: Session, employee_id: str, full_name: str) -> Employee:
    """Find an employee by Employee ID only, creating one if it does not exist.

    An existing employee's name is never changed here.
    """
    query = select(Employee).where(Employee.employee_id == employee_id)

    employee = db.scalar(query)
    if employee is not None:
        return employee

    try:
        with db.begin_nested():
            employee = Employee(employee_id=employee_id, full_name=full_name)
            db.add(employee)
    except IntegrityError:
        # Another request created the same employee first; use that record
        employee = db.scalar(query)
        if employee is None:
            raise
    return employee


def _next_ticket_number(db: Session) -> str:
    """Atomically take the next number for the current year (restarts each year).

    The increment is part of the caller's transaction, so if the ticket is
    not saved the number is rolled back too.
    """
    year = datetime.now(ZoneInfo(APP_TIMEZONE)).year

    statement = (
        pg_insert(TicketNumberCounter)
        .values(year=year, last_number=1)
        .on_conflict_do_update(
            index_elements=[TicketNumberCounter.year],
            set_={"last_number": TicketNumberCounter.last_number + 1},
        )
        .returning(TicketNumberCounter.last_number)
    )
    number = db.execute(statement).scalar_one()
    return f"TKT-{year}-{number:06d}"


def create_ticket(
    db: Session,
    *,
    employee: Employee,
    category: TicketCategory,
    subject: str,
    description: str,
    requested_priority: str,
) -> Ticket:
    ticket = Ticket(
        ticket_number=_next_ticket_number(db),
        employee_id=employee.id,
        category_id=category.id,
        subject=subject,
        description=description,
        requested_priority=requested_priority,
        priority=requested_priority,
        status="Open",
    )
    db.add(ticket)
    db.flush()

    db.add(
        TicketHistory(
            ticket_id=ticket.id,
            action="created",
            field_name="status",
            new_value="Open",
            actor_type="Employee",
            employee_id=employee.id,
        )
    )
    db.flush()
    return ticket