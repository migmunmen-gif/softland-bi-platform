from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Optional
from ...connectors.softland_connector import (
    connector, ConnectionParams, AuthType, ConnectionState
)
import logging

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/connections", tags=["Conexión SQL Server"])


class ConnectRequest(BaseModel):
    server: str = Field(..., min_length=1, description="Nombre o IP del servidor SQL Server")
    database: str = Field(..., min_length=1, description="Nombre de la base de datos")
    auth_type: AuthType = Field(AuthType.SQL, description="Tipo de autenticación")
    username: Optional[str] = Field(None, description="Usuario SQL (solo para autenticación SQL)")
    password: Optional[str] = Field(None, description="Contraseña (solo para autenticación SQL)")
    port: int = Field(1433, ge=1, le=65535)
    timeout: int = Field(30, ge=5, le=120)
    driver: str = Field("ODBC Driver 11 for SQL Server")
    trust_server_certificate: bool = Field(True)

    def to_params(self) -> ConnectionParams:
        return ConnectionParams(
            server=self.server,
            database=self.database,
            auth_type=self.auth_type,
            username=self.username or "",
            password=self.password or "",
            port=self.port,
            timeout=self.timeout,
            driver=self.driver,
            trust_server_certificate=self.trust_server_certificate,
        )


@router.post("/test")
async def test_connection(req: ConnectRequest):
    """Prueba la conexión sin establecerla permanentemente."""
    if req.auth_type == AuthType.SQL and not req.username:
        raise HTTPException(400, "Usuario requerido para autenticación SQL.")
    result = connector.test_connection(req.to_params())
    return {
        "success": result.success,
        "state": result.state.value,
        "message": result.message,
        "server_version": result.server_version,
        "database": result.database,
        "elapsed_ms": result.elapsed_ms,
        "error_code": result.error_code,
    }


@router.post("/connect")
async def connect(req: ConnectRequest):
    """Establece la conexión activa. Reemplaza cualquier conexión existente."""
    if req.auth_type == AuthType.SQL and not req.username:
        raise HTTPException(400, "Usuario requerido para autenticación SQL.")
    if connector.get_status()["connected"]:
        connector.close_connection()
    result = connector.create_connection(req.to_params())
    return {
        "success": result.success,
        "state": result.state.value,
        "message": result.message,
        "server_version": result.server_version,
        "database": result.database,
        "elapsed_ms": result.elapsed_ms,
        "error_code": result.error_code,
    }


@router.get("/status")
async def get_status():
    """Estado actual de la conexión."""
    return connector.get_status()


@router.delete("/disconnect")
async def disconnect():
    """Cierra la conexión activa y borra las credenciales guardadas."""
    if not connector.get_status()["connected"]:
        connector.clear_saved_params()
        return {"message": "No había conexión activa."}
    connector.close_connection()
    connector.clear_saved_params()
    return {"message": "Conexión cerrada exitosamente."}


@router.get("/databases")
async def list_databases(
    server: str,
    auth_type: AuthType = AuthType.SQL,
    username: Optional[str] = None,
    password: Optional[str] = None,
    driver: str = "ODBC Driver 11 for SQL Server",
    timeout: int = 15,
    port: int = 1433,
):
    """Lista bases de datos disponibles en el servidor (usa 'master' como DB inicial)."""
    params = ConnectionParams(
        server=server,
        database="master",
        auth_type=auth_type,
        username=username or "",
        password=password or "",
        port=port,
        timeout=timeout,
        driver=driver,
    )
    try:
        dbs = connector.get_databases(params)
        return {"databases": dbs}
    except Exception as exc:
        raise HTTPException(400, str(exc))
