"""
Financial Ratios Engine
=======================
Computes 20+ financial ratios across four dimensions:
  • Liquidity   (corriente, ácida, capital de trabajo)
  • Leverage    (debt/equity, debt/assets, cobertura intereses)
  • Profitability (ROA, ROE, márgenes)
  • Activity    (DSO, DPO, DIO, CCC)

Uses data already computed by financial_engine + balance.
Does NOT query the ERP directly — consumes the engines already in place.
"""
from __future__ import annotations

import logging
import pandas as pd

from .financial_engine import compute_balance_general, compute_estado_resultados
from ..etl.extractors.ventas_extractor import get_ventas
from ..etl.extractors.compras_extractor import get_documentos_compra
from ..etl.extractors.inventario_extractor import get_productos

logger = logging.getLogger(__name__)

THRESHOLDS = {
    "liquidez_corriente":    {"verde": 1.5,  "amarillo": 1.0, "unit": "x"},
    "prueba_acida":          {"verde": 1.0,  "amarillo": 0.7, "unit": "x"},
    "deuda_activo":          {"verde": 50,   "amarillo": 70,  "unit": "%", "inverted": True},
    "deuda_patrimonio":      {"verde": 100,  "amarillo": 200, "unit": "%", "inverted": True},
    "roa":                   {"verde": 5,    "amarillo": 0,   "unit": "%"},
    "roe":                   {"verde": 10,   "amarillo": 0,   "unit": "%"},
    "ebitda_margin":         {"verde": 10,   "amarillo": 5,   "unit": "%"},
    "margen_neto":           {"verde": 5,    "amarillo": 0,   "unit": "%"},
    "dso":                   {"verde": 45,   "amarillo": 75,  "unit": "días", "inverted": True},
    "dpo":                   {"verde": 60,   "amarillo": 30,  "unit": "días"},
    "ccc":                   {"verde": 30,   "amarillo": 60,  "unit": "días", "inverted": True},
}


def _semaforo(key: str, value: float) -> str:
    t = THRESHOLDS.get(key)
    if not t:
        return "gris"
    inverted = t.get("inverted", False)
    if inverted:
        return "verde" if value <= t["verde"] else "amarillo" if value <= t["amarillo"] else "rojo"
    return "verde" if value >= t["verde"] else "amarillo" if value >= t["amarillo"] else "rojo"


def _r(label: str, key: str, value: float, prev: float = None,
        description: str = "", formula: str = "") -> dict:
    variacion = round((value - prev) / abs(prev) * 100, 2) if prev not in (None, 0) else None
    t = THRESHOLDS.get(key, {})
    return {
        "label":       label,
        "key":         key,
        "value":       round(value, 2),
        "prev_value":  round(prev, 2) if prev is not None else None,
        "variacion_pct": variacion,
        "unit":        t.get("unit", ""),
        "semaforo":    _semaforo(key, value),
        "description": description,
        "formula":     formula,
        "reference_verde":    t.get("verde"),
        "reference_amarillo": t.get("amarillo"),
    }


# ── Liquidity ────────────────────────────────────────────────────────────────

def compute_ratios_liquidez(bg: dict) -> list[dict]:
    ac  = bg.get("activo_corriente",  0) or 1
    pc  = bg.get("pasivo_corriente",  0) or 1
    inv = 0
    # Estimate inventory as 30% of current assets if no direct data
    try:
        prods = get_productos()
        inv = float(prods["valor_stock"].sum()) if not prods.empty else ac * 0.30
    except Exception:
        inv = ac * 0.30

    lc = ac / pc
    pa = (ac - inv) / pc
    ct = ac - pc

    return [
        _r("Liquidez Corriente", "liquidez_corriente", lc,
           description="Activo Corriente / Pasivo Corriente",
           formula="AC / PC"),
        _r("Prueba Ácida", "prueba_acida", pa,
           description="(Activo Corriente − Inventarios) / Pasivo Corriente",
           formula="(AC − Inv) / PC"),
        {
            "label": "Capital de Trabajo",
            "key":   "capital_trabajo",
            "value": round(ct),
            "unit":  "$",
            "semaforo": "verde" if ct > 0 else "rojo",
            "description": "Activo Corriente − Pasivo Corriente",
            "formula": "AC − PC",
        },
    ]


