"""
Base Extractor — shared utilities for all Softland extractors.

All extractors use the singleton connector (read-only).
They return pandas DataFrames — never raw SQL rows.

Period anchoring:
    periodo_inicio_default() and fecha_inicio_default() anchor to the
    LATEST DATA AVAILABLE IN THE DB, not to today's date.  This ensures
    that historical databases (e.g. MCGARCIA2023 with 2023 fiscal-year
    data) are always visible regardless of the current calendar date.
"""
from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Optional

import pandas as pd
from sqlalchemy import text

from ...connectors.softland_connector import connector

logger = logging.getLogger(__name__)

_detected_schema: Optional[str] = None
_max_periodo_cache: Optional[int] = None   # YYYYMM int, reset on disconnect


def _engine():
    if not connector.get_status()["connected"]:
        raise RuntimeError("Sin conexión activa a SQL Server.")
    return connector._engine


# ---------------------------------------------------------------------------
# Schema detection
# ---------------------------------------------------------------------------

def detect_schema() -> str:
    """
    Auto-detect whether Softland tables live in 'softland' or 'dbo' schema.
    Tries a broad list of known Softland table names so detection succeeds
    even if some modules are absent.
    """
    global _detected_schema
    if _detected_schema:
        return _detected_schema
    candidates = [
        'CWPCTAS', 'cwpctas',
        'NW_NVENTA', 'nw_nventa',
        'IW_TPROD', 'iw_tprod',
        'CWMOVIM', 'cwmovim',
        'PWDOCCOM', 'pwdoccom',
        'SW_PERSONAL', 'sw_personal',
        'CWSalDetCta', 'cwsaldetcta',
        'CWTAUXI', 'cwtauxi',
    ]
    placeholders = ", ".join(f"'{t}'" for t in candidates)
    try:
        sql = f"""
            SELECT TOP 1 TABLE_SCHEMA
            FROM INFORMATION_SCHEMA.TABLES
            WHERE TABLE_NAME IN ({placeholders})
            ORDER BY
                CASE TABLE_SCHEMA WHEN 'softland' THEN 0 ELSE 1 END,
                TABLE_NAME
        """
        with _engine().connect() as conn:
            row = conn.execute(text(sql)).fetchone()
        _detected_schema = row[0] if row else "dbo"
    except Exception:
        _detected_schema = "dbo"
    logger.info("Schema Softland detectado: %s", _detected_schema)
    return _detected_schema


def tbl(name: str) -> str:
    """Return schema-qualified table name, e.g. '[softland].[NW_NVENTA]'."""
    return f"[{detect_schema()}].[{name}]"


# ---------------------------------------------------------------------------
# Core query helpers
# ---------------------------------------------------------------------------

def query_df(sql: str, params: Optional[dict] = None) -> pd.DataFrame:
    """Execute SELECT and return a DataFrame. Raises on any mutation attempt."""
    from ...connectors.softland_connector import _assert_readonly
    _assert_readonly(sql)
    with _engine().connect() as conn:
        df = pd.read_sql(text(sql), conn, params=params or {})
    return df


def table_exists(name: str) -> bool:
    """Check whether a table OR VIEW exists in the connected database (any schema)."""
    try:
        sql = """
            SELECT COUNT(1) AS cnt
            FROM INFORMATION_SCHEMA.TABLES
            WHERE TABLE_NAME = :name
              AND TABLE_TYPE IN ('BASE TABLE', 'VIEW')
        """
        with _engine().connect() as conn:
            row = conn.execute(text(sql), {"name": name}).fetchone()
        return bool(row and row[0] > 0)
    except Exception:
        return False


# ---------------------------------------------------------------------------
# Period anchoring — anchors to the latest data in the DB, not today's date
# ---------------------------------------------------------------------------

def _max_data_periodo() -> Optional[int]:
    """
    Find the most recent YYYYMM period present in accounting movement tables.
    Cached per connection so it only queries the DB once.
    Returns None if not connected or tables not available.
    """
    global _max_periodo_cache
    if _max_periodo_cache is not None:
        return _max_periodo_cache

    candidates = [
        ("CWSalDetCta", "Ano",    "Mes"),
        ("CWMOVIM",    "CpbAno", "CpbMes"),
    ]
    for table, ano_col, mes_col in candidates:
        if not table_exists(table):
            continue
        try:
            schema = detect_schema()
            sql = (
                f"SELECT MAX([{ano_col}] * 100 + [{mes_col}]) "
                f"FROM [{schema}].[{table}]"
            )
            with _engine().connect() as conn:
                row = conn.execute(text(sql)).fetchone()
            if row and row[0]:
                _max_periodo_cache = int(row[0])
                logger.info(
                    "Período más reciente en DB (%s): %s",
                    table, _max_periodo_cache,
                )
                return _max_periodo_cache
        except Exception as exc:
            logger.debug("Error leyendo período máximo de %s: %s", table, exc)

    logger.warning(
        "No se pudo determinar el período más reciente en la BD. "
        "Se usará la fecha actual como referencia."
    )
    return None


def _anchor_date() -> date:
    """
    Return the reference 'today' for period calculations.
    Uses the latest DB data date if available, otherwise actual today.
    This makes historical databases (2023, 2024…) always show data.
    """
    max_p = _max_data_periodo()
    if max_p:
        year  = max_p // 100
        month = max_p % 100
        month = max(1, min(12, month))
        return date(year, month, 1)
    return date.today().replace(day=1)


def periodo_inicio_default(months: int = 13) -> str:
    """
    Return YYYYMM string for N months before the latest data in the DB.
    Anchored to DB data, not today — so historical databases always show.
    """
    d = _anchor_date()
    for _ in range(months):
        d = (d - timedelta(days=1)).replace(day=1)
    return d.strftime("%Y%m")


def fecha_inicio_default(months: int = 13) -> str:
    """
    Return ISO date string for N months before the latest data in the DB.
    """
    d = _anchor_date()
    for _ in range(months):
        d = (d - timedelta(days=1)).replace(day=1)
    return d.strftime("%Y-%m-%d")
