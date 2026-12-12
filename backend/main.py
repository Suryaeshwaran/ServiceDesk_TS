from sqlalchemy import text
from database import engine
from fastapi import FastAPI
from admin_auth import router as admin_auth_router
from fastapi import Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError
from employee_auth import router as employee_auth_router
from employee_portal import router as employee_portal_router
from admin_tickets import router as admin_tickets_router
from admin_ticket_content import router as admin_ticket_content_router
from admin_dashboard import router as admin_dashboard_router
from admin_audit import router as admin_audit_router
from admin_categories import router as admin_categories_router
from admin_admins import router as admin_admins_router
from admin_reports import router as admin_reports_router
from admin_employees import router as admin_employees_router

app = FastAPI(title="ServiceDesk API")

app.include_router(admin_auth_router)
app.include_router(employee_auth_router)
app.include_router(employee_portal_router)
app.include_router(admin_ticket_content_router)
app.include_router(admin_tickets_router)
app.include_router(admin_dashboard_router)
app.include_router(admin_audit_router)
app.include_router(admin_categories_router)
app.include_router(admin_admins_router)
app.include_router(admin_reports_router)
app.include_router(admin_employees_router)


@app.get("/")
def root():
    return {"message": "ServiceDesk API is running"}

@app.get("/health")
def health():
    return {"status": "healthy"}

@app.get("/db-health")
def db_health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {"database": "connected"}

    except Exception as e:
        return {"database": "error", "detail": str(e)}

@app.exception_handler(DataError)
def data_error_handler(request: Request, exc: DataError):
    return JSONResponse(status_code=422, content={"detail": "Invalid characters in input"})