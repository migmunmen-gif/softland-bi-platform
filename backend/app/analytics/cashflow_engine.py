"""
Cash Flow Engine — Indirect Method
====================================
Constructs a Statement of Cash Flows using the INDIRECT METHOD:

  Operating Activities:
    Net Result
    + Depreciation & Amortization (non-cash add-back)
    ± Change in Accounts Receivable
    ± Change in Inventory
    ± Change in Accounts Payable
    ± Other working-capital items
    = Net Cash from Operations

  Investing Activities:
    ± Fixed Asset purchases/disposals (CAPEX)
    = Net Cash from Investing

  Financing Activities:
    ± Long-term debt changes
    ± Equity changes
    = Net Cash from Financing

  Net Change in Cash = Op + Inv + Fin
  Ending Cash = Opening Cash + Net Change

Falls back to EBITDA-proxy if movement data is insufficient.
Does NOT replace the existing cashflow endpoint — adds a new one.
"""
from __future__ import annotations

import logging
import pandas as pd

from ..etl.extractors.contabilidad_extractor import get_movimientos, get_plan_cuentas
from .financial_engine import compute_estado_resultados
from .account_mapping_service import get_mapping_df

logger = logging.getLogger(__name__)


def _saldo_cat(df: pd.DataFrame, codes: list, tipo_int: int) -> float:
    sub = df[df["cod_cuenta"].isin(codes)]
    if sub.empty:
        return 0.0
    if tipo_int in (1, 5):
        return float((sub["debe"] - sub["haber"]).sum())
    return float((sub["haber"] - sub["debe"]).sum())


def _get_codes_by_group(mapping: pd.DataFrame, exec_group: str) -> list:
    return mapping[mapping["executive_group"] == exec_group]["account_code"].tolist()


def _get_codes_by_cat1(mapping: pd.DataFrame, cat1: str) -> list:
    return mapping[mapping["category_level_1"] == cat1]["account_code"].tolist()


def _get_codes_by_cftype(mapping: pd.DataFrame, cf_type: str) -> list:
    return mapping[mapping["cashflow_type"] == cf_type]["account_code"].tolist()


