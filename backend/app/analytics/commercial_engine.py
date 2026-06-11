"""
Commercial Engine — sales evolution, top clients, top products,
channel analysis and margin per product.
"""
from __future__ import annotations

import logging
import pandas as pd
import numpy as np

from ..etl.extractors.ventas_extractor import get_ventas, get_detalle_ventas
from ..etl.extractors.compras_extractor import get_documentos_compra, get_ordenes_compra

logger = logging.getLogger(__name__)


def compute_ventas_evolucion(meses: int = 13) -> dict:
    """Monthly sales evolution: revenue, docs count, clients."""
    df = get_ventas(meses)
    if df.empty:
        return {"error": "Sin datos de ventas disponibles."}

    by_period = (
        df.groupby("periodo")
        .agg(
            ventas_netas=("neto_neto", "sum"),
            n_documentos=("nro_docto", "nunique"),
            n_clientes=("cod_cliente", "nunique"),
        )
        .reset_index()
        .sort_values("periodo")
    )
    by_period["crecimiento_pct"] = by_period["ventas_netas"].pct_change() * 100
    by_period["ventas_netas"] = by_period["ventas_netas"].round(0).astype(int)

    latest = by_period.iloc[-1].to_dict() if not by_period.empty else {}
    prev = by_period.iloc[-2].to_dict() if len(by_period) >= 2 else {}

    return {
        "tendencia": by_period.to_dict(orient="records"),
        "actual": latest,
        "anterior": prev,
        "var_pct": round(
            (latest.get("ventas_netas", 0) - prev.get("ventas_netas", 0))
            / abs(prev.get("ventas_netas", 1) or 1) * 100, 2
        ) if prev else None,
    }


def compute_top_clientes(meses: int = 3, top_n: int = 10) -> list[dict]:
    """Top N clients by revenue and margin for recent periods."""
    df = get_ventas(meses)
    if df.empty:
        return []

    latest = df[df["periodo"] == df["periodo"].max()]
    result = (
        latest.groupby(["cod_cliente", "nom_cliente"])
        .agg(
            ventas_netas=("neto_neto", "sum"),
            n_documentos=("nro_docto", "nunique"),
        )
        .reset_index()
        .sort_values("ventas_netas", ascending=False)
        .head(top_n)
    )
    total = result["ventas_netas"].sum() or 1
    result["participacion_pct"] = (result["ventas_netas"] / total * 100).round(2)
    result["ventas_netas"] = result["ventas_netas"].round(0).astype(int)
    return result.to_dict(orient="records")


def compute_top_productos(meses: int = 3, top_n: int = 15) -> list[dict]:
    """Top N products by revenue and margin."""
    df = get_detalle_ventas(meses)
    if df.empty:
        return []

    latest = df[df["periodo"] == df["periodo"].max()] if "periodo" in df.columns else df
    result = (
        latest.groupby(["cod_producto", "nom_producto", "grupo"])
        .agg(
            monto_linea=("monto_linea", "sum"),
            costo_total=("costo_prod", "sum"),
            unidades=("cantidad", "sum"),
            margen_total=("margen_linea", "sum"),
        )
        .reset_index()
        .sort_values("monto_linea", ascending=False)
        .head(top_n)
    )
    result["margen_pct"] = (
        result["margen_total"] / result["monto_linea"].replace(0, np.nan) * 100
    ).fillna(0).round(2)
    result["monto_linea"] = result["monto_linea"].round(0).astype(int)
    result["margen_total"] = result["margen_total"].round(0).astype(int)
    return result.to_dict(orient="records")


def compute_ventas_por_canal(meses: int = 3) -> list[dict]:
    """Revenue breakdown by sales channel."""
    df = get_ventas(meses)
    if df.empty or "cod_canal" not in df.columns:
        return []

    latest = df[df["periodo"] == df["periodo"].max()]
    result = (
        latest.groupby("cod_canal")
        .agg(ventas_netas=("neto_neto", "sum"), n_clientes=("cod_cliente", "nunique"))
        .reset_index()
        .sort_values("ventas_netas", ascending=False)
    )
    total = result["ventas_netas"].sum() or 1
    result["participacion_pct"] = (result["ventas_netas"] / total * 100).round(2)
    result["ventas_netas"] = result["ventas_netas"].round(0).astype(int)
    return result.to_dict(orient="records")


def compute_ventas_por_vendedor(meses: int = 3, top_n: int = 10) -> list[dict]:
    """Top sellers by revenue."""
    df = get_ventas(meses)
    if df.empty or "cod_vendedor" not in df.columns:
        return []

    latest = df[df["periodo"] == df["periodo"].max()]
    result = (
        latest.groupby("cod_vendedor")
        .agg(ventas_netas=("neto_neto", "sum"), n_clientes=("cod_cliente", "nunique"))
        .reset_index()
        .sort_values("ventas_netas", ascending=False)
        .head(top_n)
    )
    result["ventas_netas"] = result["ventas_netas"].round(0).astype(int)
    return result.to_dict(orient="records")


def compute_compras_evolucion(meses: int = 13) -> dict:
    """Monthly purchase evolution."""
    df = get_documentos_compra(meses)
    if df.empty:
        return {"error": "Sin datos de compras disponibles."}

    by_period = (
        df.groupby("periodo")
        .agg(
            compras_netas=("neto_neto", "sum"),
            n_proveedores=("cod_proveedor", "nunique"),
            importaciones=("es_importacion", "sum"),
        )
        .reset_index()
        .sort_values("periodo")
    )
    by_period["compras_netas"] = by_period["compras_netas"].round(0).astype(int)
    return {"tendencia": by_period.to_dict(orient="records")}


