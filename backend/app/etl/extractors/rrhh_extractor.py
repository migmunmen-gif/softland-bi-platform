"""
RRHH Extractor — queries SW_PERSONAL, Sw_VariablePersona_NUEVO (read-only).
Active employees: fechaFiniquito IS NULL.
Variable join: Ficha (not RUT).

Period column detection: Sw_VariablePersona_NUEVO may store the period as
  - Separate columns: Ano + Mes  (or Anio + Mes)
  - Combined column:  Periodo    (YYYYMM integer or string)
The extractor auto-detects which format is used via INFORMATION_SCHEMA.
"""
from __future__ import annotations

import logging
import pandas as pd
from .base_extractor import query_df, table_exists, periodo_inicio_default, tbl

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Column name detection helper
# ---------------------------------------------------------------------------

def _detect_vp_columns(vp_table: str) -> dict[str, str]:
    """
    Query INFORMATION_SCHEMA to get the real column names of a variable
    persona table.  Returns a dict mapping lowercase name → actual name.
    Includes TABLE_SCHEMA filter to avoid ambiguity when same table name
    exists in multiple schemas.
    """
    from .base_extractor import detect_schema
    schema = detect_schema()
    try:
        df = query_df(
            """SELECT COLUMN_NAME
               FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_NAME   = :t
                 AND TABLE_SCHEMA = :s""",
            {"t": vp_table, "s": schema}
        )
        return {c.lower(): c for c in df["COLUMN_NAME"].tolist()}
    except Exception as exc:
        logger.warning("No se pudo leer columnas de %s.%s: %s", schema, vp_table, exc)
        return {}


def _pick(cols: dict[str, str], *candidates: str) -> str | None:
    """Return the first candidate (case-insensitive) found in cols."""
    for c in candidates:
        if c.lower() in cols:
            return cols[c.lower()]
    return None


# ---------------------------------------------------------------------------
# Public extractors
# ---------------------------------------------------------------------------

def get_personal() -> pd.DataFrame:
    """Returns active workforce."""
    if not table_exists("SW_PERSONAL"):
        logger.warning("Tabla SW_PERSONAL no encontrada")
        return pd.DataFrame()

    sql = f"""
        SELECT
            p.ficha                                 AS ficha,
            ISNULL(p.rut, '')                       AS rut,
            ISNULL(p.nombre, '')                    AS nombre,
            ISNULL(p.appaterno, '')                 AS apellido_paterno,
            p.fechaIngreso                          AS fec_ingreso,
            p.sexo                                  AS sexo
        FROM {tbl('SW_PERSONAL')} p
        WHERE p.fechaFiniquito IS NULL
        ORDER BY p.appaterno
    """
    df = query_df(sql)
    if not df.empty:
        df["fec_ingreso"] = pd.to_datetime(df["fec_ingreso"], errors="coerce")
    return df


