from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import logging

from fastapi import Depends, FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal, engine, get_db, init_db
from app.routers.admin import router as admin_router
from app.routers.auth import router as auth_router
from app.routers.calendar import router as calendar_router
from app.routers.export import router as export_router
from app.routers.habits import router as habits_router
from app.routers.insights import router as insights_router
from app.services.admin_seed import ensure_admin_user

logger = logging.getLogger("fazztracker")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    if settings.is_using_default_jwt_secret:
        logger.warning(
            "Using default local development JWT_SECRET_KEY. "
            "Configure a strong JWT_SECRET_KEY in .env before deploying."
        )
    init_db()
    with SessionLocal() as db_session:
        ensure_admin_user(db_session)
    yield
    engine.dispose()


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(habits_router)
app.include_router(calendar_router)
app.include_router(export_router)
app.include_router(insights_router)


@app.get("/api/health", tags=["health"])
def health_check(db: Session = Depends(get_db)) -> JSONResponse:
    try:
        db.execute(text("SELECT 1"))
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={"status": "ok", "database": "connected"},
        )
    except SQLAlchemyError:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "error", "database": "unavailable"},
        )

settings.static_dir.mkdir(parents=True, exist_ok=True)
app.mount("/static", StaticFiles(directory=str(settings.static_dir)), name="static_assets")
app.mount("/", StaticFiles(directory=str(settings.static_dir), html=True), name="frontend")
