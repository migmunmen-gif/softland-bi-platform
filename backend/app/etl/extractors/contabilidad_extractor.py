"""
Contabilidad Extractor — queries CWMOVIM, CWPCTAS, CWTAUXI, CWTCCos,
CWSalDetCta, CWMovEF from Softland ERP (read-only).
"""
from __future__ import annotations

import logging
import pandas as pd
from .base_extractor import query_df, table_exists, periodo_inicio_default, tbl
from ...utils.ttl_cache import ttl_cache

logger = logging.getLogger(__name__)

# PCTIPO text values → numeric equivalents used by financial_engine
# Covers all known Softland Chile naming conventions:
#   numeric (1-5), single-char (A/P/PA/I/G/E), short text, and
#   the full Spanish descriptions used in some installations
#   ("RESULTADO GASTOS", "RESULTADO INGRESOS", "PATRIMONIO", etc.).
_TIPO_MAP: dict[str, int] = {
    # ── Full text (variants seen in Chilean Softland) ─────────────────
    "activo": 1,              "activos": 1,
    "activo corriente": 1,    "activos corrientes": 1,
    "activo no corriente": 1, "activos no corrientes": 1,
    "activo fijo": 1,
    "pasivo": 2,              "pasivos": 2,
    "pasivo corriente": 2,    "pasivos corrientes": 2,
    "pasivo no corriente": 2, "pasivos no corrientes": 2,
    "(t)patrimonial": 3,      "patrimonial": 3,
    "patrimonio": 3,          "patrimonios": 3,
    "capital": 3,             "capital y reservas": 3,
    # ── Patrimonio — variantes adicionales Softland Chile ────────────
    "pat": 3,        "pat.": 3,
    "patrimonial": 3,
    "reserva": 3,    "reservas": 3,
    "utilidad": 3,   "utilidades": 3,
    "retiro": 3,     "retiros": 3,
    "resultado del ejercicio": 3,
    "resultado ejercicio": 3,
    "resultado acumulado": 3,  "resultados acumulados": 3,
    "resultado": 3,   # ← Softland a veces usa "Resultado" para cuentas patrimoniales
    # ── Ingresos ─────────────────────────────────────────────────────
    "ingreso": 4,             "ingresos": 4,
    "resultado ingresos": 4,  "resultados ingresos": 4,
    "resultado ingreso": 4,
    # ── Gastos / Egresos / Costos ─────────────────────────────────────
    "gasto": 5,               "gastos": 5,
    "resultado gastos": 5,    "resultados gastos": 5,
    "resultado gasto": 5,
    "egreso": 5,              "egresos": 5,
    "costo": 5,               "costos": 5,
    "costo de venta": 5,      "costos de venta": 5,
    # ── Single-character / short codes ───────────────────────────────
    # NOTA: "p" puede ser Pasivo o Patrimonial según la instalación.
    # Se mantiene "p"=2 (Pasivo, más común). Si tu Softland usa "P" para
    # Patrimonio, el fallback por código de cuenta (ver _map_tipo_by_code)
    # corregirá automáticamente las cuentas 3xxxxx.
    "a": 1,  "p": 2,  "pa": 3,  "i": 4,  "g": 5,  "e": 5,  "c": 5,
    # ── Numeric strings (PCTIPO stored as text "1"…"5") ──────────────
    "1": 1,  "2": 2,  "3": 3,  "4": 4,  "5": 5,
}


def _es_codigo_patrimonio(cod: str) -> bool:
    """
    Detecta cuentas de PATRIMONIO por código.

    En el plan de cuentas chileno TRADICIONAL, Pasivo y Patrimonio comparten
    el mismo PCTIPO ('P') y se distinguen sólo por el código:
        2-1-xx → Pasivo Corriente
        2-2-xx → Pasivo No Corriente
        2-3-xx → PATRIMONIO  ← Capital, Reservas, Utilidades, Retiros
    """
    c = str(cod).strip()
    return c.startswith(("2-3", "2.3", "2 3"))


