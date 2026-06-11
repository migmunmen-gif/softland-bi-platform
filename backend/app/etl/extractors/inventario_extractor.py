"""
Inventario Extractor — queries IW_TPROD, IW_GMOVI,
IW_TGRUPO, IW_TSUBGR (read-only).
Stock is computed from IW_GMOVI movements (CantIngresada - CantDespachada).
"""
from __future__ import annotations

import logging
import pandas as pd
import numpy as np
from .base_extractor import query_df, table_exists, fecha_inicio_default, tbl

logger = logging.getLogger(__name__)


def get_productos() -> pd.DataFrame:
    """
    Returns full product catalog with computed stock and prices.
    Stock = SUM(CantIngresada - CantDespachada) from IW_GMOVI.
    """
    if not table_exists("IW_TPROD"):
        logger.warning("Tabla IW_TPROD no encontrada")
        return pd.DataFrame()

    has_grupo = table_exists("IW_TGRUPO")
    has_subgr = table_exists("IW_TSUBGR")

    grupo_join = ""
    grupo_cols = "'' AS nom_grupo, '' AS nom_subgrupo"

    if has_grupo:
        grupo_join = f"LEFT JOIN {tbl('IW_TGRUPO')} g ON p.CodGrupo = g.CodGrupo"
        grupo_cols = "ISNULL(g.DesGrupo, '') AS nom_grupo, '' AS nom_subgrupo"

    if has_subgr:
        grupo_join += f" LEFT JOIN {tbl('IW_TSUBGR')} sg ON p.CodSubGr = sg.CodSubGr"
        # Only reference alias g if the join was actually added
        nom_grupo_expr = "ISNULL(g.DesGrupo, '')" if has_grupo else "''"
        grupo_cols = f"{nom_grupo_expr} AS nom_grupo, ISNULL(sg.DesSubGr, '') AS nom_subgrupo"

    stock_join = ""
    stock_col = "0 AS stock_actual, 0 AS costo_promedio"
    if table_exists("IW_GMOVI"):
        stock_join = f"""
            LEFT JOIN (
                SELECT CodProd,
                       SUM(ISNULL(CantIngresada, 0) - ISNULL(CantDespachada, 0)) AS stock_calc,
                       CASE WHEN SUM(ISNULL(CantIngresada, 0)) > 0
                            THEN SUM(ISNULL(CantIngresada, 0) * ISNULL(PreUniMB, 0))
                                 / NULLIF(SUM(ISNULL(CantIngresada, 0)), 0)
                            ELSE 0 END AS costo_prom_calc
                FROM {tbl('IW_GMOVI')}
                GROUP BY CodProd
            ) stk ON p.CodProd = stk.CodProd
        """
        stock_col = "ISNULL(stk.stock_calc, 0) AS stock_actual, ISNULL(stk.costo_prom_calc, 0) AS costo_promedio"

    sql = f"""
        SELECT
            p.CodProd                               AS cod_producto,
            p.DesProd                               AS nom_producto,
            ISNULL(p.CodGrupo, '')                  AS cod_grupo,
            ISNULL(p.CodSubGr, '')                  AS cod_subgrupo,
            {grupo_cols},
            {stock_col},
            ISNULL(p.PrecioVta, 0)                  AS precio_lista,
            ISNULL(p.CostoRep, 0)                   AS costo_rep,
            CASE WHEN ISNULL(p.Inactivo, 0) = 0 THEN 1 ELSE 0 END AS activo
        FROM {tbl('IW_TPROD')} p
        {grupo_join}
        {stock_join}
        WHERE ISNULL(p.Inactivo, 0) = 0
    """
    df = query_df(sql)
    if not df.empty:
        for col in ("stock_actual", "costo_promedio", "precio_lista", "costo_rep"):
            df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0)
        df["valor_stock"] = df["stock_actual"] * df["costo_promedio"]
    return df


