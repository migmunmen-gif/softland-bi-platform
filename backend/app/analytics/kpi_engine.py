"""
KPI Engine — computes all executive KPIs from real ERP data.

KPIs are computed from the financial and sales extractors.
Each KPI includes: value, previous-period value, variation %, and trend direction.
"""
from __future__ import annotations

import logging
from typing import Any
import pandas as pd
import numpy as np

from ..etl.extractors.contabilidad_extractor import get_movimientos, get_plan_cuentas
from ..etl.extractors.ventas_extractor import get_ventas
from ..etl.extractors.compras_extractor import get_documentos_compra
from ..etl.extractors.inventario_extractor import get_productos, get_movimientos_inventario
from ..etl.extractors.rrhh_extractor import get_personal, get_remuneraciones
from .financial_engine import compute_balance_general, compute_estado_resultados

logger = logging.getLogger(__name__)


def _pct_change(current: float, previous: float) -> float:
    if previous == 0:
        return 0.0
    return round((current - previous) / abs(previous) * 100, 2)


def _trend(vals: list[float]) -> str:
    """Returns 'up', 'down', or 'stable' based on last 3 values."""
    if len(vals) < 2:
        return "stable"
    slope = vals[-1] - vals[-2]
    if abs(slope) / (abs(vals[-2]) + 1) < 0.01:
        return "stable"
    return "up" if slope > 0 else "down"


def _kpi(
    label: str,
    value: Any,
    prev: Any = None,
    unit: str = "$",
    trend_vals: list[float] | None = None,
    higher_is_better: bool = True,
    description: str = "",
) -> dict:
    variacion = _pct_change(float(value or 0), float(prev or 0)) if prev is not None else None
    direction = _trend(trend_vals or [])
    performance = "neutral"
    if variacion is not None:
        good = variacion > 0 if higher_is_better else variacion < 0
        performance = "good" if good else "bad"
    return {
        "label": label,
        "value": round(float(value or 0), 2) if unit == "%" else int(value or 0),
        "prev_value": round(float(prev or 0), 2) if prev is not None else None,
        "variacion_pct": variacion,
        "unit": unit,
        "trend": direction,
        "performance": performance,
        "description": description,
    }


# ---------------------------------------------------------------------------
# Individual KPI computers
# ---------------------------------------------------------------------------

def kpi_ventas(meses: int = 2) -> list[dict]:
    """Ventas netas, crecimiento, ticket promedio."""
    df = get_ventas(meses)
    if df.empty:
        return [_kpi("Ventas Netas", 0, description="Sin datos de ventas")]

    periods = sorted(df["periodo"].unique())
    curr_p = periods[-1] if periods else None
    prev_p = periods[-2] if len(periods) >= 2 else None

    curr = df[df["periodo"] == curr_p]["neto_neto"].sum() if curr_p else 0
    prev = df[df["periodo"] == prev_p]["neto_neto"].sum() if prev_p else None
    n_docs_curr = df[df["periodo"] == curr_p]["nro_docto"].nunique() if curr_p else 0
    ticket_curr = curr / n_docs_curr if n_docs_curr > 0 else 0
    n_clientes = df[df["periodo"] == curr_p]["cod_cliente"].nunique() if curr_p else 0

    trend_vals = [
        df[df["periodo"] == p]["neto_neto"].sum()
        for p in sorted(df["periodo"].unique())
    ]

    return [
        _kpi("Ventas Netas", curr, prev, "$", trend_vals, True, f"Período {curr_p}"),
        _kpi("Ticket Promedio", ticket_curr, None, "$", description="Valor promedio por documento"),
        _kpi("Clientes Activos", n_clientes, None, "#", higher_is_better=True, description=f"Clientes con compras en {curr_p}"),
    ]