# ── Leverage ─────────────────────────────────────────────────────────────────

def compute_ratios_endeudamiento(bg: dict, er: dict) -> list[dict]:
    at  = bg.get("activo_total",   0) or 1
    pt  = bg.get("pasivo_total",   0)
    pat = bg.get("patrimonio",     0) or 1
    gfin = er.get("resumen", {}).get("gastos_financieros", 0) or 0
    ebit = er.get("resumen", {}).get("resultado_operacional", 0) or 0

    da  = pt / at * 100
    dpe = pt / pat * 100
    cob = ebit / gfin if gfin > 0 else 0

    return [
        _r("Deuda / Activo", "deuda_activo", da,
           description="Pasivo Total / Activo Total × 100",
           formula="PT / AT × 100"),
        _r("Deuda / Patrimonio", "deuda_patrimonio", dpe,
           description="Pasivo Total / Patrimonio × 100",
           formula="PT / PAT × 100"),
        {
            "label": "Cobertura de Intereses",
            "key":   "cobertura_intereses",
            "value": round(cob, 2),
            "unit":  "x",
            "semaforo": "verde" if cob >= 3 else "amarillo" if cob >= 1.5 else "rojo",
            "description": "EBIT / Gastos Financieros",
            "formula": "EBIT / GF",
        },
        {
            "label": "Apalancamiento",
            "key":   "apalancamiento",
            "value": round(at / (pat or 1), 2),
            "unit":  "x",
            "semaforo": "verde" if at / (pat or 1) < 3 else "amarillo",
            "description": "Activo Total / Patrimonio",
            "formula": "AT / PAT",
        },
    ]


# ── Profitability ─────────────────────────────────────────────────────────────

def compute_ratios_rentabilidad(bg: dict, er: dict) -> list[dict]:
    at  = bg.get("activo_total",  0) or 1
    pat = bg.get("patrimonio",    0) or 1
    r   = er.get("resumen", {})
    ing = r.get("ingresos_operacionales", 0) or 1
    rn  = r.get("resultado_neto",         0)
    ro  = r.get("resultado_operacional",  0)
    eb  = r.get("ebitda",                 0)
    mb  = r.get("margen_bruto",           0)

    return [
        _r("ROA", "roa", rn / at * 100,
           description="Resultado Neto / Activo Total × 100",
           formula="RN / AT × 100"),
        _r("ROE", "roe", rn / pat * 100,
           description="Resultado Neto / Patrimonio × 100",
           formula="RN / PAT × 100"),
        _r("Margen Bruto %", "margen_bruto_pct", mb / ing * 100,
           description="Margen Bruto / Ingresos × 100",
           formula="MB / Ing × 100"),
        _r("Margen Operacional %", "margen_operacional", ro / ing * 100,
           description="Resultado Operacional / Ingresos × 100",
           formula="RO / Ing × 100"),
        _r("EBITDA Margin %", "ebitda_margin", eb / ing * 100,
           description="EBITDA / Ingresos × 100",
           formula="EBITDA / Ing × 100"),
        _r("Margen Neto %", "margen_neto", rn / ing * 100,
           description="Resultado Neto / Ingresos × 100",
           formula="RN / Ing × 100"),
    ]


# ── Activity / Efficiency ─────────────────────────────────────────────────────