def compute_top_proveedores(meses: int = 3, top_n: int = 10) -> list[dict]:
    """Top suppliers by spend."""
    df = get_documentos_compra(meses)
    if df.empty:
        return []

    latest = df[df["periodo"] == df["periodo"].max()]
    result = (
        latest.groupby(["cod_proveedor", "nom_proveedor", "moneda"])
        .agg(compras_netas=("neto_neto", "sum"), n_facturas=("nro_docto", "nunique"))
        .reset_index()
        .sort_values("compras_netas", ascending=False)
        .head(top_n)
    )
    total = result["compras_netas"].sum() or 1
    result["participacion_pct"] = (result["compras_netas"] / total * 100).round(2)
    result["compras_netas"] = result["compras_netas"].round(0).astype(int)
    result["es_importacion"] = result["moneda"].str.upper().isin(["USD", "EUR", "GBP"])
    return result.to_dict(orient="records")


# ---------------------------------------------------------------------------
# Commercial Overview (Phase 1 — Enterprise Evolution)
# ---------------------------------------------------------------------------

def compute_commercial_overview() -> dict:
    """
    Comprehensive commercial summary: KPIs, trends, concentration, YoY.
    Used by the Commercial Intelligence Overview tab and Executive Dashboard.
    """
    try:
        df_13 = get_ventas(13)
        if df_13.empty:
            return {"error": "Sin datos comerciales disponibles."}

        periods  = sorted(df_13["periodo"].unique())
        curr_p   = periods[-1]
        prev_p   = periods[-2] if len(periods) >= 2 else None

        curr = df_13[df_13["periodo"] == curr_p]
        prev = df_13[df_13["periodo"] == prev_p] if prev_p else pd.DataFrame()

        ventas_curr      = float(curr["neto_neto"].sum())
        ventas_prev      = float(prev["neto_neto"].sum()) if not prev.empty else None
        n_clientes_curr  = int(curr["cod_cliente"].nunique())
        n_clientes_prev  = int(prev["cod_cliente"].nunique()) if not prev.empty else None
        n_docs           = int(curr["nro_docto"].nunique())
        ticket_avg       = ventas_curr / n_docs if n_docs > 0 else 0.0

        # New / lost clients
        n_nuevos = n_perdidos = 0
        if not prev.empty:
            prev_set = set(prev["cod_cliente"].unique())
            curr_set = set(curr["cod_cliente"].unique())
            n_nuevos   = len(curr_set - prev_set)
            n_perdidos = len(prev_set - curr_set)

        # Concentration top-3
        top3_v = (
            curr.groupby("cod_cliente")["neto_neto"].sum()
            .sort_values(ascending=False).head(3).sum()
        )
        concentracion_top3 = round(top3_v / ventas_curr * 100, 1) if ventas_curr > 0 else 0.0

        # Top client name + share
        top1 = (
            curr.groupby(["cod_cliente", "nom_cliente"])["neto_neto"]
            .sum().sort_values(ascending=False)
        )
        top_cliente_nombre = ""
        top_cliente_pct    = 0.0
        if not top1.empty:
            top_cliente_nombre = top1.index[0][1] or top1.index[0][0]
            top_cliente_pct    = round(float(top1.iloc[0]) / ventas_curr * 100, 1) if ventas_curr > 0 else 0.0

        # YoY (same month last year)
        yoy_ventas = None
        curr_anio  = int(str(curr_p)[:4])
        prev_year_p = f"{curr_anio - 1}{str(curr_p)[4:6]}"
        pyd = df_13[df_13["periodo"] == prev_year_p]
        if not pyd.empty:
            ventas_py  = float(pyd["neto_neto"].sum())
            yoy_ventas = round((ventas_curr - ventas_py) / abs(ventas_py) * 100, 1) if ventas_py != 0 else None

        def _var(c, p):
            if p is None or p == 0: return None
            return round((c - p) / abs(p) * 100, 1)

        # 13-month trend
        tendencia = (
            df_13.groupby("periodo")
            .agg(ventas_netas=("neto_neto", "sum"), n_clientes=("cod_cliente", "nunique"))
            .reset_index().sort_values("periodo")
        )
        tendencia["ventas_netas"] = tendencia["ventas_netas"].round(0).astype(int)

        return {
            "periodo":             curr_p,
            "ventas_netas":        round(ventas_curr),
            "ventas_prev":         round(ventas_prev) if ventas_prev is not None else None,
            "var_ventas_pct":      _var(ventas_curr, ventas_prev),
            "yoy_ventas_pct":      yoy_ventas,
            "n_clientes_activos":  n_clientes_curr,
            "n_clientes_prev":     n_clientes_prev,
            "var_clientes_pct":    _var(n_clientes_curr, n_clientes_prev),
            "n_clientes_nuevos":   n_nuevos,
            "n_clientes_perdidos": n_perdidos,
            "ticket_promedio":     round(ticket_avg),
            "concentracion_top3":  concentracion_top3,
            "top_cliente_nombre":  top_cliente_nombre,
            "top_cliente_pct":     top_cliente_pct,
            "tendencia":           tendencia.to_dict(orient="records"),
        }
    except Exception as exc:
        logger.warning("compute_commercial_overview error: %s", exc)
        return {"error": str(exc)}