def kpi_margenes(meses: int = 13) -> list[dict]:
    """Margen bruto, margen operacional, EBITDA margin."""
    er = compute_estado_resultados(meses)
    if "error" in er:
        return [_kpi("Margen Bruto", 0, unit="%")]

    trend = pd.DataFrame(er.get("tendencia", []))
    r = er.get("resumen", {})

    mb_vals = trend["margen_bruto_pct"].tolist() if "margen_bruto_pct" in trend else []
    eb_vals = trend["ebitda_margin"].tolist() if "ebitda_margin" in trend else []

    prev_mb = mb_vals[-2] if len(mb_vals) >= 2 else None
    prev_eb = eb_vals[-2] if len(eb_vals) >= 2 else None

    return [
        _kpi("Margen Bruto", r.get("margen_bruto_pct", 0), prev_mb, "%", mb_vals, True),
        _kpi("EBITDA Margin", r.get("ebitda_margin", 0), prev_eb, "%", eb_vals, True),
        _kpi("Margen Operacional",
             round(r.get("resultado_operacional", 0) / (r.get("ingresos_operacionales", 1) or 1) * 100, 2),
             None, "%", higher_is_better=True),
        _kpi("Margen Neto", r.get("margen_neto_pct", 0), None, "%", higher_is_better=True),
    ]


def kpi_liquidez() -> list[dict]:
    """Liquidez corriente, razón ácida."""
    bg = compute_balance_general()
    if "error" in bg:
        return [_kpi("Liquidez Corriente", 0, unit="x")]

    ac = bg.get("activo_corriente", 0) or 1
    pc = bg.get("pasivo_corriente", 0) or 1
    # Razón ácida approximation: AC - 30% (inventory estimate)
    lc = round(ac / pc, 2)
    ra = round((ac * 0.7) / pc, 2)

    return [
        _kpi("Liquidez Corriente", lc, None, "x", higher_is_better=True,
             description="Activo Corriente / Pasivo Corriente"),
        _kpi("Razón Ácida", ra, None, "x", higher_is_better=True,
             description="(AC - Inventario) / Pasivo Corriente"),
    ]


def kpi_endeudamiento() -> list[dict]:
    """Debt ratios."""
    bg = compute_balance_general()
    if "error" in bg:
        return [_kpi("Nivel de Deuda", 0, unit="%")]

    at = bg.get("activo_total", 0) or 1
    pt = bg.get("pasivo_total", 0)
    pat = bg.get("patrimonio", 0) or 1

    end_activo = round(pt / at * 100, 2)
    end_pat = round(pt / pat * 100, 2)

    return [
        _kpi("Endeudamiento s/Activo", end_activo, None, "%", higher_is_better=False,
             description="Pasivo Total / Activo Total"),
        _kpi("Endeudamiento s/Patrimonio", end_pat, None, "%", higher_is_better=False,
             description="Pasivo Total / Patrimonio"),
    ]


def kpi_inventario() -> list[dict]:
    """Inventory rotation and days."""
    productos = get_productos()
    if productos.empty:
        return [_kpi("Stock Valorizado", 0)]

    valor_total = productos["valor_stock"].sum()
    n_productos = len(productos)

    # Days of inventory: need COGS — try from income statement
    er = compute_estado_resultados(3)
    cv_mensual = 0
    if "error" not in er:
        cv_mensual = er.get("resumen", {}).get("costo_ventas", 0)

    dias_inv = round(valor_total / (cv_mensual / 30) if cv_mensual > 0 else 0)

    return [
        _kpi("Stock Valorizado", int(valor_total), None, "$", higher_is_better=False,
             description=f"{n_productos} productos activos"),
        _kpi("Días de Inventario", dias_inv, None, "días", higher_is_better=False,
             description="Cobertura estimada de días"),
    ]


def kpi_rrhh() -> list[dict]:
    """Headcount and labor cost."""
    personal = get_personal()
    if personal.empty:
        return [_kpi("Headcount", 0, unit="#")]

    headcount = len(personal)
    rems = get_remuneraciones(2)
    costo_laboral = 0
    if not rems.empty and "remuneraciones" in rems.columns:
        ultimo = rems.sort_values("periodo").iloc[-1]
        costo_laboral = int(ultimo["remuneraciones"])

    return [
        _kpi("Headcount", headcount, None, "#", description="Personal activo"),
        _kpi("Costo Laboral", costo_laboral, None, "$", higher_is_better=False),
    ]