def get_movimientos_inventario(meses: int = 13) -> pd.DataFrame:
    """
    Returns inventory movements per product.
    Columns: fecha, periodo, cod_producto, nom_producto, tipo_mov,
             cant_entrada, cant_salida, costo_unit, monto_total
    """
    if not table_exists("IW_GMOVI"):
        return pd.DataFrame()

    fecha = fecha_inicio_default(meses)
    sql = f"""
        SELECT
            m.Fecha                                 AS fecha,
            m.CodProd                               AS cod_producto,
            ISNULL(m.DetProd, m.CodProd)            AS nom_producto,
            ISNULL(m.Tipo, '')                      AS tipo_mov,
            ISNULL(m.CantIngresada, 0)              AS cant_entrada,
            ISNULL(m.CantDespachada, 0)             AS cant_salida,
            ISNULL(m.PreUniMB, 0)                   AS costo_unit,
            ISNULL(m.TotLinea, 0)                   AS monto_total,
            ISNULL(p.CodGrupo, '')                  AS grupo
        FROM {tbl('IW_GMOVI')} m
        LEFT JOIN {tbl('IW_TPROD')} p ON m.CodProd = p.CodProd
        WHERE m.Fecha >= :fecha
        ORDER BY m.Fecha DESC
    """
    df = query_df(sql, {"fecha": fecha})
    if df.empty:
        return df

    df["fecha"] = pd.to_datetime(df["fecha"], errors="coerce")
    df["periodo"] = df["fecha"].dt.strftime("%Y%m")
    for col in ("cant_entrada", "cant_salida", "costo_unit", "monto_total"):
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0)

    tipo_upper = df["tipo_mov"].astype(str).str.upper()
    df["es_entrada"] = tipo_upper.isin(["E", "A"])  # E=entrada, A=apertura
    return df