def _map_tipo_by_code(cod: str) -> int:
    """
    Fallback: infiere el tipo desde el código SOLO cuando PCTIPO es desconocido.

    Convención IFRS/PCGA moderna por primer dígito:
        1xxxxx → Activo (1)
        2xxxxx → Pasivo (2)  [salvo 2-3-xx → Patrimonio, ver _es_codigo_patrimonio]
        3xxxxx → Patrimonio (3)
        4xxxxx → Ingresos (4)
        5xxxxx / 6xxxxx → Gastos / Costos (5)

    NOTA: en el plan chileno tradicional 3-x son INGRESOS y 4-x son GASTOS,
    pero esos casos siempre traen PCTIPO definido ('I'/'C'), por lo que este
    fallback (solo activo cuando tipo=0) no los toca.
    """
    c = str(cod).strip()
    if not c:
        return 0
    if _es_codigo_patrimonio(c):
        return 3
    first = c[0]
    if first == '1': return 1
    if first == '2': return 2
    if first == '3': return 3
    if first == '4': return 4
    if first in ('5', '6'): return 5
    return 0


def _map_tipo(val, cod: str = "") -> int:
    """
    Convert text PCTIPO ('Activo', 'P', 'I', 'C', etc.) to int 1-5.

    Regla de prioridad:
      1. PATRIMONIO por código (2-3-xx) — gana SIEMPRE sobre PCTIPO='P'→Pasivo.
         Resuelve el plan chileno tradicional donde Pasivo+Patrimonio = 'P'.
      2. PCTIPO de texto (fuente primaria).
      3. Fallback por código sólo si PCTIPO es desconocido (tipo=0).
    """
    if isinstance(val, (int, float)) and not pd.isna(val):
        tipo = int(val)
    else:
        tipo = _TIPO_MAP.get(str(val).strip().lower(), 0)

    if cod:
        c = str(cod).strip()
        # 1. Patrimonio por código (override absoluto: 'P' → 3 para cuentas 2-3-xx)
        if _es_codigo_patrimonio(c):
            return 3
        code_tipo = _map_tipo_by_code(c)
        # 2. PCTIPO desconocido → usar código
        if tipo == 0:
            return code_tipo
        # 3. IFRS: 'P' (Pasivo) pero código 3xxxxx → Patrimonio
        if tipo == 2 and code_tipo == 3:
            return 3
    return tipo