# ---------------------------------------------------------------------------
# Executive Intelligence helpers
# ---------------------------------------------------------------------------

def _caja_data() -> tuple[float, float | None, list[float]]:
    """Returns (current, prev, sparkline[12]) for Caja Disponible."""
    try:
        from ..etl.extractors.base_extractor import table_exists as _te
        use_all = not _te("CWSalDetCta")
        mov = get_movimientos(9999 if use_all else 13)
        if mov.empty:
            return 0.0, None, []

        CAJA_KW  = ("BANCO", "CAJA", "EFECTIVO", "DISPONIBLE", "DEPOSITO", "DEPÓSITO")
        CAJA_PFX = ("1-1-01", "1.1.01", "1101", "1-01-")

        t1 = mov[mov["tipo_cuenta"] == 1].copy()
        if t1.empty:
            return 0.0, None, []

        nom  = t1["nom_cuenta"].astype(str).str.upper()
        cod  = t1["cod_cuenta"].astype(str)
        mask = (
            cod.str.startswith(tuple(CAJA_PFX)) |
            nom.str.contains("|".join(CAJA_KW), regex=True, na=False)
        )
        caja_df = t1[mask].copy()
        if caja_df.empty:
            return 0.0, None, []

        caja_df["net"] = caja_df["debe"] - caja_df["haber"]

        # Build cumulative-by-period (Mes=0 rows are opening balance, rest are deltas)
        grp = caja_df.groupby("periodo")["net"].sum().sort_index()
        opening_mask = grp.index.str.endswith("00")
        opening_val  = float(grp[opening_mask].sum()) if opening_mask.any() else 0.0
        monthly      = grp[~opening_mask]

        sparkline: list[float] = []
        running = opening_val
        for delta in monthly:
            running += float(delta)
            sparkline.append(round(running))
        sparkline = sparkline[-12:]

        curr = sparkline[-1] if sparkline else 0.0
        prev = sparkline[-2] if len(sparkline) >= 2 else None
        return curr, prev, sparkline
    except Exception as exc:
        logger.warning("caja_data error: %s", exc)
        return 0.0, None, []


def compute_data_quality() -> dict:
    """Returns account classification quality metrics."""
    try:
        plan    = get_plan_cuentas()
        from .account_mapping_service import get_mapping_df
        mapping = get_mapping_df()
        n_total  = len(plan)
        n_class  = len(mapping) if not mapping.empty else 0
        n_pend   = max(0, n_total - n_class)
        pct      = round(n_class / n_total * 100, 1) if n_total > 0 else 0.0
        return {
            "pct_clasificadas": pct,
            "n_clasificadas":   n_class,
            "n_total":          n_total,
            "n_pendientes":     n_pend,
        }
    except Exception:
        return {"pct_clasificadas": 0, "n_clasificadas": 0, "n_total": 0, "n_pendientes": 0}


