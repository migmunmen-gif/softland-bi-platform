import re
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from typing import Optional
from ...connectors.softland_connector import connector
from ...services.erp_detector import build_erp_dictionary, get_last_activity_dates
import logging

_SAFE_IDENT = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]*$")

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/explorer", tags=["Explorador SQL Server"])


def _require_connection():
    if not connector.get_status()["connected"]:
        raise HTTPException(503, "Sin conexión activa. Conecte primero.")


@router.get("/tables")
async def list_tables():
    """Lista todas las tablas de la base de datos conectada."""
    _require_connection()
    try:
        return {"tables": connector.get_tables()}
    except Exception as exc:
        raise HTTPException(500, str(exc))


@router.get("/tables/{table_name}/columns")
async def get_columns(table_name: str, schema: str = "dbo"):
    """Devuelve las columnas de una tabla específica."""
    _require_connection()
    try:
        cols = connector.get_columns(table_name, schema)
        if not cols:
            raise HTTPException(404, f"Tabla '{table_name}' no encontrada o sin columnas.")
        return {"table": table_name, "schema": schema, "columns": cols}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(500, str(exc))


@router.get("/tables/{table_name}/preview")
async def preview_table(
    table_name: str,
    schema: str = "dbo",
    limit: int = Query(50, ge=1, le=200),
):
    """Previsualiza las primeras N filas de una tabla."""
    _require_connection()
    try:
        return connector.preview_table(table_name, schema, limit)
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    except Exception as exc:
        raise HTTPException(500, str(exc))


@router.get("/tables/{table_name}/count")
async def get_row_count(table_name: str, schema: str = "dbo"):
    """Retorna el conteo de filas de una tabla."""
    _require_connection()
    try:
        count = connector.get_row_count(table_name, schema)
        return {"table": table_name, "row_count": count}
    except Exception as exc:
        raise HTTPException(500, str(exc))


class QueryRequest(BaseModel):
    sql: str
    params: Optional[dict] = None
    max_rows: int = 500


@router.post("/query")
async def execute_query(req: QueryRequest):
    """Ejecuta una consulta SELECT. Rechaza cualquier consulta de modificación."""
    _require_connection()
    try:
        return connector.execute_query(req.sql, req.params, req.max_rows)
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    except Exception as exc:
        raise HTTPException(500, str(exc))


@router.get("/erp/detect")
async def detect_erp():
    """Detecta módulos y tablas de Softland ERP en la base de datos conectada."""
    _require_connection()
    try:
        modules = connector.detect_erp_modules()
        return {
            "modules": modules,
            "total_detected": sum(1 for m in modules if m["is_detected"]),
            "total_modules": len(modules),
        }
    except Exception as exc:
        raise HTTPException(500, str(exc))


@router.get("/erp/dictionary")
async def build_dictionary():
    """Construye el diccionario completo del ERP con metadata ejecutiva."""
    _require_connection()
    try:
        return build_erp_dictionary()
    except Exception as exc:
        raise HTTPException(500, str(exc))


@router.get("/erp/activity")
async def last_activity():
    """Fecha de última actividad por módulo ERP."""
    _require_connection()
    try:
        return get_last_activity_dates()
    except Exception as exc:
        raise HTTPException(500, str(exc))


# ---------------------------------------------------------------------------
# Data Query Explorer endpoints
# ---------------------------------------------------------------------------