def compute_cashflow_indirect(meses: int = 13) -> dict:
    """
    Build indirect-method cash flow statement.
    Returns structured dict with three activity sections.
    """
    er = compute_estado_resultados(meses)
    if "error" in er:
        return {"error": er["error"], "metodo": "indirecto"}

    mapping = get_mapping_df()
    mov = get_movimientos(meses)

    if mov.empty:
        return {"error": "Sin datos contables", "metodo": "indirecto"}

    r = er.get("resumen", {})
    tend = er.get("tendencia", [])

    # ── If we don't have mapping, fall back to EBITDA-based estimate ────
    if mapping.empty:
        return _ebitda_fallback(r, tend)

    all_periods = sorted(mov["periodo"].unique())
    if len(all_periods) < 2:
        return _ebitda_fallback(r, tend)

    latest  = all_periods[-1]
    prev    = all_periods[-2]

    mov_now  = mov[mov["periodo"] == latest]
    mov_prev = mov[mov["periodo"] == prev]

    # ─────────────────────────────────────────────────────────────────────
    # OPERATING ACTIVITIES
    # ─────────────────────────────────────────────────────────────────────
    resultado_neto = r.get("resultado_neto", 0)
    depreciacion   = r.get("otros_egresos", 0) * 0  # from income statement

    # Try to get D&A directly from accounts flagged as depreciation
    depr_codes = mapping[
        mapping["executive_group"].isin(["Depreciación", "Depreciación Acumulada"])
    ]["account_code"].tolist()
    if depr_codes:
        depr_mov = mov_now[mov_now["cod_cuenta"].isin(depr_codes)]
        depreciacion = abs(float((depr_mov["debe"] - depr_mov["haber"]).sum())) if not depr_mov.empty else 0.0
    else:
        # Use D&A from income statement if mapped
        depreciacion = r.get("gastos_administracion", 0) * 0.05  # rough fallback

    # Working capital changes (current period vs previous period)
    def delta_balance(group: str, tipo_int: int) -> float:
        codes = _get_codes_by_group(mapping, group)
        if not codes:
            return 0.0
        now_s  = abs(_saldo_cat(mov_now,  codes, tipo_int))
        prev_s = abs(_saldo_cat(mov_prev, codes, tipo_int))
        # For assets: increase = uses cash (negative); decrease = source
        # For liabilities: increase = source (positive); decrease = uses cash
        if tipo_int == 1:
            return -(now_s - prev_s)  # asset ↑ = cash used
        else:
            return (now_s - prev_s)   # liability ↑ = cash generated

    delta_clientes     = delta_balance("Clientes",     1)
    delta_doc_cobrar   = delta_balance("Documentos por Cobrar", 1)
    delta_inventarios  = delta_balance("Inventarios",  1)
    delta_otros_ac     = delta_balance("Otros Activos Corrientes", 1)
    delta_proveedores  = delta_balance("Proveedores",  2)
    delta_remuneraciones = delta_balance("Remuneraciones", 2)
    delta_impuestos_p  = delta_balance("Impuestos por Pagar", 2)
    delta_otros_pc     = delta_balance("Acreedores Varios", 2)

    op_items = [
        {"concepto": "Resultado Neto del Ejercicio",        "monto": round(resultado_neto), "tipo": "base"},
        {"concepto": "+ Depreciación y Amortización",       "monto": round(depreciacion),   "tipo": "ajuste"},
        {"concepto": "± Variación en Clientes",             "monto": round(delta_clientes), "tipo": "capital_trabajo"},
        {"concepto": "± Variación en Doc. por Cobrar",      "monto": round(delta_doc_cobrar), "tipo": "capital_trabajo"},
        {"concepto": "± Variación en Inventarios",          "monto": round(delta_inventarios), "tipo": "capital_trabajo"},
        {"concepto": "± Variación en Proveedores",          "monto": round(delta_proveedores), "tipo": "capital_trabajo"},
        {"concepto": "± Variación en Remuneraciones",       "monto": round(delta_remuneraciones), "tipo": "capital_trabajo"},
        {"concepto": "± Variación en Impuestos por Pagar",  "monto": round(delta_impuestos_p), "tipo": "capital_trabajo"},
        {"concepto": "± Otros Activos Corrientes",          "monto": round(delta_otros_ac), "tipo": "capital_trabajo"},
    ]
    total_operacion = sum(i["monto"] for i in op_items)

    # ─────────────────────────────────────────────────────────────────────
    # INVESTING ACTIVITIES
    # ─────────────────────────────────────────────────────────────────────
    def delta_nc_asset(group: str) -> float:
        codes = _get_codes_by_group(mapping, group)
        if not codes:
            return 0.0
        now_s  = abs(_saldo_cat(mov_now,  codes, 1))
        prev_s = abs(_saldo_cat(mov_prev, codes, 1))
        return -(now_s - prev_s)  # increase in fixed assets = cash used

    capex_items = []
    for grp in ["Equipos y Maquinaria", "Vehículos", "Propiedades", "Intangibles", "Otros Activos Fijos"]:
        d = delta_nc_asset(grp)
        if d != 0:
            capex_items.append({"concepto": f"± {grp}", "monto": round(d), "tipo": "inversion"})

    total_inversion = sum(i["monto"] for i in capex_items) if capex_items else 0

    # ─────────────────────────────────────────────────────────────────────
    # FINANCING ACTIVITIES
    # ─────────────────────────────────────────────────────────────────────
    def delta_fin_liability(group: str) -> float:
        codes = _get_codes_by_group(mapping, group)
        if not codes:
            return 0.0
        now_s  = abs(_saldo_cat(mov_now,  codes, 2))
        prev_s = abs(_saldo_cat(mov_prev, codes, 2))
        return now_s - prev_s  # liability ↑ = cash in

    fin_items = []
    for grp in ["Obligaciones Bancarias CP", "Obligaciones LP", "Leasing", "Hipotecas"]:
        d = delta_fin_liability(grp)
        if d != 0:
            fin_items.append({"concepto": f"± {grp}", "monto": round(d), "tipo": "financiamiento"})

    # Capital changes
    cap_codes = _get_codes_by_group(mapping, "Capital")
    if cap_codes:
        d_cap = abs(_saldo_cat(mov_now, cap_codes, 3)) - abs(_saldo_cat(mov_prev, cap_codes, 3))
        if d_cap != 0:
            fin_items.append({"concepto": "± Variación de Capital", "monto": round(d_cap), "tipo": "financiamiento"})

    total_financiamiento = sum(i["monto"] for i in fin_items) if fin_items else 0

    # ─────────────────────────────────────────────────────────────────────
    # CASH POSITION
    # ─────────────────────────────────────────────────────────────────────
    caja_codes = _get_codes_by_group(mapping, "Caja") + _get_codes_by_group(mapping, "Bancos")
    caja_final = abs(_saldo_cat(mov_now,  caja_codes, 1)) if caja_codes else 0
    caja_ini   = abs(_saldo_cat(mov_prev, caja_codes, 1)) if caja_codes else 0

    variacion_caja = total_operacion + total_inversion + total_financiamiento

    # ── Historical evolution ─────────────────────────────────────────────
    evolucion = _evolucion_flujo(tend)

    return {
        "metodo":        "indirecto",
        "periodo_actual": latest,
        "periodo_anterior": prev,
        "actividades_operacion": {
            "items": op_items,
            "total": round(total_operacion),
        },
        "actividades_inversion": {
            "items": capex_items if capex_items else [
                {"concepto": "Sin movimientos de inversión en el período", "monto": 0, "tipo": "inversion"}
            ],
            "total": round(total_inversion),
        },
        "actividades_financiamiento": {
            "items": fin_items if fin_items else [
                {"concepto": "Sin movimientos de financiamiento en el período", "monto": 0, "tipo": "financiamiento"}
            ],
            "total": round(total_financiamiento),
        },
        "variacion_caja":   round(variacion_caja),
        "caja_inicial":     round(caja_ini),
        "caja_final":       round(caja_final),
        "evolucion_flujo":  evolucion,
        "fuente":           "movimientos_contables",
    }