def _situacion_financiera(bg: dict) -> dict:
    """Balance composition for Situación Financiera panel."""
    from ..etl.extractors.base_extractor import table_exists as _te
    use_all = not _te("CWSalDetCta")
    try:
        mov = get_movimientos(9999 if use_all else 13)
    except Exception:
        mov = pd.DataFrame()

    ac  = bg.get("activo_corriente", 0)
    anc = bg.get("activo_no_corriente", 0)
    pc  = bg.get("pasivo_corriente", 0)
    pnc = bg.get("pasivo_no_corriente", 0)
    pat = bg.get("patrimonio", 0)

    caja_val = cxc_val = inv_val = 0
    if not mov.empty:
        t1   = mov[mov["tipo_cuenta"] == 1].copy()
        nom  = t1["nom_cuenta"].astype(str).str.upper()
        cod  = t1["cod_cuenta"].astype(str)

        def _s(mask): return max(0, float((t1[mask]["debe"] - t1[mask]["haber"]).sum()))

        caja_val = _s(
            cod.str.startswith(("1-1-01","1.1.01","1101","1-01-")) |
            nom.str.contains("BANCO|CAJA|EFECTIVO|DISPONIBLE|DEPOSITO", regex=True, na=False)
        )
        cxc_val = _s(
            nom.str.contains("CLIENTE|DEUDOR|COBRAR|CXC", regex=True, na=False)
        )
        inv_val = _s(
            nom.str.contains("MERCAD|INVENTARI|STOCK|EXISTENCIA", regex=True, na=False)
        )

    otros_ac = max(0, ac - caja_val - cxc_val - inv_val)
    return {
        "activo": [
            {"nombre": "Caja y Bancos",   "valor": round(caja_val), "color": "#06b6d4"},
            {"nombre": "Clientes (CxC)",  "valor": round(cxc_val),  "color": "#3b82f6"},
            {"nombre": "Inventario",       "valor": round(inv_val),  "color": "#8b5cf6"},
            {"nombre": "Activos Fijos",    "valor": round(anc),      "color": "#f59e0b"},
            {"nombre": "Otros Corrientes", "valor": round(otros_ac), "color": "#64748b"},
        ],
        "pasivo_patrimonio": [
            {"nombre": "Pasivo Corriente", "valor": round(pc),  "color": "#ef4444"},
            {"nombre": "Pasivo L/P",       "valor": round(pnc), "color": "#f97316"},
            {"nombre": "Patrimonio",       "valor": round(pat), "color": "#10b981"},
        ],
        "activo_total":          bg.get("activo_total", 0),
        "pasivo_pat_total":      round(pc + pnc + pat),
    }


def _compute_dso_dpo() -> dict:
    """
    Days Sales Outstanding (DSO) and Days Payable Outstanding (DPO).
    DSO = CxC balance / (trailing 3-month sales / 90 days)
    DPO = CxP balance / (trailing 3-month purchases / 90 days)
    """
    try:
        mov = get_movimientos(3)
        if mov.empty:
            return {"dso": 0, "dpo": 0, "cxc_balance": 0, "cxp_balance": 0}

        nom = mov["nom_cuenta"].astype(str).str.upper()

        cxc = mov[nom.str.contains("CLIENTE|DEUDOR|COBRAR|CXC", regex=True, na=False)]
        cxc_balance = max(0.0, float((cxc["debe"] - cxc["haber"]).sum()))

        cxp = mov[nom.str.contains("PROVEEDOR|ACREEDOR|PAGAR|CXP", regex=True, na=False)]
        cxp_balance = max(0.0, float((cxp["haber"] - cxp["debe"]).sum()))

        from .commercial_engine import compute_ventas_evolucion, compute_compras_evolucion
        v_ev      = compute_ventas_evolucion(3)
        ventas_3m = sum(float(t.get("ventas_netas", 0)) for t in v_ev.get("tendencia", []))
        c_ev      = compute_compras_evolucion(3)
        compras_3m = sum(float(t.get("compras_netas", 0)) for t in c_ev.get("tendencia", []))

        dso = round(cxc_balance / (ventas_3m  / 90)) if ventas_3m  > 0 else 0
        dpo = round(cxp_balance / (compras_3m / 90)) if compras_3m > 0 else 0

        return {
            "dso":         min(int(dso), 365),
            "dpo":         min(int(dpo), 365),
            "cxc_balance": round(cxc_balance),
            "cxp_balance": round(cxp_balance),
        }
    except Exception as exc:
        logger.warning("_compute_dso_dpo: %s", exc)
        return {"dso": 0, "dpo": 0, "cxc_balance": 0, "cxp_balance": 0}


