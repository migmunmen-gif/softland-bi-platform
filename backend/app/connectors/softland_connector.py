"""
Softland ERP — SQL Server Connector (READ-ONLY)

Real pyodbc/SQLAlchemy connector. Never issues UPDATE, DELETE or INSERT.
All user-supplied SQL is validated before execution.
"""

from __future__ import annotations

import base64
import json
import logging
import re
import time
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from typing import Any, Optional

import pyodbc
from sqlalchemy import create_engine, text, inspect
from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError, SQLAlchemyError

# Local file for auto-reconnect on startup (stored in user home dir)
_CREDS_FILE = Path.home() / ".softland_connection.json"

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Types
# ---------------------------------------------------------------------------

class AuthType(str, Enum):
    SQL = "sql"
    WINDOWS = "windows"


class ConnectionState(str, Enum):
    DISCONNECTED = "disconnected"
    CONNECTING = "connecting"
    CONNECTED = "connected"
    ERROR = "error"
    TIMEOUT = "timeout"


@dataclass
class ConnectionParams:
    server: str
    database: str
    auth_type: AuthType = AuthType.SQL
    username: str = ""
    password: str = ""
    port: int = 1433
    timeout: int = 30
    driver: str = "ODBC Driver 11 for SQL Server"
    encrypt: bool = False
    trust_server_certificate: bool = True


@dataclass
class ConnectionResult:
    success: bool
    state: ConnectionState
    message: str
    server_version: str = ""
    database: str = ""
    elapsed_ms: int = 0
    error_code: str = ""


@dataclass
class TableInfo:
    name: str
    schema: str
    row_count: int = 0
    columns: list[dict] = field(default_factory=list)


@dataclass
class ERPModule:
    name: str
    display_name: str
    tables: list[str]
    detected_tables: list[str] = field(default_factory=list)
    record_counts: dict[str, int] = field(default_factory=dict)

    @property
    def is_detected(self) -> bool:
        return len(self.detected_tables) > 0

    @property
    def coverage_pct(self) -> float:
        if not self.tables:
            return 0.0
        return round(len(self.detected_tables) / len(self.tables) * 100, 1)


# ---------------------------------------------------------------------------
# Softland ERP table catalog
# ---------------------------------------------------------------------------

SOFTLAND_MODULES: list[ERPModule] = [
    ERPModule(
        name="contabilidad",
        display_name="Contabilidad",
        tables=[
            "CWMOVIM", "CWCPBTE", "CWPCTAS", "CWTAUXI", "CWTCana",
            "CWTCarg", "CWTAreN", "CWParam", "Auxilmp", "CWBcoCta",
            "CWCpbTi", "CWMovCB", "CWMovEF", "CWDetLi", "CWTCaja",
            "CWTCart", "CWMovTi", "CWSalDetCta", "CWTCCos",
            "CWTConV", "CWTDetG", "CWTDetL",
        ],
    ),
    ERPModule(
        name="inventario",
        display_name="Inventario",
        tables=["IW_GSAEN", "IW_GMOVI", "IW_TPROD", "IW_TGRUPO", "IW_TSUBGR"],
    ),
    ERPModule(
        name="ventas",
        display_name="Ventas",
        tables=["NW_NVENTA", "NW_DETNV"],
    ),
    ERPModule(
        name="compras",
        display_name="Compras",
        tables=["OWORDENCOM", "OWORDENDET", "PWDOCCOM", "PWCONTR"],
    ),
    ERPModule(
        name="rrhh",
        display_name="RRHH",
        tables=["SW_PERSONAL", "SW_VARIABLEPERSONA", "SW_VARIABLE"],
    ),
]


# ---------------------------------------------------------------------------
# Read-only guard
# ---------------------------------------------------------------------------

_FORBIDDEN_PATTERN = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|TRUNCATE|EXEC|EXECUTE|"
    r"MERGE|GRANT|REVOKE|DENY|sp_|xp_)\b",
    re.IGNORECASE,
)


