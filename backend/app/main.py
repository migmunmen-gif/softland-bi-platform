import json
import logging
import math
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import settings
from .api.v1 import connections as conn_router
from .api.v1 import explorer as explorer_router
from .api.v1 import analytics as analytics_router
from .api.v1 import accounting as accounting_router


# ---------------------------------------------------------------------------
# NaN-safe JSON response — replaces float NaN/Inf with null globally
# ---------------------------------------------------------------------------

def _clean_nan(obj):
    """Recursively replace NaN/Inf floats (non-JSON-compliant) with None."""
    if isinstance(obj, float) and (math.isnan(obj) or math.isinf(obj)):
        return None
    if isinstance(obj, dict):
        return {k: _clean_nan(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_clean_nan(v) for v in obj]
    return obj


class SafeJSONResponse(JSONResponse):
    """JSONResponse that converts NaN/Inf → null before serialization."""
    def render(self, content) -> bytes:
        return json.dumps(
            _clean_nan(content),
            ensure_ascii=False,
            allow_nan=False,
            separators=(",", ":"),
        ).encode("utf-8")

logging.basicConfig(
    level=logging.DEBUG if settings.DEBUG else logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    os.makedirs("data", exist_ok=True)
    logger.info("=== %s v%s iniciado ===", settings.APP_NAME, settings.APP_VERSION)

    # Ensure local auxiliary tables exist
    from .database import engine as local_engine
    from .models.account_mapping import FinancialAccountMapping
    FinancialAccountMapping.metadata.create_all(bind=local_engine)

    from .connectors.softland_connector import connector, SoftlandConnector
    saved = SoftlandConnector.load_saved_params()
    if saved:
        logger.info("Reconectando automáticamente a %s / %s ...", saved.server, saved.database)
        result = connector.create_connection(saved)
        if result.success:
            logger.info("Reconexión exitosa: %s", result.message)
        else:
            logger.warning("Reconexión automática fallida: %s", result.message)

    yield

    connector.close_connection()
    logger.info("Servidor detenido — conexión SQL Server cerrada")


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Plataforma de Inteligencia Empresarial conectada a Softland ERP via SQL Server",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    lifespan=lifespan,
    default_response_class=SafeJSONResponse,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(conn_router.router,    prefix="/api/v1")
app.include_router(explorer_router.router, prefix="/api/v1")
app.include_router(analytics_router.router, prefix="/api/v1")
app.include_router(accounting_router.router, prefix="/api/v1")


@app.get("/api/health")
async def health():
    from .connectors.softland_connector import connector
    status = connector.get_status()
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "company": settings.COMPANY_NAME,
        "connection": status,
    }


@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    logger.error("Unhandled error: %s", exc, exc_info=True)
    return JSONResponse(status_code=500, content={"detail": str(exc)})