# ---------------------------------------------------------------------------
# Aging CxC — Accounts Receivable Aging (Phase 1)
# ---------------------------------------------------------------------------

def _aging_empty() -> dict:
    return {
        "buckets": [
            {"tramo": "0-30 días",  "valor": 0, "color": "#10b981", "pct": 0},
            {"tramo": "31-60 días", "valor": 0, "color": "#f59e0b", "pct": 0},
            {"tramo": "61-90 días", "valor": 0, "color": "#f97316", "pct": 0},
            {"tramo": "90+ días",   "valor": 0, "color": "#ef4444", "pct": 0},
        ],
        "total_vencido": 0,
        "total_cxc": 0,
        "pct_vencido": 0,
    }


def compute_aging_cxc() -> dict:
    """
    Accounts receivable aging from CWMOVIM (general ledger approach).
    Groups net CxC balances by how many days the originating period is past due.
    Positive net (Debe > Haber) per period = still owed.
    Buckets: 0-30, 31-60, 61-90, 90+ days old.
    """
    import datetime
    from ..etl.extractors.contabilidad_extractor import get_movimientos

    try:
        mov = get_movimientos(24)
        if mov.empty:
            return _aging_empty()

        nom      = mov["nom_cuenta"].astype(str).str.upper()
        cxc_mask = nom.str.contains(
            "CLIENTE|DEUDOR|COBRAR|CXC|CUENTA POR COBRAR", regex=True, na=False
        )
        cxc = mov[cxc_mask].copy()
        if cxc.empty:
            return _aging_empty()

        cxc["net"] = cxc["debe"] - cxc["haber"]
        # Filter Mes=0 (opening balance) — not a real receivable period
        by_period = (
            cxc[~cxc["periodo"].astype(str).str.endswith("00")]
            .groupby("periodo")["net"]
            .sum()
        )

        today = datetime.date.today()
        b: dict[str, float] = {"0-30": 0.0, "31-60": 0.0, "61-90": 0.0, "90+": 0.0}

        for periodo, net_val in by_period.items():
            if float(net_val) <= 0:   # already collected / credit balance
                continue
            try:
                year  = int(str(periodo)[:4])
                month = int(str(periodo)[4:6])
                if not (1 <= month <= 12):
                    continue
                import calendar
                last_day   = calendar.monthrange(year, month)[1]
                period_end = datetime.date(year, month, last_day)
                days_old   = (today - period_end).days
            except Exception:
                continue

            if days_old <= 30:
                b["0-30"]  += float(net_val)
            elif days_old <= 60:
                b["31-60"] += float(net_val)
            elif days_old <= 90:
                b["61-90"] += float(net_val)
            else:
                b["90+"]   += float(net_val)

        total_cxc    = sum(b.values())
        total_vencido = b["31-60"] + b["61-90"] + b["90+"]

        def _pct(v): return round(v / total_cxc * 100, 1) if total_cxc > 0 else 0

        return {
            "buckets": [
                {"tramo": "0-30 días",  "valor": round(b["0-30"]),  "color": "#10b981", "pct": _pct(b["0-30"])},
                {"tramo": "31-60 días", "valor": round(b["31-60"]), "color": "#f59e0b", "pct": _pct(b["31-60"])},
                {"tramo": "61-90 días", "valor": round(b["61-90"]), "color": "#f97316", "pct": _pct(b["61-90"])},
                {"tramo": "90+ días",   "valor": round(b["90+"]),   "color": "#ef4444", "pct": _pct(b["90+"])},
            ],
            "total_vencido": round(total_vencido),
            "total_cxc":     round(total_cxc),
            "pct_vencido":   round(total_vencido / total_cxc * 100, 1) if total_cxc > 0 else 0,
        }
    except Exception as exc:
        logger.warning("compute_aging_cxc error: %s", exc)
        return _aging_empty()


# ---------------------------------------------------------------------------
# Pareto 80/20 (Phase 1)
# ---------------------------------------------------------------------------

def compute_pareto_clientes(meses: int = 3) -> dict:
    """Pareto 80/20 analysis for clients by revenue."""
    df = get_ventas(meses)
    if df.empty:
        return {"clientes": [], "umbral_80_idx": 0, "total_clientes": 0}

    latest = df[df["periodo"] == df["periodo"].max()]
    by_client = (
        latest.groupby(["cod_cliente", "nom_cliente"])
        .agg(ventas=("neto_neto", "sum"))
        .reset_index()
        .sort_values("ventas", ascending=False)
    )
    total = by_client["ventas"].sum() or 1
    by_client["acum_pct"] = (by_client["ventas"].cumsum() / total * 100).round(1)
    by_client["pct"]      = (by_client["ventas"] / total * 100).round(1)
    by_client["ventas"]   = by_client["ventas"].round(0).astype(int)

    umbral_80_idx = int((by_client["acum_pct"] <= 80).sum())
    return {
        "clientes":        by_client.to_dict(orient="records"),
        "umbral_80_idx":   umbral_80_idx,
        "total_clientes":  len(by_client),
        "clientes_80pct":  umbral_80_idx,
    }