def _assert_readonly(sql: str) -> None:
    stripped = sql.strip().upper()
    if not stripped.startswith("SELECT"):
        raise PermissionError("Solo se permiten consultas SELECT en Softland ERP.")
    if _FORBIDDEN_PATTERN.search(sql):
        raise PermissionError(
            "La consulta contiene operaciones no permitidas. Solo SELECT."
        )


# ---------------------------------------------------------------------------
# Connection string builder
# ---------------------------------------------------------------------------

def _build_connection_string(p: ConnectionParams) -> str:
    server = f"{p.server},{p.port}" if p.port != 1433 else p.server
    parts = [
        f"DRIVER={{{p.driver}}}",
        f"SERVER={server}",
        f"DATABASE={p.database}",
        f"Connect Timeout={p.timeout}",
    ]
    if p.auth_type == AuthType.WINDOWS:
        parts.append("Trusted_Connection=yes")
    else:
        parts += [f"UID={p.username}", f"PWD={p.password}"]
    if p.encrypt:
        parts.append("Encrypt=yes")
    if p.trust_server_certificate:
        parts.append("TrustServerCertificate=yes")
    return ";".join(parts)


def _build_sqlalchemy_url(p: ConnectionParams) -> str:
    conn_str = _build_connection_string(p)
    from urllib.parse import quote_plus
    return f"mssql+pyodbc:///?odbc_connect={quote_plus(conn_str)}"


# ---------------------------------------------------------------------------
# Connector class
# ---------------------------------------------------------------------------