def get_ventas_con_costo(meses: int = 3) -> pd.DataFrame:
    """
    Returns per-line sales detail (NW_DETNV × NW_NVENTA) enriched with
    real unit cost from IW_GMOVI stock exits.

    Cost join strategy:
      - Computes weighted-average unit cost per (CodProd, YYYYMM) from
        IW_GMOVI exits (CantDespachada > 0).
      - Falls back to 0 cost if IW_GMOVI is absent or has no matching rows.

    Columns: nro_docto, fecha, periodo, cod_cliente, nom_cliente,
             cod_producto, nom_producto, grupo,
             cantidad, precio_unit, precio_total,
             costo_unit, costo_total, margen_bruto, margen_pct, fuente_costo
    """
    if not table_exists("NW_DETNV") or not table_exists("NW_NVENTA"):
        return pd.DataFrame()

    fecha = fecha_inicio_default(meses)

    auxi_join = ""
    auxi_col  = "v.CodAux"
    if table_exists("CWTAUXI"):
        auxi_join = f"LEFT JOIN {tbl('CWTAUXI')} a ON v.CodAux = a.CodAux"
        auxi_col  = "ISNULL(a.NomAux, v.CodAux)"

    prod_join   = ""
    grupo_col   = "''"
    nom_prod_col = "ISNULL(d.DetProd, d.CodProd)"
    if table_exists("IW_TPROD"):
        prod_join    = f"LEFT JOIN {tbl('IW_TPROD')} p ON d.CodProd = p.CodProd"
        grupo_col    = "ISNULL(p.CodGrupo, '')"
        nom_prod_col = "ISNULL(p.DesProd, ISNULL(d.DetProd, d.CodProd))"

    sql_ventas = f"""
        SELECT
            d.NVNumero                              AS nro_docto,
            v.NvFem                                 AS fecha,
            v.CodAux                                AS cod_cliente,
            {auxi_col}                              AS nom_cliente,
            d.CodProd                               AS cod_producto,
            {nom_prod_col}                          AS nom_producto,
            {grupo_col}                             AS grupo,
            ISNULL(d.NvCant, 0)                     AS cantidad,
            ISNULL(d.NvPrecio, 0)                   AS precio_unit,
            ISNULL(d.NvTotLinea, 0)                 AS precio_total
        FROM {tbl('NW_DETNV')} d
        JOIN {tbl('NW_NVENTA')} v ON d.NVNumero = v.NVNumero
        {auxi_join}
        {prod_join}
        WHERE v.NvFem >= :fecha
          AND ISNULL(v.NvEstado, 'A') <> 'N'
          AND ISNULL(d.NvCant, 0) > 0
    """
    df_v = query_df(sql_ventas, {"fecha": fecha})
    if df_v.empty:
        return df_v

    df_v["fecha"] = pd.to_datetime(df_v["fecha"], errors="coerce")
    df_v["periodo"] = df_v["fecha"].dt.strftime("%Y%m")
    for c in ("cantidad", "precio_unit", "precio_total"):
        df_v[c] = pd.to_numeric(df_v[c], errors="coerce").fillna(0)

    # ── Cost from IW_GMOVI: weighted avg per (CodProd, periodo) ──────────────
    if not table_exists("IW_GMOVI"):
        df_v["costo_unit"]  = 0.0
        df_v["costo_total"] = 0.0
        df_v["margen_bruto"] = df_v["precio_total"]
        df_v["margen_pct"]  = np.where(df_v["precio_total"] > 0, 100.0, 0.0)
        df_v["fuente_costo"] = "sin_inventario"
        return df_v

    sql_costo = f"""
        SELECT
            CodProd                                 AS cod_producto,
            LEFT(CONVERT(char(8), Fecha, 112), 6)  AS periodo,
            SUM(ISNULL(CantDespachada, 0) * ISNULL(PreUniMB, 0)) AS costo_acum,
            SUM(ISNULL(CantDespachada, 0))          AS cant_acum
        FROM {tbl('IW_GMOVI')}
        WHERE Fecha >= :fecha
          AND ISNULL(CantDespachada, 0) > 0
          AND ISNULL(PreUniMB, 0) > 0
        GROUP BY CodProd, LEFT(CONVERT(char(8), Fecha, 112), 6)
    """
    df_c = query_df(sql_costo, {"fecha": fecha})

    if df_c.empty:
        df_v["costo_unit"]  = 0.0
        df_v["costo_total"] = 0.0
        df_v["margen_bruto"] = df_v["precio_total"]
        df_v["margen_pct"]  = np.where(df_v["precio_total"] > 0, 100.0, 0.0)
        df_v["fuente_costo"] = "sin_movimientos_costo"
        return df_v

    for c in ("costo_acum", "cant_acum"):
        df_c[c] = pd.to_numeric(df_c[c], errors="coerce").fillna(0)
    df_c["costo_unit_avg"] = np.where(
        df_c["cant_acum"] > 0,
        df_c["costo_acum"] / df_c["cant_acum"],
        0.0,
    ).round(4)
    df_c = df_c[["cod_producto", "periodo", "costo_unit_avg"]]

    df = df_v.merge(df_c, on=["cod_producto", "periodo"], how="left")
    df["costo_unit"]  = df["costo_unit_avg"].fillna(0)
    df["costo_total"] = (df["cantidad"] * df["costo_unit"]).round(0)
    df["margen_bruto"] = (df["precio_total"] - df["costo_total"]).round(0)
    df["margen_pct"]  = np.where(
        df["precio_total"] > 0,
        df["margen_bruto"] / df["precio_total"] * 100,
        0.0,
    ).round(2)
    df["fuente_costo"] = "IW_GMOVI"
    return df


def get_stock_valorizado() -> pd.DataFrame:
    """Computes current stock valuation per product group."""
    productos = get_productos()
    if productos.empty:
        return pd.DataFrame()

    result = (
        productos.groupby(["cod_grupo", "nom_grupo"])
        .agg(
            n_productos=("cod_producto", "count"),
            stock_unidades=("stock_actual", "sum"),
            valor_total=("valor_stock", "sum"),
        )
        .reset_index()
    )
    result["valor_total"] = result["valor_total"].round(0)
    return result