def compute_pareto_productos(meses: int = 3) -> dict:
    """Pareto 80/20 analysis for products by revenue."""
    df = get_detalle_ventas(meses)
    if df.empty:
        return {"productos": [], "umbral_80_idx": 0, "total_productos": 0}

    latest = df[df["periodo"] == df["periodo"].max()] if "periodo" in df.columns else df
    by_prod = (
        latest.groupby(["cod_producto", "nom_producto"])
        .agg(ventas=("monto_linea", "sum"), margen=("margen_linea", "sum"))
        .reset_index()
        .sort_values("ventas", ascending=False)
    )
    total = by_prod["ventas"].sum() or 1
    by_prod["acum_pct"]  = (by_prod["ventas"].cumsum() / total * 100).round(1)
    by_prod["pct"]       = (by_prod["ventas"] / total * 100).round(1)
    by_prod["margen_pct"] = (
        by_prod["margen"] / by_prod["ventas"].replace(0, np.nan) * 100
    ).fillna(0).round(1)
    by_prod["ventas"] = by_prod["ventas"].round(0).astype(int)

    umbral_80_idx = int((by_prod["acum_pct"] <= 80).sum())
    return {
        "productos":       by_prod.to_dict(orient="records"),
        "umbral_80_idx":   umbral_80_idx,
        "total_productos": len(by_prod),
        "productos_80pct": umbral_80_idx,
    }


# ---------------------------------------------------------------------------
# Margen Real por Producto (NW_DETNV × IW_GMOVI)
# ---------------------------------------------------------------------------

def compute_margen_real_productos(meses: int = 3) -> dict:
    """
    Crosses sales lines (NW_DETNV × NW_NVENTA) with real inventory cost
    (IW_GMOVI) to compute actual gross margin per product.

    Returns:
      resumen      — totals and weighted avg margin %
      por_producto — ranked table with revenue, cost, margin, margin_pct
      tendencia    — monthly trend: ventas, costo, margen, margen_pct
      por_grupo    — margin aggregated by product group
      fuente_costo — data origin tag
    """
    from ..etl.extractors.inventario_extractor import get_ventas_con_costo

    df = get_ventas_con_costo(meses)
    if df.empty:
        return {
            "error": "Sin datos. Requiere NW_DETNV + NW_NVENTA.",
            "fuente_costo": "sin_datos",
        }

    fuente = df["fuente_costo"].iloc[0] if len(df) else "desconocido"

    # ── By product ────────────────────────────────────────────────────────────
    by_prod = (
        df.groupby(["cod_producto", "nom_producto", "grupo"])
        .agg(
            cantidad      = ("cantidad",     "sum"),
            ventas        = ("precio_total", "sum"),
            costo         = ("costo_total",  "sum"),
            margen        = ("margen_bruto", "sum"),
            n_documentos  = ("nro_docto",    "nunique"),
        )
        .reset_index()
        .sort_values("ventas", ascending=False)
    )
    total_ventas = float(by_prod["ventas"].sum()) or 1.0
    by_prod["margen_pct"]        = np.where(
        by_prod["ventas"] > 0,
        by_prod["margen"] / by_prod["ventas"] * 100,
        0.0,
    ).round(1)
    by_prod["participacion_pct"] = (by_prod["ventas"] / total_ventas * 100).round(1)
    for c in ("ventas", "costo", "margen"):
        by_prod[c] = by_prod[c].round(0).astype(int)

    # ── By period (trend) ─────────────────────────────────────────────────────
    by_periodo = (
        df.groupby("periodo")
        .agg(
            ventas  = ("precio_total", "sum"),
            costo   = ("costo_total",  "sum"),
            margen  = ("margen_bruto", "sum"),
        )
        .reset_index()
        .sort_values("periodo")
    )
    by_periodo["margen_pct"] = np.where(
        by_periodo["ventas"] > 0,
        by_periodo["margen"] / by_periodo["ventas"] * 100,
        0.0,
    ).round(1)
    for c in ("ventas", "costo", "margen"):
        by_periodo[c] = by_periodo[c].round(0).astype(int)

    # ── By group ──────────────────────────────────────────────────────────────
    by_grupo = (
        df.groupby("grupo")
        .agg(
            ventas  = ("precio_total", "sum"),
            costo   = ("costo_total",  "sum"),
            margen  = ("margen_bruto", "sum"),
        )
        .reset_index()
        .sort_values("ventas", ascending=False)
    )
    by_grupo["margen_pct"] = np.where(
        by_grupo["ventas"] > 0,
        by_grupo["margen"] / by_grupo["ventas"] * 100,
        0.0,
    ).round(1)
    by_grupo["grupo"] = by_grupo["grupo"].replace("", "Sin grupo")
    for c in ("ventas", "costo", "margen"):
        by_grupo[c] = by_grupo[c].round(0).astype(int)

    # ── Summary ───────────────────────────────────────────────────────────────
    tv = float(df["precio_total"].sum())
    tc = float(df["costo_total"].sum())
    tm = float(df["margen_bruto"].sum())
    tiene_costo = tc > 0

    resumen = {
        "ventas_totales":  round(tv),
        "costo_total":     round(tc),
        "margen_total":    round(tm),
        "margen_pct":      round(tm / tv * 100, 1) if tv > 0 else 0.0,
        "tiene_costo_real": tiene_costo,
        "meses":           meses,
        "fuente_costo":    fuente,
        "advertencia":     None if tiene_costo else (
            "IW_GMOVI no tiene costos registrados para este período. "
            "Los márgenes muestran el 100% hasta que se carguen costos de inventario."
        ),
    }

    return {
        "resumen":       resumen,
        "por_producto":  by_prod.head(60).to_dict(orient="records"),
        "tendencia":     by_periodo.to_dict(orient="records"),
        "por_grupo":     by_grupo.to_dict(orient="records"),
        "fuente_costo":  fuente,
    }