def _compute_roa_roe(bg: dict, er_res: dict) -> dict:
    """ROA, ROE, Debt Ratio, Equity Ratio, Deuda Financiera/EBITDA."""
    try:
        rn     = float(er_res.get("resultado_neto", 0))
        at     = float(bg.get("activo_total",  0)) or 1
        pat    = float(bg.get("patrimonio",    0)) or 1
        pt     = float(bg.get("pasivo_total",  0))
        ebitda = float(er_res.get("ebitda", 0))
        return {
            "roa":          round(rn  / at  * 100, 1),
            "roe":          round(rn  / pat * 100, 1),
            "debt_ratio":   round(pt  / at  * 100, 1),
            "equity_ratio": round(pat / at  * 100, 1),
            "deuda_ebitda": round(pt  / abs(ebitda), 2) if ebitda != 0 else 0.0,
        }
    except Exception as exc:
        logger.warning("_compute_roa_roe: %s", exc)
        return {"roa": 0.0, "roe": 0.0, "debt_ratio": 0.0, "equity_ratio": 0.0, "deuda_ebitda": 0.0}


def _compute_yoy(er_tend: list, v_tend: list, periodo_curr: str | None = None) -> dict:
    """
    Year-over-Year comparison: current period vs same month last year.
    Returns ventas, ebitda_margin and resultado_neto with variacion_pct.

    periodo_curr: período de referencia (idealmente el último mes COMPLETO,
    para no comparar contra el mes en curso con costos sin cargar). Si no se
    indica, usa el último período disponible.
    """
    try:
        v_map  = {str(v.get("periodo", "")): v for v in v_tend}
        er_map = {str(v.get("periodo", "")): v for v in er_tend}
        all_periods = sorted(set(list(v_map) + list(er_map)))
        # Usar el período completo si se entregó y existe en los datos.
        if periodo_curr and str(periodo_curr) in (er_map or v_map):
            curr_p = str(periodo_curr)
        else:
            curr_p = all_periods[-1] if all_periods else ""
        if not curr_p or len(curr_p) < 6:
            return {}

        prev_year_p = f"{int(curr_p[:4]) - 1}{curr_p[4:6]}"

        def _get(m, p, k): return float((m.get(p) or {}).get(k, 0) or 0)
        def _pct(c, p):    return round((c - p) / abs(p) * 100, 1) if p else None

        v_curr = _get(v_map,  curr_p,      "ventas_netas")
        v_prev = _get(v_map,  prev_year_p, "ventas_netas")
        e_curr = _get(er_map, curr_p,      "ebitda_margin")
        e_prev = _get(er_map, prev_year_p, "ebitda_margin")
        r_curr = _get(er_map, curr_p,      "resultado_neto")
        r_prev = _get(er_map, prev_year_p, "resultado_neto")

        return {
            "periodo_actual":   curr_p,
            "periodo_anterior": prev_year_p,
            "hay_datos_yoy":    bool(v_prev or e_prev or r_prev),
            "ventas":        {"actual": round(v_curr), "anterior": round(v_prev), "variacion_pct": _pct(v_curr, v_prev)},
            "ebitda_margin": {"actual": round(e_curr, 1), "anterior": round(e_prev, 1), "variacion_pct": _pct(e_curr, e_prev), "unit": "%"},
            "resultado_neto":{"actual": round(r_curr), "anterior": round(r_prev), "variacion_pct": _pct(r_curr, r_prev)},
        }
    except Exception as exc:
        logger.warning("_compute_yoy: %s", exc)
        return {}


def _enrich_risks(risks: list[dict]) -> list[dict]:
    """Add impacto_financiero and tendencia_riesgo to each risk dict."""
    NIVEL_IMPACTO = {"crítico": "Crítico", "alto": "Alto", "medio": "Medio", "bajo": "Bajo"}
    NIVEL_TEND    = {"crítico": "Empeorando", "alto": "Empeorando",
                     "medio": "Estable", "bajo": "Mejorando"}
    for r in risks:
        r["impacto_financiero"] = NIVEL_IMPACTO.get(r.get("nivel", "medio"), "Medio")
        r["tendencia_riesgo"]   = NIVEL_TEND.get(r.get("nivel", "medio"), "Estable")
    return risks