def _ebitda_fallback(r: dict, tend: list) -> dict:
    """Simple fallback when mapping table is unavailable."""
    ebitda = r.get("ebitda", 0)
    gfin   = r.get("gastos_financieros", 0)
    evolucion = _evolucion_flujo(tend)

    return {
        "metodo": "estimado_ebitda",
        "actividades_operacion": {
            "items": [
                {"concepto": "EBITDA (proxy flujo operacional)", "monto": round(ebitda), "tipo": "base"},
                {"concepto": "− Gastos Financieros", "monto": round(-gfin), "tipo": "ajuste"},
            ],
            "total": round(ebitda - gfin),
        },
        "actividades_inversion":    {"items": [], "total": 0},
        "actividades_financiamiento":{"items": [], "total": 0},
        "variacion_caja": round(ebitda - gfin),
        "caja_inicial": 0,
        "caja_final":   0,
        "evolucion_flujo": evolucion,
        "fuente": "estimado_ebitda",
        "nota": "Clasificación de cuentas pendiente. Sincronice el mapeo de cuentas para flujo real.",
    }


def _evolucion_flujo(tend: list) -> list:
    """Build monthly cash flow evolution from P&L trend (EBITDA proxy)."""
    rows = []
    for t in tend:
        eb = t.get("ebitda", 0) or 0
        gf = t.get("gastos_financieros", 0) or 0
        rows.append({
            "periodo":           t.get("periodo"),
            "ebitda":            round(eb),
            "gastos_financieros": round(gf),
            "flujo_estimado":    round(eb - gf),
        })
    return rows