# ---------------------------------------------------------------------------
# Ventas Detalle — KPIs + tendencia + clientes B2B + productos (drill cliente)
# ---------------------------------------------------------------------------

_MES_NOMBRE: dict[int, str] = {
    1: "Enero", 2: "Febrero", 3: "Marzo", 4: "Abril", 5: "Mayo", 6: "Junio",
    7: "Julio", 8: "Agosto", 9: "Septiembre", 10: "Octubre",
    11: "Noviembre", 12: "Diciembre",
}


def _agg_clientes_ventas(df: pd.DataFrame) -> list[dict]:
    """Aggregate sales lines by client. Adds B2B heuristic + participation."""
    if df.empty:
        return []
    g = (
        df.groupby(["cod_cliente", "nom_cliente"])
        .agg(
            ventas       = ("precio_total", "sum"),
            costo        = ("costo_total",  "sum"),
            margen       = ("margen_bruto", "sum"),
            n_documentos = ("nro_docto",    "nunique"),
            n_productos  = ("cod_producto", "nunique"),
        )
        .reset_index()
        .sort_values("ventas", ascending=False)
    )
    total = float(g["ventas"].sum()) or 1.0
    g["participacion_pct"] = (g["ventas"] / total * 100).round(1)
    g["margen_pct"] = np.where(g["ventas"] > 0, g["margen"] / g["ventas"] * 100, 0.0).round(1)
    # B2B / ferretero heuristic: recurrent buyer (>=3 documentos en el período)
    g["tipo"] = np.where(g["n_documentos"] >= 3, "B2B", "Ocasional")
    for c in ("ventas", "costo", "margen"):
        g[c] = g[c].round(0).astype("int64")
    return g.head(150).to_dict(orient="records")


def _agg_productos_ventas(df: pd.DataFrame) -> list[dict]:
    """Aggregate sales lines by product."""
    if df.empty:
        return []
    g = (
        df.groupby(["cod_producto", "nom_producto", "grupo"])
        .agg(
            cantidad     = ("cantidad",     "sum"),
            ventas       = ("precio_total", "sum"),
            costo        = ("costo_total",  "sum"),
            margen       = ("margen_bruto", "sum"),
            n_documentos = ("nro_docto",    "nunique"),
        )
        .reset_index()
        .sort_values("ventas", ascending=False)
    )
    total = float(g["ventas"].sum()) or 1.0
    g["participacion_pct"] = (g["ventas"] / total * 100).round(1)
    g["margen_pct"] = np.where(g["ventas"] > 0, g["margen"] / g["ventas"] * 100, 0.0).round(1)
    g["cantidad"] = g["cantidad"].round(0).astype("int64")
    for c in ("ventas", "costo", "margen"):
        g[c] = g[c].round(0).astype("int64")
    return g.head(300).to_dict(orient="records")


def compute_ventas_detalle(
    anio: int | None = None,
    mes: int | None = None,
    cod_cliente: str | None = None,
    meses: int = 24,
) -> dict:
    """
    Detailed sales view for the Ventas tab.

    Returns:
      resumen               — ventas, costo, margen, %margen for the selected
                              period (or for the selected client if cod_cliente)
      tendencia             — monthly ventas/costo/margen across the full window
                              (line chart, NOT affected by the period filter)
      clientes              — ranked clients for the period (B2B detection)
      productos             — products sold for the period; filtered to the
                              selected client when cod_cliente is provided
      periodos_disponibles  — año/mes options for the segmenter
      cliente_sel_nombre    — name of the selected client (if any)
    """
    from ..etl.extractors.inventario_extractor import get_ventas_con_costo

    df = get_ventas_con_costo(meses)
    if df.empty:
        return {"error": "Sin datos de ventas. Requiere NW_DETNV + NW_NVENTA."}

    df["periodo"] = df["periodo"].astype(str)
    fuente = df["fuente_costo"].iloc[0] if len(df) else "desconocido"

    # ── Available periods for the segmenter (full window, before filtering) ──
    periodos_disp: list[dict] = []
    for p in sorted(df["periodo"].dropna().unique()):
        p = str(p)
        if len(p) == 6 and not p.endswith("00"):
            m = int(p[4:])
            periodos_disp.append({
                "anio": int(p[:4]), "mes": m, "periodo": p,
                "label": f"{_MES_NOMBRE.get(m, p[4:])} {p[:4]}",
            })

    # ── Trend across the full window (line chart — always) ──────────────────
    by_periodo = (
        df.groupby("periodo")
        .agg(ventas=("precio_total", "sum"), costo=("costo_total", "sum"),
             margen=("margen_bruto", "sum"))
        .reset_index().sort_values("periodo")
    )
    by_periodo = by_periodo[~by_periodo["periodo"].str.endswith("00")]
    by_periodo["margen_pct"] = np.where(
        by_periodo["ventas"] > 0, by_periodo["margen"] / by_periodo["ventas"] * 100, 0.0
    ).round(1)
    for c in ("ventas", "costo", "margen"):
        by_periodo[c] = by_periodo[c].round(0).astype("int64")

    # ── Apply period filter for the snapshot (KPIs + tables) ────────────────
    dff = df
    periodo_label = "Todos los períodos"
    if anio and mes:
        target = f"{anio}{int(mes):02d}"
        dff = df[df["periodo"] == target]
        periodo_label = f"{_MES_NOMBRE.get(int(mes), mes)} {anio}"
    elif anio:
        dff = df[df["periodo"].str.startswith(str(anio))]
        periodo_label = f"Año {anio}"

    # Clients: always the full list for the period (ignores cod_cliente)
    clientes = _agg_clientes_ventas(dff)

    # Products: filtered to the selected client when provided
    dff_prod = dff
    cliente_nombre = None
    if cod_cliente:
        dff_prod = dff[dff["cod_cliente"].astype(str) == str(cod_cliente)]
        if not dff_prod.empty:
            cliente_nombre = str(dff_prod["nom_cliente"].iloc[0])
    productos = _agg_productos_ventas(dff_prod)

    # KPIs: for the client when selected, otherwise for the whole period
    base = dff_prod if cod_cliente else dff
    tv = float(base["precio_total"].sum())
    tc = float(base["costo_total"].sum())
    tm = float(base["margen_bruto"].sum())
    resumen = {
        "ventas":          round(tv),
        "costo":           round(tc),
        "margen":          round(tm),
        "margen_pct":      round(tm / tv * 100, 1) if tv > 0 else 0.0,
        "n_documentos":    int(base["nro_docto"].nunique()) if not base.empty else 0,
        "n_clientes":      int(base["cod_cliente"].nunique()) if not base.empty else 0,
        "n_productos":     int(base["cod_producto"].nunique()) if not base.empty else 0,
        "periodo_label":   periodo_label,
        "tiene_costo_real": tc > 0,
        "fuente_costo":    fuente,
    }

    return {
        "resumen":              resumen,
        "tendencia":            by_periodo.to_dict(orient="records"),
        "clientes":             clientes,
        "productos":            productos,
        "periodos_disponibles": periodos_disp,
        "cliente_sel_nombre":   cliente_nombre,
        "filtro":               {"anio": anio, "mes": mes, "cod_cliente": cod_cliente},
    }