def get_remuneraciones(periodos: int = 13) -> pd.DataFrame:
    """
    Returns payroll amounts per period and headcount.
    Uses Sw_VariablePersona_NUEVO if available; joined by Ficha.
    valor column is text — converted to numeric via ISNUMERIC guard.

    Supports three period formats found in different Softland installations:
      Format A — separate columns: Ano (or Anio) + Mes
      Format B — combined column:  Periodo (YYYYMM)
    """
    periodo_min_str = periodo_inicio_default(periodos)
    ano_min         = int(periodo_min_str[:4])
    mes_min         = int(periodo_min_str[4:])
    periodo_min_int = int(periodo_min_str)

    vp_table = (
        "Sw_VariablePersona_NUEVO"
        if table_exists("Sw_VariablePersona_NUEVO")
        else "SW_VARIABLEPERSONA"
    )

    if not table_exists(vp_table):
        logger.warning("Tabla %s no encontrada — usando headcount de SW_PERSONAL", vp_table)
        return _headcount_fallback(periodos)

    # ── Detect real column names ──────────────────────────────────────────
    cols = _detect_vp_columns(vp_table)
    logger.info("Columnas detectadas en %s: %s", vp_table, sorted(cols.keys()))

    # Period
    c_ano     = _pick(cols, "Ano", "Anio", "AnoRem", "AnioRem", "AnoP", "AnioP")
    c_mes     = _pick(cols, "Mes", "MesRem", "MesP")
    c_periodo = _pick(cols, "Periodo", "PeriodoP", "PeriodoRem")

    # Other key columns
    c_ficha = _pick(cols, "Ficha", "ficha", "CodFicha", "RutFicha") or "Ficha"
    c_cvar  = _pick(cols, "CodVariable", "Codigo", "CodVar", "CodConcepto") or "CodVariable"
    c_valor = _pick(cols, "valor", "Valor", "Monto", "MontoVariable") or "valor"

    # ── Variable filter ───────────────────────────────────────────────────
    # NOTE: SW_VARIABLE.NomVariable is empty in this installation, so filtering
    # by name returns an empty IN-list and excludes ALL records.
    # We sum ALL numeric payroll variables instead (they are all pay components).
    var_filter = ""

    # ── Detect MesProceso DATE column (Format C) ──────────────────────────
    c_mes_proceso = _pick(cols, "MesProceso", "FechaProceso", "FecProceso", "FechaLiquidacion")

    # ── Build query based on period format ───────────────────────────────
    if c_ano and c_mes:
        # FORMAT A: separate Ano + Mes columns
        logger.info("RRHH: formato de período = columnas separadas %s + %s", c_ano, c_mes)
        sql = f"""
            SELECT
                v.{c_ano}                                           AS ano,
                v.{c_mes}                                           AS mes,
                CAST(v.{c_ano} AS VARCHAR)
                    + RIGHT('0' + CAST(v.{c_mes} AS VARCHAR), 2)   AS periodo,
                COUNT(DISTINCT v.{c_ficha})                         AS headcount,
                SUM(
                    CASE WHEN ISNUMERIC(v.{c_valor}) = 1
                         THEN CAST(v.{c_valor} AS DECIMAL(18,2))
                         ELSE 0 END
                )                                                   AS remuneraciones
            FROM {tbl(vp_table)} v
            INNER JOIN {tbl('SW_PERSONAL')} p ON v.{c_ficha} = p.ficha
            WHERE p.fechaFiniquito IS NULL
              AND (v.{c_ano} > :ano_min
                   OR (v.{c_ano} = :ano_min AND v.{c_mes} >= :mes_min))
              {var_filter}
            GROUP BY v.{c_ano}, v.{c_mes}
            ORDER BY v.{c_ano}, v.{c_mes}
        """
        df = query_df(sql, {"ano_min": ano_min, "mes_min": mes_min})

    elif c_periodo:
        # FORMAT B: combined Periodo column (YYYYMM integer or string)
        logger.info("RRHH: formato de período = columna combinada %s", c_periodo)
        sql = f"""
            SELECT
                CAST(LEFT(CAST(v.{c_periodo} AS VARCHAR(6)), 4) AS INT)  AS ano,
                CAST(RIGHT(CAST(v.{c_periodo} AS VARCHAR(6)), 2) AS INT) AS mes,
                CAST(v.{c_periodo} AS VARCHAR(6))                         AS periodo,
                COUNT(DISTINCT v.{c_ficha})                               AS headcount,
                SUM(
                    CASE WHEN ISNUMERIC(v.{c_valor}) = 1
                         THEN CAST(v.{c_valor} AS DECIMAL(18,2))
                         ELSE 0 END
                )                                                         AS remuneraciones
            FROM {tbl(vp_table)} v
            INNER JOIN {tbl('SW_PERSONAL')} p ON v.{c_ficha} = p.ficha
            WHERE p.fechaFiniquito IS NULL
              AND CAST(v.{c_periodo} AS INT) >= :periodo_min
              {var_filter}
            GROUP BY v.{c_periodo}
            ORDER BY v.{c_periodo}
        """
        df = query_df(sql, {"periodo_min": periodo_min_int})

    elif c_mes_proceso:
        # FORMAT C: DATE column like MesProceso ('2026-01-01')
        # Use YEAR() / MONTH() to extract period components
        logger.info("RRHH: formato de período = columna DATE %s", c_mes_proceso)
        sql = f"""
            SELECT
                YEAR(v.{c_mes_proceso})                                   AS ano,
                MONTH(v.{c_mes_proceso})                                  AS mes,
                CAST(YEAR(v.{c_mes_proceso}) AS VARCHAR)
                    + RIGHT('0' + CAST(MONTH(v.{c_mes_proceso}) AS VARCHAR), 2) AS periodo,
                COUNT(DISTINCT v.{c_ficha})                               AS headcount,
                SUM(
                    CASE WHEN ISNUMERIC(v.{c_valor}) = 1
                         THEN CAST(v.{c_valor} AS DECIMAL(18,2))
                         ELSE 0 END
                )                                                         AS remuneraciones
            FROM {tbl(vp_table)} v
            INNER JOIN {tbl('SW_PERSONAL')} p ON v.{c_ficha} = p.ficha
            WHERE p.fechaFiniquito IS NULL
              AND (YEAR(v.{c_mes_proceso}) > :ano_min
                   OR (YEAR(v.{c_mes_proceso}) = :ano_min
                       AND MONTH(v.{c_mes_proceso}) >= :mes_min))
              {var_filter}
            GROUP BY YEAR(v.{c_mes_proceso}), MONTH(v.{c_mes_proceso})
            ORDER BY YEAR(v.{c_mes_proceso}), MONTH(v.{c_mes_proceso})
        """
        df = query_df(sql, {"ano_min": ano_min, "mes_min": mes_min})

    else:
        # Period columns not detected — log what we found and fall back
        logger.warning(
            "No se encontraron columnas de período en %s. "
            "Columnas disponibles: %s. "
            "Usando headcount de SW_PERSONAL.",
            vp_table,
            sorted(cols.keys()),
        )
        return _headcount_fallback(periodos)

    if not df.empty:
        df["periodo"]        = df["periodo"].astype(str)
        df["remuneraciones"] = pd.to_numeric(df["remuneraciones"], errors="coerce").fillna(0)
        df["headcount"]      = pd.to_numeric(df["headcount"],      errors="coerce").fillna(0).astype(int)
        return df

    return _headcount_fallback(periodos)


def _headcount_fallback(periodos: int) -> pd.DataFrame:
    """Fallback: estimate headcount per period from SW_PERSONAL ingress dates."""
    if not table_exists("SW_PERSONAL"):
        return pd.DataFrame()
    personal = get_personal()
    if personal.empty:
        return pd.DataFrame()

    import datetime
    rows = []
    today = datetime.date.today()
    for i in range(periodos):
        d = (today.replace(day=1) - datetime.timedelta(days=28 * i)).replace(day=1)
        p = d.strftime("%Y%m")
        hc = len(personal[personal["fec_ingreso"].dt.date <= d])
        rows.append({"periodo": p, "headcount": hc, "remuneraciones": 0})
    return pd.DataFrame(rows)
