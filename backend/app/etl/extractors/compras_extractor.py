"""
Compras Extractor — queries PWDOCCOM, OWORDENCOM (read-only).
PWDOCCOM = purchase documents (facturas recibidas, etc.)
OWORDENCOM = purchase orders.
"""
from __future__ import annotations

import logging
import pandas as pd
from .base_extractor import query_df, table_exists, fecha_inicio_default, tbl

logger = logging.getLogger(__name__)


def get_documentos_compra(meses: int = 13) -> pd.DataFrame:
    """
    Returns purchase documents.
    Columns: nro_docto, tipo_docto, fecha, periodo, anio, mes,
             cod_proveedor, nom_proveedor, monto_neto, monto_iva,
             monto_total, moneda, estado
    """
    if not table_exists("PWDOCCOM"):
        logger.warning("Tabla PWDOCCOM no encontrada")
        return pd.DataFrame()

    fecha = fecha_inicio_default(meses)

    auxi_join = ""
    auxi_cols = "ISNULL(d.CodAux, '') AS nom_proveedor"
    if table_exists("CWTAUXI"):
        auxi_join = f"LEFT JOIN {tbl('CWTAUXI')} a ON d.CodAux = a.CodAux"
        auxi_cols = "ISNULL(a.NomAux, d.CodAux) AS nom_proveedor"

    sql = f"""
        SELECT
            d.NumDoc                                AS nro_docto,
            ISNULL(d.TtdCod, '')                    AS tipo_docto,
            d.MovFe                                 AS fecha,
            d.CodAux                                AS cod_proveedor,
            {auxi_cols},
            ISNULL(d.DliMto01, 0)                   AS monto_neto,
            ISNULL(d.DliMto02, 0)                   AS monto_iva,
            ISNULL(d.MovDebe, 0)                    AS monto_total,
            ISNULL(CAST(d.MonCod AS VARCHAR), '01')  AS moneda,
            ISNULL(d.Estado, 'A')                   AS estado
        FROM {tbl('PWDOCCOM')} d
        {auxi_join}
        WHERE d.MovFe >= :fecha
        ORDER BY d.MovFe DESC
    """
    df = query_df(sql, {"fecha": fecha})
    if df.empty:
        return df

    df["fecha"] = pd.to_datetime(df["fecha"], errors="coerce")
    df["periodo"] = df["fecha"].dt.strftime("%Y%m")
    df["anio"] = df["fecha"].dt.year
    df["mes"] = df["fecha"].dt.month
    for col in ("monto_neto", "monto_iva", "monto_total"):
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0)

    # MonCod is numeric in this Softland installation: '01'=CLP, '02'=USD, '03'=EUR…
    # Any code other than '01' (or '1') is a foreign currency → importación
    df["es_importacion"] = ~df["moneda"].astype(str).str.strip().isin(["01", "1", "CLP", ""])
    # Credit notes (NCC) reduce the net amount
    df["signo"] = df["tipo_docto"].apply(lambda t: -1 if str(t).upper() == "NCC" else 1)
    df["neto_neto"] = df["monto_neto"] * df["signo"]
    return df


def get_ordenes_compra(meses: int = 13) -> pd.DataFrame:
    """Returns purchase orders with status."""
    if not table_exists("OWORDENCOM"):
        return pd.DataFrame()

    fecha = fecha_inicio_default(meses)

    auxi_join = ""
    auxi_cols = "o.CodAux AS nom_proveedor"
    if table_exists("CWTAUXI"):
        auxi_join = f"LEFT JOIN {tbl('CWTAUXI')} a ON o.CodAux = a.CodAux"
        auxi_cols = "ISNULL(a.NomAux, o.CodAux) AS nom_proveedor"

    sql = f"""
        SELECT
            o.NumOC                                 AS nro_orden,
            o.FechaOC                               AS fecha,
            o.CodAux                                AS cod_proveedor,
            {auxi_cols},
            ISNULL(o.ValorTotOC, 0)                 AS monto_total,
            ISNULL(o.CodEstado, '')                 AS estado,
            ISNULL(CAST(o.CodMon AS VARCHAR), '01')  AS moneda
        FROM {tbl('OWORDENCOM')} o
        {auxi_join}
        WHERE o.FechaOC >= :fecha
        ORDER BY o.FechaOC DESC
    """
    df = query_df(sql, {"fecha": fecha})
    if not df.empty:
        df["fecha"] = pd.to_datetime(df["fecha"], errors="coerce")
        df["periodo"] = df["fecha"].dt.strftime("%Y%m")
        df["monto_total"] = pd.to_numeric(df["monto_total"], errors="coerce").fillna(0)
    return df