# ---------------------------------------------------------------------------
# Ventas Dashboard Ejecutivo — full cross-filtered dashboard by client
# ---------------------------------------------------------------------------

#: Chilean regions → (name, lat, lon) for the geographic map
_REGION_GEO: dict[int, tuple] = {
    15: ("Arica y Parinacota", -18.48, -70.31),
    1:  ("Tarapacá",           -20.21, -69.79),
    2:  ("Antofagasta",        -23.65, -70.40),
    3:  ("Atacama",            -27.37, -70.33),
    4:  ("Coquimbo",           -29.95, -71.34),
    5:  ("Valparaíso",         -33.05, -71.62),
    13: ("Metropolitana",      -33.45, -70.67),
    6:  ("O'Higgins",          -34.17, -70.74),
    7:  ("Maule",              -35.43, -71.67),
    16: ("Ñuble",              -36.61, -72.10),
    8:  ("Biobío",             -36.83, -73.05),
    9:  ("Araucanía",          -38.74, -72.59),
    14: ("Los Ríos",           -39.81, -73.25),
    10: ("Los Lagos",          -41.47, -72.94),
    11: ("Aysén",              -45.57, -72.07),
    12: ("Magallanes",         -53.16, -70.92),
}


def _load_region_map() -> dict:
    """CodAux → region number (1-16) from CWTAUXI."""
    from ..etl.extractors.base_extractor import query_df, tbl, table_exists
    if not table_exists("CWTAUXI"):
        return {}
    try:
        df = query_df(f"SELECT CodAux, Region FROM {tbl('CWTAUXI')}")
        df["Region"] = pd.to_numeric(df["Region"], errors="coerce")
        return {str(k): v for k, v in zip(df["CodAux"], df["Region"]) if pd.notna(v)}
    except Exception:
        return {}


def _scope_periods(periodos: list[str], anio: int | None, mes: int | None) -> tuple[list, list]:
    """Return (scope_periods, prev_periods) for card variation."""
    periodos = [p for p in periodos if len(p) == 6 and not p.endswith("00")]
    if anio and mes:
        cur = f"{anio}{int(mes):02d}"
        # previous month
        y, m = (anio, mes - 1) if mes > 1 else (anio - 1, 12)
        return [cur], [f"{y}{m:02d}"]
    if anio:
        cur  = [p for p in periodos if p.startswith(str(anio))]
        prev = [p for p in periodos if p.startswith(str(anio - 1))]
        return cur, prev
    # todos → last 12 vs previous 12
    return periodos[-12:], periodos[-24:-12]


def _card(V: float, C: float, D: int, Vp: float, Cp: float, Dp: int) -> dict:
    """Build the commercial cards from summed components (current vs prior)."""
    M, Mp = V - C, Vp - Cp
    mpct  = (M / V * 100) if V > 0 else 0.0
    mpctp = (Mp / Vp * 100) if Vp > 0 else 0.0
    tk    = (V / D) if D > 0 else 0.0
    tkp   = (Vp / Dp) if Dp > 0 else 0.0
    return {
        "ventas":        {"valor": round(V), "var_pct": round((V - Vp) / Vp * 100, 1) if Vp > 0 else None},
        "margen_pct":    {"valor": round(mpct, 1), "var_pp": round(mpct - mpctp, 1) if Vp > 0 else None},
        "ticket":        {"valor": round(tk), "var_pct": round((tk - tkp) / tkp * 100, 1) if tkp > 0 else None},
    }