@router.get("/diagnose")
async def diagnose_database():
    """
    Diagnostic endpoint: returns every table/view/function whose name starts
    with known Softland prefixes (CW, NW, IW, PW, SW, HW).
    Use this to discover what actually exists when extractors can't find tables.
    """
    _require_connection()
    sql = """
        SELECT
            o.type_desc                             AS object_type,
            s.name                                  AS schema_name,
            o.name                                  AS object_name,
            s.name + '.' + o.name                  AS full_name,
            p.rows                                  AS row_count
        FROM sys.objects o
        JOIN sys.schemas s ON s.schema_id = o.schema_id
        LEFT JOIN sys.partitions p
            ON p.object_id = o.object_id AND p.index_id IN (0, 1)
        WHERE o.type IN ('U', 'V', 'IF', 'TF', 'FN', 'P')
          AND (
              o.name LIKE 'CW%' OR o.name LIKE 'NW%' OR
              o.name LIKE 'IW%' OR o.name LIKE 'PW%' OR
              o.name LIKE 'SW%' OR o.name LIKE 'HW%' OR
              o.name LIKE 'OW%' OR o.name LIKE 'Sw%'
          )
        ORDER BY s.name, o.type_desc, o.name
    """
    try:
        _, rows = connector.execute_readonly_sql(sql)
        tables  = [r for r in rows if r["object_type"] in ("USER_TABLE", "VIEW")]
        funcs   = [r for r in rows if r["object_type"] not in ("USER_TABLE", "VIEW")]
        detected = {
            "tables_and_views": tables,
            "functions_and_procs": funcs,
            "total_tables": len(tables),
            "total_functions": len(funcs),
            "detected_schema": None,
        }
        if tables:
            from ...etl.extractors.base_extractor import detect_schema
            detected["detected_schema"] = detect_schema()
        return detected
    except Exception as exc:
        raise HTTPException(500, str(exc))


@router.get("/schema")
async def get_current_schema():
    """Returns the auto-detected schema name (softland or dbo)."""
    _require_connection()
    from ...etl.extractors.base_extractor import detect_schema
    return {"schema": detect_schema()}


class FilterRequest(BaseModel):
    table: str
    schema: str = ""           # empty → auto-detect
    filters: dict[str, str] = {}
    limit: int = Field(200, ge=1, le=2000)
    offset: int = Field(0, ge=0)
    order_by: str = ""
    order_dir: str = "ASC"


@router.post("/filter")
async def filter_table(req: FilterRequest):
    """
    Parameterized filter query on any Softland table.
    Applies LIKE '%value%' per column, returns paginated results + total count.
    Read-only — SELECT only.
    """
    _require_connection()

    if not _SAFE_IDENT.match(req.table):
        raise HTTPException(400, f"Nombre de tabla inválido: {req.table!r}")

    # Resolve schema
    schema = req.schema.strip()
    if not schema:
        from ...etl.extractors.base_extractor import detect_schema
        schema = detect_schema()
    if not _SAFE_IDENT.match(schema):
        raise HTTPException(400, f"Schema inválido: {schema!r}")

    # Build WHERE
    where_parts: list[str] = []
    params: dict = {}
    for i, (col, val) in enumerate(req.filters.items()):
        if not val.strip():
            continue
        if not _SAFE_IDENT.match(col):
            raise HTTPException(400, f"Columna inválida: {col!r}")
        key = f"f{i}"
        where_parts.append(f"CAST([{col}] AS NVARCHAR(500)) LIKE :{key}")
        params[key] = f"%{val.strip()}%"

    where_sql = " AND ".join(where_parts) if where_parts else "1=1"

    # ORDER BY
    order_sql = "ORDER BY (SELECT NULL)"
    if req.order_by and _SAFE_IDENT.match(req.order_by):
        direction = "ASC" if req.order_dir.upper() == "ASC" else "DESC"
        order_sql = f"ORDER BY [{req.order_by}] {direction}"

    limit = min(req.limit, 2000)
    offset = max(req.offset, 0)

    count_sql = f"SELECT COUNT(*) FROM [{schema}].[{req.table}] WHERE {where_sql}"
    data_sql = f"""
        SELECT * FROM [{schema}].[{req.table}]
        WHERE {where_sql}
        {order_sql}
        OFFSET {offset} ROWS FETCH NEXT {limit} ROWS ONLY
    """

    try:
        _cnt_cols, cnt_rows = connector.execute_readonly_sql(count_sql, params)
        total = int(list(cnt_rows[0].values())[0]) if cnt_rows else 0

        data_cols, data_rows = connector.execute_readonly_sql(data_sql, params)

        return {
            "columns": data_cols,
            "rows": data_rows,
            "total": total,
            "count": len(data_rows),
            "limit": limit,
            "offset": offset,
        }
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    except Exception as exc:
        logger.error("filter_table error: %s", exc)
        raise HTTPException(500, str(exc))