@ttl_cache(seconds=60, key="movimientos_default")   # 60 s — fresh enough for live use
def get_movimientos(periodos: int = 13) -> pd.DataFrame:
    """
    Returns accounting movements joined with account names and types.
    Columns: periodo, nro_cpbte, cod_cuenta, nom_cuenta, tipo_cuenta,
             nivel_cuenta, debe, haber, saldo, anio, mes, cod_auxi, cod_cc
    Cached 60 s so repeated page loads don't hammer SQL Server.
    """
    periodo_min_str = periodo_inicio_default(periodos)
    periodo_min = int(periodo_min_str)

    if table_exists("CWSalDetCta"):
        # GROUP BY cuenta+período: CWSalDetCta may have multiple rows per account
        # (one per auxiliary / cost-center combination).  Summing DebeMB/HaberMB
        # across all those rows gives the correct total account balance.
        sql = f"""
            SELECT
                CAST(s.Ano AS VARCHAR) + RIGHT('0' + CAST(s.Mes AS VARCHAR), 2) AS periodo,
                NULL                         AS nro_cpbte,
                s.PCTCOD                     AS cod_cuenta,
                MAX(ISNULL(c.PCDESC, s.PCTCOD))  AS nom_cuenta,
                MAX(ISNULL(c.PCTIPO, ''))        AS tipo_cuenta,
                MAX(ISNULL(c.PCNIVEL, 0))        AS nivel_cuenta,
                SUM(ISNULL(s.DebeMB, 0))         AS debe,
                SUM(ISNULL(s.HaberMB, 0))        AS haber,
                ''                           AS cod_auxi,
                ''                           AS cod_cc
            FROM {tbl('CWSalDetCta')} s
            LEFT JOIN {tbl('CWPCTAS')} c ON s.PCTCOD = c.PCCODI
            WHERE s.Ano * 100 + s.Mes >= :periodo_min
            GROUP BY s.PCTCOD,
                     CAST(s.Ano AS VARCHAR) + RIGHT('0' + CAST(s.Mes AS VARCHAR), 2)
        """
        try:
            df = query_df(sql, {"periodo_min": periodo_min})
            # If CWSalDetCta returned data, process and return it
            if not df.empty:
                df["periodo"] = df["periodo"].astype(str)
                df["debe"]    = pd.to_numeric(df["debe"],  errors="coerce").fillna(0)
                df["haber"]   = pd.to_numeric(df["haber"], errors="coerce").fillna(0)
                df["saldo"]   = df["debe"] - df["haber"]
                df["anio"]    = df["periodo"].str[:4].astype(int)
                df["mes"]     = df["periodo"].str[4:6].astype(int)
                df["tipo_cuenta"] = df.apply(
                    lambda r: _map_tipo(r["tipo_cuenta"], str(r["cod_cuenta"])), axis=1
                )
                return df
            logger.info("CWSalDetCta sin datos para el período — intentando CWMOVIM")
        except Exception as exc:
            logger.warning(
                "CWSalDetCta query falló (%s) — fallback a CWMOVIM", exc
            )
        # fall through to CWMOVIM

    if table_exists("CWMOVIM"):
        # DISTINCT deduplicates the Mes=0 opening-balance rows that Softland
        # stores twice (two identical rows with CpbNum='00000000').
        # Regular transactions have unique CpbNum values and are unaffected.
        sql = f"""
            SELECT DISTINCT
                CAST(m.CpbAno AS VARCHAR) + RIGHT('0' + CAST(m.CpbMes AS VARCHAR), 2) AS periodo,
                m.CpbNum                    AS nro_cpbte,
                m.PctCod                    AS cod_cuenta,
                ISNULL(c.PCDESC, m.PctCod)  AS nom_cuenta,
                ISNULL(c.PCTIPO, '')         AS tipo_cuenta,
                ISNULL(c.PCNIVEL, 0)         AS nivel_cuenta,
                ISNULL(m.MovDebe, 0)         AS debe,
                ISNULL(m.MovHaber, 0)        AS haber,
                ISNULL(m.CodAux, '')         AS cod_auxi,
                ISNULL(m.CcCod, '')          AS cod_cc
            FROM {tbl('CWMOVIM')} m
            LEFT JOIN {tbl('CWPCTAS')} c ON m.PctCod = c.PCCODI
            WHERE m.CpbAno * 100 + m.CpbMes >= :periodo_min
        """
    else:
        logger.warning("No se encontró CWMOVIM ni CWSalDetCta")
        return pd.DataFrame()

    df = query_df(sql, {"periodo_min": periodo_min})
    if df.empty:
        return df

    df["periodo"] = df["periodo"].astype(str)
    df["debe"] = pd.to_numeric(df["debe"], errors="coerce").fillna(0)
    df["haber"] = pd.to_numeric(df["haber"], errors="coerce").fillna(0)
    df["saldo"] = df["debe"] - df["haber"]
    df["anio"] = df["periodo"].str[:4].astype(int)
    df["mes"] = df["periodo"].str[4:6].astype(int)
    df["tipo_cuenta"] = df.apply(
        lambda r: _map_tipo(r["tipo_cuenta"], str(r["cod_cuenta"])), axis=1
    )
    return df


# ── Period-specific queries (for date filter / year comparison) ───────────────

def _normalize_mov_df(df: pd.DataFrame, anio: int, mes: int) -> pd.DataFrame:
    """Shared post-processing for period-specific movement dataframes."""
    df = df.copy()
    df["periodo"] = df["periodo"].astype(str)
    df["debe"]    = pd.to_numeric(df["debe"],  errors="coerce").fillna(0)
    df["haber"]   = pd.to_numeric(df["haber"], errors="coerce").fillna(0)
    df["saldo"]   = df["debe"] - df["haber"]
    df["anio"]    = anio
    df["mes"]     = mes
    df["tipo_cuenta"] = df.apply(
        lambda r: _map_tipo(r["tipo_cuenta"], str(r["cod_cuenta"])), axis=1
    )
    return df