def compute_ventas_dashboard(
    anio: int | None = None,
    mes: int | None = None,
    cliente: str | None = None,
    granularidad: str = "mensual",
    meses: int = 24,
) -> dict:
    """
    Executive sales dashboard, fully cross-filtered by client.

    The 4 top cards (ventas, margen %, EBITDA, ticket) are ALWAYS GLOBAL.
    Everything else (evolución, tendencia, top productos, mapa por región,
    ticket por producto) is filtered to `cliente` (normalized company name,
    consolidating all its sucursales/cod_cliente) when provided.
    """
    from ..etl.extractors.inventario_extractor import get_ventas_con_costo

    df = get_ventas_con_costo(meses)
    if df.empty:
        return {"error": "Sin datos de ventas. Requiere NW_DETNV + NW_NVENTA."}

    df["periodo"] = df["periodo"].astype(str)
    df["cliente_norm"] = df["nom_cliente"].astype(str).str.strip().str.upper()
    df["fecha"] = pd.to_datetime(df["fecha"], errors="coerce")

    # Enrich with region
    region_map = _load_region_map()
    df["region"] = df["cod_cliente"].astype(str).map(region_map)

    all_periodos = sorted(p for p in df["periodo"].unique() if len(p) == 6 and not p.endswith("00"))

    # ── Available periods for segmenter ─────────────────────────────────────
    periodos_disp = [
        {"anio": int(p[:4]), "mes": int(p[4:]), "periodo": p,
         "label": f"{_MES_NOMBRE.get(int(p[4:]), p[4:])} {p[:4]}"}
        for p in all_periodos
    ]

    # ── 4 GLOBAL cards (never filtered by client) ───────────────────────────
    scope, prev = _scope_periods(all_periodos, anio, mes)
    g_scope = df[df["periodo"].isin(scope)]
    g_prev  = df[df["periodo"].isin(prev)]
    cards = _card(
        float(g_scope["precio_total"].sum()), float(g_scope["costo_total"].sum()),
        int(g_scope["nro_docto"].nunique()),
        float(g_prev["precio_total"].sum()), float(g_prev["costo_total"].sum()),
        int(g_prev["nro_docto"].nunique()),
    )
    # Global monthly sparklines (last 12)
    g_month = (df.groupby("periodo")
                 .agg(v=("precio_total", "sum"), c=("costo_total", "sum"), d=("nro_docto", "nunique"))
                 .reindex(all_periodos).fillna(0))
    spark = all_periodos[-12:]
    cards["ventas"]["sparkline"]     = [round(float(g_month.loc[p, "v"])) for p in spark]
    cards["margen_pct"]["sparkline"] = [round(float(g_month.loc[p, "v"] - g_month.loc[p, "c"]) / float(g_month.loc[p, "v"]) * 100, 1) if g_month.loc[p, "v"] > 0 else 0 for p in spark]
    cards["ticket"]["sparkline"]     = [round(float(g_month.loc[p, "v"]) / float(g_month.loc[p, "d"])) if g_month.loc[p, "d"] > 0 else 0 for p in spark]
    cards["spark_labels"] = spark

    # ── EBITDA card (global, from accounting) ───────────────────────────────
    ebitda_card = {"valor": None, "var_pct": None, "sparkline": [], "disponible": False}
    try:
        from .financial_engine import compute_estado_resultados
        er = compute_estado_resultados(13)
        et = {str(t["periodo"]): t for t in er.get("tendencia", [])}
        def _eb(p):  # ebitda for period p
            return float(et.get(p, {}).get("ebitda", 0) or 0)
        ev  = sum(_eb(p) for p in scope)
        evp = sum(_eb(p) for p in prev)
        ebitda_card = {
            "valor": round(ev),
            "var_pct": round((ev - evp) / abs(evp) * 100, 1) if evp else None,
            "sparkline": [round(_eb(p)) for p in spark],
            "disponible": True,
        }
    except Exception as exc:
        logger.warning("EBITDA no disponible para dashboard: %s", exc)

    # ── Apply period + client filters for the dynamic zone ──────────────────
    dff = df
    periodo_label = "Todos los períodos"
    if anio and mes:
        dff = df[df["periodo"] == f"{anio}{int(mes):02d}"]
        periodo_label = f"{_MES_NOMBRE.get(int(mes), mes)} {anio}"
    elif anio:
        dff = df[df["periodo"].str.startswith(str(anio))]
        periodo_label = f"Año {anio}"

    # Top clientes (consolidated by company, for the selected period) — selector
    tc = (dff.groupby("cliente_norm")
            .agg(nom=("nom_cliente", "first"), ventas=("precio_total", "sum"),
                 n_sucursales=("cod_cliente", "nunique"), n_docs=("nro_docto", "nunique"))
            .reset_index().sort_values("ventas", ascending=False))
    tot_tc = float(tc["ventas"].sum()) or 1.0
    # prior period per client for variación
    dprev = df[df["periodo"].isin(prev)]
    prevmap = dprev.groupby("cliente_norm")["precio_total"].sum().to_dict()
    top_clientes = []
    for _, r in tc.head(40).iterrows():
        pv = float(prevmap.get(r["cliente_norm"], 0))
        cv = float(r["ventas"])
        top_clientes.append({
            "cliente": r["cliente_norm"], "nombre": str(r["nom"]).strip(),
            "ventas": round(cv), "participacion_pct": round(cv / tot_tc * 100, 1),
            "n_sucursales": int(r["n_sucursales"]), "n_docs": int(r["n_docs"]),
            "var_pct": round((cv - pv) / pv * 100, 1) if pv > 0 else None,
        })

    # Filter to selected client for the rest
    dq = dff if not cliente else dff[dff["cliente_norm"] == cliente.strip().upper()]

    # Evolución (bars ventas + line margen%)
    if granularidad == "diario":
        dq2 = dq.copy()
        dq2["dia"] = dq2["fecha"].dt.strftime("%Y-%m-%d")
        ev_g = (dq2.groupby("dia").agg(ventas=("precio_total", "sum"),
                costo=("costo_total", "sum")).reset_index().sort_values("dia"))
        ev_g["x"] = ev_g["dia"]
    else:
        ev_g = (dq.groupby("periodo").agg(ventas=("precio_total", "sum"),
                costo=("costo_total", "sum")).reset_index().sort_values("periodo"))
        ev_g["x"] = ev_g["periodo"]
    ev_g["margen_pct"] = np.where(ev_g["ventas"] > 0, (ev_g["ventas"] - ev_g["costo"]) / ev_g["ventas"] * 100, 0).round(1)
    evolucion = [{"x": r["x"], "ventas": round(float(r["ventas"])), "margen_pct": float(r["margen_pct"])}
                 for _, r in ev_g.iterrows()]

    # Tendencia mensual 12m (client, across full window not just período)
    dclient_full = df if not cliente else df[df["cliente_norm"] == cliente.strip().upper()]
    tend = (dclient_full.groupby("periodo")["precio_total"].sum().reindex(all_periodos).fillna(0))
    tendencia = [{"periodo": p, "ventas": round(float(tend.loc[p]))} for p in all_periodos[-12:]]

    # Top productos (client, período)
    tp = (dq.groupby(["cod_producto", "nom_producto"])
            .agg(ventas=("precio_total", "sum"), cantidad=("cantidad", "sum"),
                 costo=("costo_total", "sum")).reset_index().sort_values("ventas", ascending=False))
    tp["margen_pct"] = np.where(tp["ventas"] > 0, (tp["ventas"] - tp["costo"]) / tp["ventas"] * 100, 0).round(1)
    top_productos = [{"producto": str(r["nom_producto"] or r["cod_producto"]),
                      "ventas": round(float(r["ventas"])), "cantidad": int(round(float(r["cantidad"]))),
                      "margen_pct": float(r["margen_pct"])} for _, r in tp.head(12).iterrows()]

    # Ventas por región (map) — client, período
    reg = dq.dropna(subset=["region"]).copy()
    reg["region"] = reg["region"].astype(int)
    rg = (reg.groupby("region").agg(ventas=("precio_total", "sum"),
          n_sucursales=("cod_cliente", "nunique")).reset_index().sort_values("ventas", ascending=False))
    tot_reg = float(rg["ventas"].sum()) or 1.0
    ventas_region = []
    for _, r in rg.iterrows():
        geo = _REGION_GEO.get(int(r["region"]))
        if not geo:
            continue
        ventas_region.append({
            "region": int(r["region"]), "nombre": geo[0], "lat": geo[1], "lon": geo[2],
            "ventas": round(float(r["ventas"])), "n_sucursales": int(r["n_sucursales"]),
            "participacion_pct": round(float(r["ventas"]) / tot_reg * 100, 1),
        })

    # Ticket promedio por producto (client, período) + variación vs prior
    def _ticket_por_prod(dd):
        g = dd.groupby(["cod_producto", "nom_producto"]).agg(
            v=("precio_total", "sum"), q=("cantidad", "sum")).reset_index()
        g["ticket"] = np.where(g["q"] > 0, g["v"] / g["q"], 0)
        return {r["cod_producto"]: (str(r["nom_producto"] or r["cod_producto"]), float(r["ticket"]))
                for _, r in g.iterrows()}
    cur_tk = _ticket_por_prod(dq)
    prev_dq = (df if not cliente else df[df["cliente_norm"] == cliente.strip().upper()])
    prev_dq = prev_dq[prev_dq["periodo"].isin(prev)]
    prev_tk = _ticket_por_prod(prev_dq)
    ticket_prod = []
    for cod, (nom, tk) in sorted(cur_tk.items(), key=lambda x: -x[1][1])[:12]:
        ptk = prev_tk.get(cod, (None, 0))[1]
        ticket_prod.append({
            "producto": nom, "ticket": round(tk),
            "var_abs": round(tk - ptk) if ptk else None,
            "var_pct": round((tk - ptk) / ptk * 100, 1) if ptk > 0 else None,
        })

    return {
        "cards": {
            "ventas": cards["ventas"], "margen_pct": cards["margen_pct"],
            "ticket": cards["ticket"], "ebitda": ebitda_card,
            "spark_labels": cards["spark_labels"],
        },
        "evolucion":            evolucion,
        "top_clientes":         top_clientes,
        "tendencia_mensual":    tendencia,
        "top_productos":        top_productos,
        "ventas_region":        ventas_region,
        "ticket_por_producto":  ticket_prod,
        "periodos_disponibles": periodos_disp,
        "periodo_label":        periodo_label,
        "cliente_sel":          cliente,
        "granularidad":         granularidad,
    }