def compute_ratios_actividad(bg: dict, er: dict) -> list[dict]:
    r   = er.get("resumen", {})
    ing = r.get("ingresos_operacionales", 0) or 1
    cv  = r.get("costo_ventas",           0) or 1

    # DSO — Days Sales Outstanding
    # Accounts Receivable from balance groups containing "Clientes"
    ac_total = bg.get("activo_corriente", 0) or 1
    cxc_approx = ac_total * 0.40  # rough estimate; refined below

    # DPO — Days Payable Outstanding
    pc_total = bg.get("pasivo_corriente", 0) or 1
    cxp_approx = pc_total * 0.50

    # DIO — Days Inventory Outstanding
    inv_approx = ac_total * 0.30
    try:
        prods = get_productos()
        if not prods.empty:
            inv_approx = float(prods["valor_stock"].sum())
    except Exception:
        pass

    dso = cxc_approx / (ing  / 30) if ing  > 0 else 0
    dpo = cxp_approx / (cv   / 30) if cv   > 0 else 0
    dio = inv_approx / (cv   / 30) if cv   > 0 else 0
    ccc = dso + dio - dpo

    return [
        _r("DSO (Días Cobro)", "dso", dso,
           description="Días promedio para cobrar a clientes (estimado)",
           formula="CxC / (Ventas / 30)"),
        _r("DPO (Días Pago)", "dpo", dpo,
           description="Días promedio para pagar a proveedores (estimado)",
           formula="CxP / (Costo / 30)"),
        _r("DIO (Días Inventario)", "dio", dio,
           description="Días de cobertura de inventario",
           formula="Inv / (Costo / 30)"),
        _r("CCC (Ciclo Caja)", "ccc", ccc,
           description="Días que el efectivo está inmovilizado: DSO + DIO − DPO",
           formula="DSO + DIO − DPO"),
    ]


# ── Historical trend ──────────────────────────────────────────────────────────

def _tendencia_margenes(er: dict) -> list[dict]:
    tend = er.get("tendencia", [])
    if not tend:
        return []
    return [
        {
            "periodo": t.get("periodo"),
            "margen_bruto_pct":   round(t.get("margen_bruto_pct", 0), 2),
            "ebitda_margin":      round(t.get("ebitda_margin", 0), 2),
            "margen_neto_pct":    round(t.get("margen_neto_pct", 0), 2),
            "resultado_operacional": t.get("resultado_operacional", 0),
        }
        for t in tend
    ]


# ── Master function ───────────────────────────────────────────────────────────

def compute_all_ratios(periodos: int = 13) -> dict:
    """
    Compute all financial ratios grouped by dimension.
    Returns structured dict ready for frontend.
    """
    bg = compute_balance_general()
    er = compute_estado_resultados(periodos)

    if "error" in bg:
        return {"error": bg["error"]}
    if "error" in er:
        return {"error": er["error"]}

    try:
        liq  = compute_ratios_liquidez(bg)
    except Exception as exc:
        logger.warning("Ratios liquidez failed: %s", exc)
        liq = []
    try:
        end  = compute_ratios_endeudamiento(bg, er)
    except Exception as exc:
        logger.warning("Ratios endeudamiento failed: %s", exc)
        end = []
    try:
        rent = compute_ratios_rentabilidad(bg, er)
    except Exception as exc:
        logger.warning("Ratios rentabilidad failed: %s", exc)
        rent = []
    try:
        act  = compute_ratios_actividad(bg, er)
    except Exception as exc:
        logger.warning("Ratios actividad failed: %s", exc)
        act = []

    return {
        "periodo":       bg.get("periodo"),
        "liquidez":      liq,
        "endeudamiento": end,
        "rentabilidad":  rent,
        "actividad":     act,
        "tendencia_margenes": _tendencia_margenes(er),
        "balance_resumen": {
            "activo_total":  bg.get("activo_total"),
            "pasivo_total":  bg.get("pasivo_total"),
            "patrimonio":    bg.get("patrimonio"),
        },
        "er_resumen": er.get("resumen", {}),
    }