def compute_executive_intelligence() -> dict:
    """
    Single endpoint returning all data for Executive Financial Intelligence Center.
    Reuses cached engines — no redundant queries.
    """
    # ── P&L trend ───────────────────────────────────────────────────────────
    er          = compute_estado_resultados(13)
    er_res      = er.get("resumen", {}) if "error" not in er else {}
    er_tend     = er.get("tendencia", []) if "error" not in er else []

    # ── Ventas trend ─────────────────────────────────────────────────────────
    try:
        from .commercial_engine import compute_ventas_evolucion
        v_ev        = compute_ventas_evolucion(13)
        v_tend      = v_ev.get("tendencia", [])
    except Exception:
        v_tend = []

    # ── Balance ──────────────────────────────────────────────────────────────
    bg  = compute_balance_general()
    ac  = bg.get("activo_corriente", 0) if "error" not in bg else 0
    pc  = bg.get("pasivo_corriente", 0) if "error" not in bg else 0
    lc  = round(ac / pc, 2) if pc > 0 else 0.0
    kt  = ac - pc

    # ── Risk ─────────────────────────────────────────────────────────────────
    from .risk_engine import compute_risks
    risks_data  = compute_risks()
    risk_score  = risks_data.get("score_general", {}).get("valor", 100)

    # ── Sparklines ───────────────────────────────────────────────────────────
    ventas_sp   = [float(v.get("ventas_netas", 0)) for v in v_tend][-12:]
    ebitda_sp   = [float(v.get("ebitda_margin", 0)) for v in er_tend][-12:]
    mb_sp       = [float(v.get("margen_bruto_pct", 0)) for v in er_tend][-12:]
    rn_sp       = [float(v.get("resultado_neto", 0)) for v in er_tend][-12:]
    caja_curr, caja_prev, caja_sp = _caja_data()

    ventas_curr = ventas_sp[-1] if ventas_sp else 0
    ventas_prev = ventas_sp[-2] if len(ventas_sp) >= 2 else None

    # EBITDA: el valor es el del período COMPLETO (er_res). La variación debe
    # compararse contra el período inmediatamente anterior a ese, NO contra el
    # mes en curso (que tiene costos sin cargar y distorsionaría el %).
    ebitda_curr = float(er_res.get("ebitda_margin", 0))
    _per_res = er.get("periodo_resumen")
    _idx = next((i for i, v in enumerate(er_tend)
                 if str(v.get("periodo")) == str(_per_res)), None)
    if _idx is not None and _idx > 0:
        ebitda_prev = float(er_tend[_idx - 1].get("ebitda_margin", 0))
    else:
        ebitda_prev = ebitda_sp[-2] if len(ebitda_sp) >= 2 else None

    def _perf(val, prev, higher_is_better=True):
        if prev is None: return "neutral"
        good = val > prev if higher_is_better else val < prev
        return "good" if good else "bad"

    def _var(curr, prev):
        if prev is None or prev == 0: return None
        return round((curr - prev) / abs(prev) * 100, 1)

    # ── Strategic KPIs (the 6 that matter) ──────────────────────────────────
    strategic_kpis = [
        {
            "id": "ventas_netas", "label": "Ventas Netas",
            "value": int(ventas_curr), "prev_value": int(ventas_prev) if ventas_prev else None,
            "variacion_pct": _var(ventas_curr, ventas_prev),
            "unit": "$", "trend": _trend(ventas_sp),
            "performance": _perf(ventas_curr, ventas_prev),
            "sparkline": ventas_sp,
            "description": "Período actual",
        },
        {
            "id": "ebitda_margin", "label": "EBITDA Margin",
            "value": round(ebitda_curr, 1),
            "prev_value": round(float(ebitda_prev), 1) if ebitda_prev is not None else None,
            "variacion_pct": _var(ebitda_curr, ebitda_prev),
            "unit": "%", "trend": _trend(ebitda_sp),
            "performance": "good" if ebitda_curr >= 10 else "bad" if ebitda_curr < 0 else "neutral",
            "sparkline": ebitda_sp,
            "description": "Rentabilidad operativa",
            "alerta": "Revisar clasificación contable" if ebitda_curr > 60 else None,
        },
        {
            "id": "caja_disponible", "label": "Caja Disponible",
            "value": int(caja_curr), "prev_value": int(caja_prev) if caja_prev else None,
            "variacion_pct": _var(caja_curr, caja_prev),
            "unit": "$", "trend": _trend(caja_sp) if len(caja_sp) >= 2 else "stable",
            "performance": _perf(caja_curr, caja_prev),
            "sparkline": caja_sp,
            "description": "Bancos + Caja + Efectivo",
        },
        {
            "id": "liquidez_corriente", "label": "Liquidez Corriente",
            "value": round(lc, 2), "prev_value": None, "variacion_pct": None,
            "unit": "x", "trend": "stable",
            "performance": "good" if lc >= 1.5 else "bad" if lc < 1.0 else "neutral",
            "sparkline": [],
            "description": "AC / PC",
            "tooltip": "Activo Corriente / Pasivo Corriente. Saludable ≥ 1.5x",
        },
        {
            "id": "capital_trabajo", "label": "Capital de Trabajo",
            "value": int(kt), "prev_value": None, "variacion_pct": None,
            "unit": "$", "trend": "up" if kt > 0 else "down",
            "performance": "good" if kt > 0 else "bad",
            "sparkline": [],
            "description": "Activo Corriente − Pasivo Corriente",
        },
        {
            "id": "risk_score", "label": "Risk Score",
            "value": int(risk_score), "prev_value": None, "variacion_pct": None,
            "unit": "/100", "trend": "stable",
            "performance": "good" if risk_score >= 80 else "bad" if risk_score < 60 else "neutral",
            "sparkline": [],
            "description": risks_data.get("score_general", {}).get("nivel", ""),
        },
    ]

    # ── Waterfall P&L ────────────────────────────────────────────────────────
    ing  = float(er_res.get("ingresos_operacionales", 0))
    cv   = float(er_res.get("costo_ventas", 0))
    mb   = ing - cv
    gadm = float(er_res.get("gastos_administracion", 0))
    gven = float(er_res.get("gastos_ventas", 0))
    gfin = float(er_res.get("gastos_financieros", 0))
    depr = float(er_res.get("depreciacion_amortizacion", 0))
    ebitda_val = mb - gadm - gven
    ebit   = ebitda_val - depr
    rdo    = float(er_res.get("resultado_neto", 0))

    waterfall = {
        "labels": ["Ventas", "− Costo Ventas", "= Margen Bruto",
                   "− G. Administración", "− G. Ventas", "= EBITDA",
                   "− G. Financieros", "= Resultado"],
        "values": [ing, -cv, mb, -gadm, -gven, ebitda_val, -gfin, rdo],
        "resumen": er_res,
    }

    # ── Situación Financiera ─────────────────────────────────────────────────
    situacion = _situacion_financiera(bg) if "error" not in bg else {}

    # ── Key Trends ───────────────────────────────────────────────────────────
    trend_periods = [v.get("periodo", "") for v in v_tend][-12:]
    if not trend_periods:
        trend_periods = [v.get("periodo", "") for v in er_tend][-12:]
    key_trends = {
        "periodos":    trend_periods,
        "ventas":      ventas_sp,
        "margen_bruto": mb_sp,
        "ebitda":      ebitda_sp,
        "resultado_neto": rn_sp,
    }

    # ── Compact Insights ─────────────────────────────────────────────────────
    from .insights_engine import compute_insights
    raw = compute_insights()[:6]
    EMOJI = {"positivo": "🟢", "negativo": "🔴", "neutro": "🟡"}
    compact_insights = [
        {
            "emoji":   EMOJI.get(i.get("impacto", "neutro"), "🟡"),
            "titulo":  (i.get("dato") or i.get("texto", "")[:40]),
            "texto":   i.get("texto", ""),
            "impacto": i.get("impacto", "neutro"),
            "categoria": i.get("categoria", ""),
        }
        for i in raw
    ]

    # ── Risk Center ──────────────────────────────────────────────────────────
    risk_center = {
        "score":    risks_data.get("score_general", {}),
        "criticos": risks_data.get("criticos", 0),
        "altos":    risks_data.get("altos", 0),
        "medios":   risks_data.get("medios", 0),
        "top_risks": _enrich_risks(risks_data.get("riesgos", [])[:5]),
    }

    # Extended KPIs (Phase 1 — Enterprise Evolution)
    dso_dpo = _compute_dso_dpo()
    roa_roe = _compute_roa_roe(bg if "error" not in bg else {}, er_res)
    yoy     = _compute_yoy(er_tend, v_tend, er.get("periodo_resumen"))

    extended_kpis = {
        "dso":          {"valor": dso_dpo["dso"],          "unit": "dias", "label": "DSO",          "description": "Dias Ventas Pendientes",  "tooltip": "CxC / (Ventas 90d / 90). Saludable < 30 dias"},
        "dpo":          {"valor": dso_dpo["dpo"],          "unit": "dias", "label": "DPO",          "description": "Dias Pago Proveedores",    "tooltip": "CxP / (Compras 90d / 90)"},
        "roa":          {"valor": roa_roe["roa"],          "unit": "%",    "label": "ROA",          "description": "Retorno sobre Activos",    "tooltip": "Resultado Neto / Activo Total x 100"},
        "roe":          {"valor": roa_roe["roe"],          "unit": "%",    "label": "ROE",          "description": "Retorno sobre Patrimonio", "tooltip": "Resultado Neto / Patrimonio x 100"},
        "debt_ratio":   {"valor": roa_roe["debt_ratio"],   "unit": "%",    "label": "Deuda/Activos","description": "Apalancamiento",           "tooltip": "Pasivo Total / Activo Total x 100. Saludable < 60%"},
        "equity_ratio": {"valor": roa_roe["equity_ratio"], "unit": "%",    "label": "Equity Ratio", "description": "Solidez patrimonial",      "tooltip": "Patrimonio / Activo Total x 100. Saludable > 40%"},
        "deuda_ebitda": {"valor": roa_roe["deuda_ebitda"], "unit": "x",    "label": "Deuda/EBITDA", "description": "Capacidad pago deuda",     "tooltip": "Pasivo Total / EBITDA. Saludable < 3x"},
        "cxc_balance":  dso_dpo["cxc_balance"],
        "cxp_balance":  dso_dpo["cxp_balance"],
    }

    # Aging CxC
    try:
        from .commercial_engine import compute_aging_cxc
        aging_cxc = compute_aging_cxc()
    except Exception:
        aging_cxc = {"buckets": [], "total_vencido": 0, "total_cxc": 0, "pct_vencido": 0}

    return {
        "strategic_kpis":       strategic_kpis,
        "extended_kpis":        extended_kpis,
        "yoy_comparison":       yoy,
        "aging_cxc":            aging_cxc,
        "waterfall":            waterfall,
        "situacion_financiera": situacion,
        "risk_center":          risk_center,
        "key_trends":           key_trends,
        "insights":             compact_insights,
        "data_quality":         compute_data_quality(),
        "periodo":              bg.get("periodo", ""),
    }


# ---------------------------------------------------------------------------
# Full KPI panel
# ---------------------------------------------------------------------------

def compute_all_kpis() -> dict:
    """
    Returns all KPI groups in a single call.
    Each group is computed independently — a failure in one module
    (e.g. ventas tables absent) does not break the others.
    """
    groups = [
        ("ventas",        kpi_ventas),
        ("margenes",      kpi_margenes),
        ("liquidez",      kpi_liquidez),
        ("endeudamiento", kpi_endeudamiento),
        ("inventario",    kpi_inventario),
        ("rrhh",          kpi_rrhh),
    ]
    result: dict = {}
    for key, fn in groups:
        try:
            result[key] = fn()
        except Exception as exc:
            logger.warning("KPI '%s' falló — módulo no disponible: %s", key, exc)
            result[key] = []
    return result
