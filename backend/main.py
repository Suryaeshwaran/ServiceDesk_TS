from sqlalchemy import text
from database import engine
from fastapi import FastAPI
from admin_auth import router as admin_auth_router
from employee_portal import router as employee_portal_router

app = FastAPI(title="ServiceDesk API")

app.include_router(admin_auth_router)
app.include_router(employee_portal_router)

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