def get_movimientos_by_period(anio: int, mes: int) -> pd.DataFrame:
    """
    Returns balance-account (tipos 1,2,3) movements for a specific year-month.

    CWSalDetCta: monthly balance snapshot — filter to exact Ano/Mes.
    CWMOVIM fallback: cumulative entries Jan→mes of that year.
    """
    if table_exists("CWSalDetCta"):
        sql = f"""
            SELECT
                CAST(s.Ano AS VARCHAR) + RIGHT('0' + CAST(s.Mes AS VARCHAR), 2) AS periodo,
                NULL                             AS nro_cpbte,
                s.PCTCOD                         AS cod_cuenta,
                MAX(ISNULL(c.PCDESC, s.PCTCOD))  AS nom_cuenta,
                MAX(ISNULL(c.PCTIPO, ''))         AS tipo_cuenta,
                MAX(ISNULL(c.PCNIVEL, 0))         AS nivel_cuenta,
                SUM(ISNULL(s.DebeMB, 0))          AS debe,
                SUM(ISNULL(s.HaberMB, 0))         AS haber,
                ''                               AS cod_auxi,
                ''                               AS cod_cc
            FROM {tbl('CWSalDetCta')} s
            LEFT JOIN {tbl('CWPCTAS')} c ON s.PCTCOD = c.PCCODI
            WHERE s.Ano = :anio AND s.Mes = :mes
            GROUP BY s.PCTCOD,
                     CAST(s.Ano AS VARCHAR) + RIGHT('0' + CAST(s.Mes AS VARCHAR), 2)
        """
        try:
            df = query_df(sql, {"anio": anio, "mes": mes})
            if not df.empty:
                return _normalize_mov_df(df, anio, mes)
            logger.info("CWSalDetCta sin datos para %d-%02d — intentando CWMOVIM", anio, mes)
        except Exception as exc:
            logger.warning("CWSalDetCta period query falló (%s) — fallback a CWMOVIM", exc)

    if table_exists("CWMOVIM"):
        # DISTINCT deduplicates the Mes=0 opening-balance rows that Softland
        # stores twice (two identical rows with CpbNum='00000000').
        sql = f"""
            SELECT DISTINCT
                CAST(m.CpbAno AS VARCHAR) + RIGHT('0' + CAST(m.CpbMes AS VARCHAR), 2) AS periodo,
                m.CpbNum                    AS nro_cpbte,
                m.PctCod                    AS cod_cuenta,
                ISNULL(c.PCDESC, m.PctCod)  AS nom_cuenta,
                ISNULL(c.PCTIPO, '')         AS tipo_cuenta,
                ISNULL(c.PCNIVEL, 0)         AS nivel_cuenta,
                ISNULL(m.MovDebe, 0)         AS debe,
                ISNULL(m.MovHaber, 0)        AS haber,
                ISNULL(m.CodAux, '')         AS cod_auxi,
                ISNULL(m.CcCod, '')          AS cod_cc
            FROM {tbl('CWMOVIM')} m
            LEFT JOIN {tbl('CWPCTAS')} c ON m.PctCod = c.PCCODI
            WHERE m.CpbAno = :anio AND m.CpbMes <= :mes
        """
        df = query_df(sql, {"anio": anio, "mes": mes})
        if not df.empty:
            return _normalize_mov_df(df, anio, mes)

    return pd.DataFrame()


def get_pnl_for_period(anio: int, mes: int) -> pd.DataFrame:
    """
    P&L accounts (tipos 4,5) cumulative Jan→mes of anio, from CWMOVIM.
    Used when CWSalDetCta is active (it doesn't store income/expense accounts).
    """
    if not table_exists("CWMOVIM"):
        return pd.DataFrame()
    # DISTINCT deduplicates Mes=0 opening-balance rows stored twice by Softland.
    # CpbNum is included so identical regular transactions are also deduplicated.
    sql = f"""
        SELECT DISTINCT
            m.CpbNum                    AS nro_cpbte,
            m.PctCod                    AS cod_cuenta,
            ISNULL(c.PCDESC, m.PctCod)  AS nom_cuenta,
            ISNULL(c.PCTIPO, '')         AS tipo_cuenta,
            ISNULL(m.MovDebe, 0)         AS debe,
            ISNULL(m.MovHaber, 0)        AS haber
        FROM {tbl('CWMOVIM')} m
        LEFT JOIN {tbl('CWPCTAS')} c ON m.PctCod = c.PCCODI
        WHERE m.CpbAno = :anio AND m.CpbMes <= :mes
    """
    df = query_df(sql, {"anio": anio, "mes": mes})
    if df.empty:
        return df
    df["tipo_cuenta"] = df.apply(
        lambda r: _map_tipo(r["tipo_cuenta"], str(r["cod_cuenta"])), axis=1
    )
    df["debe"]  = pd.to_numeric(df["debe"],  errors="coerce").fillna(0)
    df["haber"] = pd.to_numeric(df["haber"], errors="coerce").fillna(0)
    return df[df["tipo_cuenta"].isin({4, 5})].copy()


