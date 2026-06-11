"""
Ventas Extractor — queries NW_NVENTA and NW_DETNV (read-only).
NW_NVENTA = Notas de Venta (sales orders).
Estado: A=Aprobada, C=Concluida, N=Nula (anulada), P=Pendiente.
"""
from __future__ import annotations

import logging
import pandas as pd
from .base_extractor import query_df, table_exists, fecha_inicio_default, tbl

logger = logging.getLogger(__name__)


def get_ventas(meses: int = 13) -> pd.DataFrame:
    """
    Returns approved/concluded sales documents.
    Columns: nro_docto, fecha, periodo, anio, mes, cod_cliente,
             nom_cliente, monto_neto, monto_iva, monto_total,
             cod_vendedor, cod_canal, estado
    """
    if not table_exists("NW_NVENTA"):
        logger.warning("Tabla NW_NVENTA no encontrada")
        return pd.DataFrame()

    fecha = fecha_inicio_default(meses)

    auxi_join = ""
    auxi_cols = "'' AS nom_cliente"
    if table_exists("CWTAUXI"):
        auxi_join = f"LEFT JOIN {tbl('CWTAUXI')} a ON v.CodAux = a.CodAux"
        auxi_cols = "ISNULL(a.NomAux, '') AS nom_cliente"

    sql = f"""
        SELECT
            v.NVNumero                              AS nro_docto,
            v.NvFem                                 AS fecha,
            v.CodAux                                AS cod_cliente,
            {auxi_cols},
            ISNULL(v.NvNetoAfecto, 0)               AS monto_neto,
            ISNULL(v.NvNetoExento, 0)               AS neto_exento,
            ISNULL(v.NvMonto, 0)                    AS monto_total,
            ISNULL(v.VenCod, '')                    AS cod_vendedor,
            ISNULL(v.NvCanalNV, '')                 AS cod_canal,
            v.NvEstado                              AS estado
        FROM {tbl('NW_NVENTA')} v
        {auxi_join}
        WHERE v.NvFem >= :fecha
          AND ISNULL(v.NvEstado, 'A') <> 'N'
        ORDER BY v.NvFem DESC
    """
    df = query_df(sql, {"fecha": fecha})
    if df.empty:
        return df

    df["fecha"] = pd.to_datetime(df["fecha"], errors="coerce")
    df["periodo"] = df["fecha"].dt.strftime("%Y%m")
    df["anio"] = df["fecha"].dt.year
    df["mes"] = df["fecha"].dt.month

    for col in ("monto_neto", "neto_exento", "monto_total"):
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0)

    # IVA = Total − Neto Afecto − Neto Exento
    df["monto_iva"] = (df["monto_total"] - df["monto_neto"] - df["neto_exento"]).clip(lower=0)
    # NW_NVENTA has no credit notes — all records are positive sales
    df["neto_neto"] = df["monto_neto"]
    return df


def get_detalle_ventas(meses: int = 13) -> pd.DataFrame:
    """
    Returns line-level sales detail joined with product info.
    Columns: nro_docto, fecha, periodo, cod_producto, nom_producto,
             cantidad, precio_unit, descuento, monto_linea, grupo, subgrupo
    """
    if not table_exists("NW_DETNV"):
        return pd.DataFrame()
    if not table_exists("NW_NVENTA"):
        return pd.DataFrame()

    fecha = fecha_inicio_default(meses)

    prod_join = ""
    prod_cols = "ISNULL(d.DetProd, d.CodProd) AS nom_producto, '' AS grupo, '' AS subgrupo"
    if table_exists("IW_TPROD"):
        prod_join = f"LEFT JOIN {tbl('IW_TPROD')} p ON d.CodProd = p.CodProd"
        prod_cols = """
            ISNULL(p.DesProd, d.DetProd) AS nom_producto,
            ISNULL(p.CodGrupo, '')       AS grupo,
            ISNULL(p.CodSubGr, '')       AS subgrupo
        """

    sql = f"""
        SELECT
            d.NVNumero                              AS nro_docto,
            v.NvFem                                 AS fecha,
            d.CodProd                               AS cod_producto,
            {prod_cols},
            ISNULL(d.NvCant, 0)                     AS cantidad,
            ISNULL(d.NvPrecio, 0)                   AS precio_unit,
            ISNULL(d.NvTotDesc, 0)                  AS descuento,
            ISNULL(d.NvTotLinea, 0)                 AS monto_linea
        FROM {tbl('NW_DETNV')} d
        JOIN {tbl('NW_NVENTA')} v ON d.NVNumero = v.NVNumero
        {prod_join}
        WHERE v.NvFem >= :fecha
          AND ISNULL(v.NvEstado, 'A') <> 'N'
        ORDER BY v.NvFem DESC
    """
    df = query_df(sql, {"fecha": fecha})
    if df.empty:
        return df

    df["fecha"] = pd.to_datetime(df["fecha"], errors="coerce")
    df["periodo"] = df["fecha"].dt.strftime("%Y%m")
    for col in ("cantidad", "precio_unit", "descuento", "monto_linea"):
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0)
    df["costo_prod"] = 0.0
    df["margen_linea"] = df["monto_linea"]
    return df