class SoftlandConnector:
    def __init__(self) -> None:
        self._engine: Optional[Engine] = None
        self._params: Optional[ConnectionParams] = None
        self._state: ConnectionState = ConnectionState.DISCONNECTED
        self._server_version: str = ""

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def create_connection(self, params: ConnectionParams) -> ConnectionResult:
        """Establish connection. Call test_connection() first if you want a dry-run."""
        t0 = time.monotonic()
        self._state = ConnectionState.CONNECTING
        try:
            engine = create_engine(
                _build_sqlalchemy_url(params),
                pool_size=5,
                max_overflow=10,
                pool_timeout=params.timeout,
                pool_pre_ping=True,
            )
            with engine.connect() as conn:
                row = conn.execute(text("SELECT @@VERSION, DB_NAME()")).fetchone()
                self._server_version = row[0].split("\n")[0].strip() if row else ""
                database = row[1] if row else params.database

            self._engine = engine
            self._params = params
            self._state = ConnectionState.CONNECTED
            elapsed = int((time.monotonic() - t0) * 1000)
            logger.info("Conectado a %s / %s en %dms", params.server, params.database, elapsed)
            self._save_params()
            return ConnectionResult(
                success=True,
                state=ConnectionState.CONNECTED,
                message=f"Conectado exitosamente a {params.server}",
                server_version=self._server_version,
                database=database,
                elapsed_ms=elapsed,
            )
        except OperationalError as exc:
            self._state = ConnectionState.ERROR
            return self._handle_connection_error(exc, t0)
        except Exception as exc:
            self._state = ConnectionState.ERROR
            elapsed = int((time.monotonic() - t0) * 1000)
            logger.error("Error inesperado: %s", exc)
            return ConnectionResult(
                success=False,
                state=ConnectionState.ERROR,
                message=str(exc),
                elapsed_ms=elapsed,
                error_code="UNEXPECTED_ERROR",
            )

    def test_connection(self, params: ConnectionParams) -> ConnectionResult:
        """Dry-run: connect, ping, disconnect. Does NOT persist the connection."""
        t0 = time.monotonic()
        try:
            url = _build_sqlalchemy_url(params)
            engine = create_engine(url, pool_pre_ping=True)
            with engine.connect() as conn:
                row = conn.execute(text("SELECT @@VERSION, DB_NAME()")).fetchone()
                version = row[0].split("\n")[0].strip() if row else ""
                database = row[1] if row else params.database
            engine.dispose()
            elapsed = int((time.monotonic() - t0) * 1000)
            return ConnectionResult(
                success=True,
                state=ConnectionState.CONNECTED,
                message="Prueba de conexión exitosa",
                server_version=version,
                database=database,
                elapsed_ms=elapsed,
            )
        except OperationalError as exc:
            return self._handle_connection_error(exc, t0)
        except Exception as exc:
            elapsed = int((time.monotonic() - t0) * 1000)
            return ConnectionResult(
                success=False,
                state=ConnectionState.ERROR,
                message=str(exc),
                elapsed_ms=elapsed,
                error_code="UNEXPECTED_ERROR",
            )

    def get_databases(self, params: Optional[ConnectionParams] = None) -> list[str]:
        """List accessible databases on the server (requires VIEW SERVER STATE or similar)."""
        engine = self._get_engine(params)
        sql = "SELECT name FROM sys.databases WHERE state_desc = 'ONLINE' ORDER BY name"
        with engine.connect() as conn:
            rows = conn.execute(text(sql)).fetchall()
        if params:
            engine.dispose()
        return [r[0] for r in rows if r[0] not in ("master", "tempdb", "model", "msdb")]

    def get_tables(self, schema: str = "dbo") -> list[dict]:
        """Return table list with schema info from the connected database."""
        self._require_connected()
        sql = """
            SELECT
                t.TABLE_SCHEMA,
                t.TABLE_NAME,
                t.TABLE_TYPE,
                p.rows AS row_count
            FROM INFORMATION_SCHEMA.TABLES t
            LEFT JOIN sys.partitions p
                ON p.object_id = OBJECT_ID(t.TABLE_SCHEMA + '.' + t.TABLE_NAME)
                AND p.index_id IN (0, 1)
            WHERE t.TABLE_TYPE IN ('BASE TABLE', 'VIEW')
            ORDER BY t.TABLE_SCHEMA, t.TABLE_NAME
        """
        with self._engine.connect() as conn:
            rows = conn.execute(text(sql)).fetchall()
        return [
            {
                "schema": r[0],
                "name": r[1],
                "type": r[2],
                "row_count": r[3] or 0,
            }
            for r in rows
        ]

    def get_columns(self, table_name: str, schema: str = "dbo") -> list[dict]:
        """Return column metadata for a given table."""
        self._require_connected()
        sql = """
            SELECT
                c.COLUMN_NAME,
                c.DATA_TYPE,
                c.CHARACTER_MAXIMUM_LENGTH,
                c.IS_NULLABLE,
                c.COLUMN_DEFAULT,
                c.ORDINAL_POSITION,
                CASE WHEN pk.COLUMN_NAME IS NOT NULL THEN 1 ELSE 0 END AS is_primary_key
            FROM INFORMATION_SCHEMA.COLUMNS c
            LEFT JOIN (
                SELECT ku.COLUMN_NAME
                FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
                JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE ku
                    ON tc.CONSTRAINT_NAME = ku.CONSTRAINT_NAME
                    AND tc.TABLE_NAME = ku.TABLE_NAME
                WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
                  AND ku.TABLE_NAME = :table
                  AND ku.TABLE_SCHEMA = :schema
            ) pk ON c.COLUMN_NAME = pk.COLUMN_NAME
            WHERE c.TABLE_NAME = :table AND c.TABLE_SCHEMA = :schema
            ORDER BY c.ORDINAL_POSITION
        """
        with self._engine.connect() as conn:
            rows = conn.execute(
                text(sql), {"table": table_name, "schema": schema}
            ).fetchall()
        return [
            {
                "name": r[0],
                "data_type": r[1],
                "max_length": r[2],
                "nullable": r[3] == "YES",
                "default": r[4],
                "position": r[5],
                "is_pk": bool(r[6]),
            }
            for r in rows
        ]

    def get_row_count(self, table_name: str, schema: str = "dbo") -> int:
        """Fast row count using sys.partitions."""
        self._require_connected()
        sql = """
            SELECT SUM(p.rows)
            FROM sys.partitions p
            JOIN sys.tables t ON t.object_id = p.object_id
            JOIN sys.schemas s ON s.schema_id = t.schema_id
            WHERE s.name = :schema AND t.name = :table
              AND p.index_id IN (0, 1)
        """
        with self._engine.connect() as conn:
            row = conn.execute(
                text(sql), {"schema": schema, "table": table_name}
            ).fetchone()
        return int(row[0]) if row and row[0] else 0

    def execute_query(
        self,
        sql: str,
        params: Optional[dict] = None,
        max_rows: int = 1000,
    ) -> dict:
        """Execute a SELECT query and return rows + column names."""
        self._require_connected()
        _assert_readonly(sql)
        safe_sql = f"SELECT TOP {max_rows} * FROM ({sql}) AS _q"
        with self._engine.connect() as conn:
            result = conn.execute(text(safe_sql), params or {})
            columns = list(result.keys())
            rows = [dict(zip(columns, row)) for row in result.fetchall()]
        return {"columns": columns, "rows": rows, "count": len(rows)}

    def execute_readonly_sql(
        self,
        sql: str,
        params: Optional[dict] = None,
    ) -> tuple[list[str], list[dict]]:
        """Execute a validated SELECT without TOP wrapping (for paginated queries)."""
        self._require_connected()
        _assert_readonly(sql)
        with self._engine.connect() as conn:
            result = conn.execute(text(sql), params or {})
            columns = list(result.keys())
            rows = [
                {col: (str(v) if v is not None else None) for col, v in zip(columns, row)}
                for row in result.fetchall()
            ]
        return columns, rows

    def preview_table(
        self, table_name: str, schema: str = "dbo", limit: int = 50
    ) -> dict:
        """Return first N rows of a table (SELECT only, safe)."""
        self._require_connected()
        sql = f"SELECT TOP {int(limit)} * FROM [{schema}].[{table_name}]"
        with self._engine.connect() as conn:
            result = conn.execute(text(sql))
            columns = list(result.keys())
            rows = []
            for row in result.fetchall():
                rows.append({
                    col: (str(val) if val is not None else None)
                    for col, val in zip(columns, row)
                })
        return {"columns": columns, "rows": rows}

    def detect_erp_modules(self) -> list[dict]:
        """Detect which Softland ERP modules are present in the connected database."""
        self._require_connected()
        all_tables = {t["name"].upper() for t in self.get_tables()}
        result = []
        for module in SOFTLAND_MODULES:
            detected = [t for t in module.tables if t.upper() in all_tables]
            counts: dict[str, int] = {}
            for t in detected:
                try:
                    counts[t] = self.get_row_count(t)
                except Exception:
                    counts[t] = 0
            result.append({
                "name": module.name,
                "display_name": module.display_name,
                "total_tables": len(module.tables),
                "detected_tables": detected,
                "missing_tables": [t for t in module.tables if t not in detected],
                "coverage_pct": round(len(detected) / len(module.tables) * 100, 1),
                "record_counts": counts,
                "is_detected": len(detected) > 0,
                "total_records": sum(counts.values()),
            })
        return result

    def get_status(self) -> dict:
        """Return current connection status."""
        return {
            "state": self._state.value,
            "connected": self._state == ConnectionState.CONNECTED,
            "server": self._params.server if self._params else None,
            "database": self._params.database if self._params else None,
            "auth_type": self._params.auth_type.value if self._params else None,
            "server_version": self._server_version,
        }

    def close_connection(self) -> None:
        """Dispose engine and reset state."""
        if self._engine:
            self._engine.dispose()
            self._engine = None
        self._params = None
        self._state = ConnectionState.DISCONNECTED
        self._server_version = ""
        # Reset all cached state so next connection re-detects everything
        try:
            from ..etl.extractors import base_extractor
            base_extractor._detected_schema    = None
            base_extractor._max_periodo_cache  = None
        except Exception:
            pass
        logger.info("Conexión cerrada")

    # ------------------------------------------------------------------
    # Connection persistence (local file — no network transmission)
    # ------------------------------------------------------------------

    def _save_params(self) -> None:
        """Persist connection params locally so the server auto-reconnects after restart."""
        if not self._params:
            return
        try:
            data = {
                "server": self._params.server,
                "database": self._params.database,
                "auth_type": self._params.auth_type.value,
                "username": self._params.username,
                "pwd": base64.b64encode(self._params.password.encode()).decode(),
                "port": self._params.port,
                "driver": self._params.driver,
                "timeout": self._params.timeout,
                "encrypt": self._params.encrypt,
                "trust_server_certificate": self._params.trust_server_certificate,
            }
            _CREDS_FILE.write_text(json.dumps(data, indent=2), encoding="utf-8")
            logger.info("Conexión guardada en %s", _CREDS_FILE)
        except Exception as exc:
            logger.warning("No se pudo guardar la conexión: %s", exc)

    @staticmethod
    def load_saved_params() -> Optional["ConnectionParams"]:
        """Load previously saved connection params from disk."""
        if not _CREDS_FILE.exists():
            return None
        try:
            data = json.loads(_CREDS_FILE.read_text(encoding="utf-8"))
            pwd = base64.b64decode(data.get("pwd", "")).decode()
            return ConnectionParams(
                server=data["server"],
                database=data["database"],
                auth_type=AuthType(data.get("auth_type", AuthType.SQL.value)),
                username=data.get("username", ""),
                password=pwd,
                port=int(data.get("port", 1433)),
                driver=data.get("driver", "ODBC Driver 11 for SQL Server"),
                timeout=int(data.get("timeout", 30)),
                encrypt=bool(data.get("encrypt", False)),
                trust_server_certificate=bool(data.get("trust_server_certificate", True)),
            )
        except Exception as exc:
            logger.warning("No se pudo cargar la conexión guardada: %s", exc)
            return None

    def clear_saved_params(self) -> None:
        """Delete the saved connection file (call on explicit permanent disconnect)."""
        try:
            if _CREDS_FILE.exists():
                _CREDS_FILE.unlink()
                logger.info("Credenciales guardadas eliminadas")
        except Exception as exc:
            logger.warning("No se pudo eliminar el archivo de conexión: %s", exc)

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _require_connected(self) -> None:
        if self._state != ConnectionState.CONNECTED or self._engine is None:
            raise RuntimeError("No hay conexión activa. Conecte primero.")

    def _get_engine(self, params: Optional[ConnectionParams]) -> Engine:
        if params:
            return create_engine(_build_sqlalchemy_url(params), pool_pre_ping=True)
        self._require_connected()
        return self._engine

    @staticmethod
    def _handle_connection_error(exc: Exception, t0: float) -> ConnectionResult:
        elapsed = int((time.monotonic() - t0) * 1000)
        msg = str(exc)
        code = "CONNECTION_ERROR"
        if "Login failed" in msg or "18456" in msg:
            code = "LOGIN_FAILED"
            friendly = "Credenciales inválidas. Verifique usuario y contraseña."
        elif "Cannot open server" in msg or "server was not found" in msg.lower():
            code = "SERVER_NOT_FOUND"
            friendly = "Servidor no encontrado. Verifique el nombre o dirección IP."
        elif "timeout" in msg.lower() or "Timeout" in msg:
            code = "TIMEOUT"
            friendly = "Tiempo de conexión agotado. Verifique la red y el servidor."
        elif "No suitable driver" in msg or "driver" in msg.lower():
            code = "DRIVER_NOT_FOUND"
            friendly = "Driver ODBC no encontrado. Instale 'ODBC Driver 11 for SQL Server' (requerido)."
        elif "Cannot open database" in msg:
            code = "DATABASE_NOT_FOUND"
            friendly = "Base de datos no encontrada o sin permisos de acceso."
        else:
            friendly = f"Error de conexión: {msg[:200]}"
        logger.error("[%s] %s", code, msg)
        return ConnectionResult(
            success=False,
            state=ConnectionState.ERROR,
            message=friendly,
            elapsed_ms=elapsed,
            error_code=code,
        )


# ---------------------------------------------------------------------------
# Singleton — one connector per process
# ---------------------------------------------------------------------------

connector = SoftlandConnector()