def get_available_periods() -> dict:
    """
    Returns the list of years (and year-month pairs) that have accounting data.
    Used by the frontend date-filter selector.
    """
    if table_exists("CWSalDetCta"):
        sql = f"""
            SELECT DISTINCT Ano AS anio, Mes AS mes
            FROM {tbl('CWSalDetCta')}
            ORDER BY Ano, Mes
        """
    elif table_exists("CWMOVIM"):
        sql = f"""
            SELECT DISTINCT CpbAno AS anio, CpbMes AS mes
            FROM {tbl('CWMOVIM')}
            ORDER BY CpbAno, CpbMes
        """
    else:
        return {"years": [], "periods": []}

    df = query_df(sql)
    if df.empty:
        return {"years": [], "periods": []}

    years   = sorted(int(y) for y in df["anio"].unique())
    periods = [{"year": int(r["anio"]), "month": int(r["mes"])}
               for _, r in df.iterrows()]
    return {"years": years, "periods": periods}


@ttl_cache(seconds=600, key="plan_cuentas")   # 10 min — chart of accounts never changes
def get_plan_cuentas() -> pd.DataFrame:
    """Returns full chart of accounts with type classification."""
    if not table_exists("CWPCTAS"):
        return pd.DataFrame()
    sql = f"""
        SELECT
            PCCODI                  AS cod_cuenta,
            PCDESC                  AS nom_cuenta,
            PCTIPO                  AS tipo_cuenta,
            ISNULL(PCNIVEL, 0)      AS nivel_cuenta,
            ISNULL(PCACTI, 'S')     AS activa
        FROM {tbl('CWPCTAS')}
        ORDER BY PCCODI
    """
    df = query_df(sql)
    if not df.empty:
        # Pass account code so _map_tipo can apply code-prefix fallback.
        # This ensures 3xxxxx accounts are never misclassified as Pasivo,
        # even when PCTIPO = "P" or any unrecognized value.
        df["tipo_cuenta"] = df.apply(
            lambda r: _map_tipo(r["tipo_cuenta"], str(r["cod_cuenta"])), axis=1
        )
    return df


def get_auxiliares(tipo: str | None = None) -> pd.DataFrame:
    """Returns client/supplier master. tipo='C' for clients, 'P' for providers."""
    if not table_exists("CWTAUXI"):
        return pd.DataFrame()
    sql = f"""
        SELECT
            CodAux                  AS cod_auxi,
            NomAux                  AS nombre,
            RutAux                  AS rut,
            ISNULL(ClaCli, 'N')     AS es_cliente,
            ISNULL(ClaPro, 'N')     AS es_proveedor,
            ISNULL(ActAux, 'S')     AS activo
        FROM {tbl('CWTAUXI')}
        WHERE ISNULL(ActAux, 'S') = 'S'
    """
    params: dict = {}
    if tipo == "C":
        sql += " AND ClaCli = 'S'"
    elif tipo == "P":
        sql += " AND ClaPro = 'S'"
    return query_df(sql, params)


def get_centros_costo() -> pd.DataFrame:
    if not table_exists("CWTCCos"):
        return pd.DataFrame()
    sql = f"""
        SELECT CodiCC AS cod_cc, ISNULL(DescCC, CodiCC) AS nombre
        FROM {tbl('CWTCCos')}
        ORDER BY CodiCC
    """
    return query_df(sql)


def get_flujo_efectivo(meses: int = 13) -> pd.DataFrame:
    if not table_exists("CWMovEF"):
        return pd.DataFrame()
    periodo_min_str = periodo_inicio_default(meses)
    ano_min = int(periodo_min_str[:4])
    sql = f"""
        SELECT
            m.CpbAno                                                    AS ano,
            CAST(m.CpbAno AS VARCHAR) + '01'                            AS periodo,
            m.CpbNum                                                    AS nro_cpbte,
            ISNULL(m.PctCod, '')                                        AS cod_cuenta,
            ISNULL(m.EfCodi, 'EF')                                      AS tipo,
            ISNULL(m.EfMontoDebe, 0)                                    AS monto_debe,
            ISNULL(m.EfMontoHaber, 0)                                   AS monto_haber
        FROM {tbl('CWMovEF')} m
        WHERE m.CpbAno >= :ano_min
        ORDER BY m.CpbAno, m.CpbNum
    """
    df = query_df(sql, {"ano_min": ano_min})
    if not df.empty:
        df["monto_debe"] = pd.to_numeric(df["monto_debe"], errors="coerce").fillna(0)
        df["monto_haber"] = pd.to_numeric(df["monto_haber"], errors="coerce").fillna(0)
        df["monto"] = df["monto_debe"] - df["monto_haber"]
    return df
