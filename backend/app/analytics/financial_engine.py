"""
Financial Engine — computes Balance General, Estado de Resultados,
Flujo de Caja, EBITDA, ratios financieros and trend analysis.

All calculations are performed from real Softland ERP data via the ETL extractors.
Uses Chilean account type conventions:
  1 = Activo       (debit-balance: saldo = Debe - Haber)
  2 = Pasivo       (credit-balance: saldo = Haber - Debe)
  3 = Patrimonio   (credit-balance: saldo = Haber - Debe)
  4 = Ingreso      (credit-balance: saldo = Haber - Debe)
  5 = Egreso/Costo (debit-balance: saldo = Debe - Haber)
"""
from __future__ import annotations

import logging
from typing import Optional
import pandas as pd
import numpy as np

from ..etl.extractors.contabilidad_extractor import (
    get_movimientos, get_plan_cuentas, get_flujo_efectivo
)

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Account type → financial statement category
# ---------------------------------------------------------------------------

def _classify_account(cod: str, tipo: int, nom: str = "", tipo_raw: str = "") -> str:
    """
    Maps (account_code, tipo_int, description, raw_tipo_text) → category string.

    Classification order (most-specific wins):
      1. tipo_raw contains explicit corriente/no-corriente text
      2. Account-code prefix (handles dot-, dash-, and digit-only formats)
      3. Description keywords (fallback when prefix doesn't match)
    """
    c = str(cod).strip()
    nom_u = str(nom).upper()
    tipo_r = str(tipo_raw).upper().strip()

    # ── 1. ACTIVO ──────────────────────────────────────────────────────
    if tipo == 1:
        if "NO CORRIENTE" in tipo_r or "FIJO" in tipo_r:
            return "activo_no_corriente"
        if "CORRIENTE" in tipo_r:
            return "activo_corriente"
        # code-prefix heuristics (dot, dash, and plain-numeric formats)
        ac_pfx = ("1.1", "1-1", "11", "1.0", "1-0", "10")
        nc_pfx = ("1.2", "1-2", "12", "1.3", "1-3", "13",
                  "1.4", "1-4", "14", "1.5", "1-5", "15")
        if any(c.startswith(p) for p in ac_pfx): return "activo_corriente"
        if any(c.startswith(p) for p in nc_pfx): return "activo_no_corriente"
        # description keywords
        nc_kw = ("FIJO", "INTANGIBLE", "INVERSIÓN", "INVERSION", "PLANTA",
                 "EQUIPO", "TERRENO", "EDIFICIO", "VEHÍCULO", "VEHICULO",
                 "DEPRECIA", "LARGO PLAZO", "NO CORRIENTE", "L/P")
        if any(k in nom_u for k in nc_kw): return "activo_no_corriente"
        return "activo_corriente"   # safe default

    # ── 2. PASIVO ──────────────────────────────────────────────────────
    if tipo == 2:
        # Safety: code 2-3-xx is PATRIMONIO in the traditional Chilean plan
        # (Pasivo+Patrimonio share PCTIPO='P'). Route it correctly.
        if c.startswith(("2-3", "2.3")):
            return "patrimonio"
        if "NO CORRIENTE" in tipo_r or "LARGO PLAZO" in tipo_r:
            return "pasivo_no_corriente"
        if "CORRIENTE" in tipo_r:
            return "pasivo_corriente"
        pc_pfx = ("2.1", "2-1", "21", "2.0", "2-0", "20")
        # 2.3/2-3 removed — that's Patrimonio, not Pasivo No Corriente
        nc_pfx = ("2.2", "2-2", "22", "2.4", "2-4", "24")
        if any(c.startswith(p) for p in pc_pfx): return "pasivo_corriente"
        if any(c.startswith(p) for p in nc_pfx): return "pasivo_no_corriente"
        nc_kw = ("LARGO PLAZO", "L/P", "HIPOTECA", "NO CORRIENTE")
        if any(k in nom_u for k in nc_kw): return "pasivo_no_corriente"
        return "pasivo_corriente"   # safe default

    # ── 3. PATRIMONIO ──────────────────────────────────────────────────
    if tipo == 3:
        return "patrimonio"

    # ── 4. INGRESO ─────────────────────────────────────────────────────
    if tipo == 4:
        nop_pfx = ("4.2", "4-2", "42", "4.9", "4-9", "49")
        if any(c.startswith(p) for p in nop_pfx): return "ingresos_no_operacionales"
        nop_kw = ("NO OPERAT", "FINANCIERO", "INTERÉS", "INTERES",
                  "DIVIDENDO", "RECUPERO", "DIFERENCIA DE CAMBIO",
                  "CORRECCIÓN MONETARIA", "RESULTADO NO")
        if any(k in nom_u for k in nop_kw): return "ingresos_no_operacionales"
        return "ingresos_operacionales"

    # ── 5. GASTO / EGRESO / COSTO ──────────────────────────────────────
    if tipo == 5:
        # Impuesto a la renta: línea propia BAJO el resultado operativo (no es
        # gasto de administración ni afecta EBITDA). Debe ir primero.
        if (c.startswith(("4-2-09", "4.2.09", "5-9", "6-9"))
                or any(k in nom_u for k in ("IMPUESTO RENTA", "IMPTO RENTA",
                                            "IMPUESTO A LA RENTA", "RENTA PAGADO",
                                            "PRIMERA CATEG"))):
            return "impuesto_renta"
        # Resultado por unidad de reajuste / corrección monetaria (no operacional)
        # Acotado al grupo 4-2-08 (sus cuentas son C.M. * y Resultados por Reajustes).
        if (c.startswith(("4-2-08", "4.2.08"))
                or "UNIDAD DE REAJUSTE" in nom_u or "UNIDADES DE REAJUSTE" in nom_u):
            return "resultado_reajuste"
        cv_pfx  = ("5.1", "5-1", "51", "6.1", "6-1", "61", "6.0", "6-0", "60")
        adm_pfx = ("5.2", "5-2", "52", "6.2", "6-2", "62")
        ven_pfx = ("5.3", "5-3", "53", "6.3", "6-3", "63")
        fin_pfx = ("5.4", "5-4", "54", "6.4", "6-4", "64")
        dep_pfx = ("5.5", "5-5", "55", "6.5", "6-5", "65")
        if any(c.startswith(p) for p in cv_pfx):  return "costo_ventas"
        if any(c.startswith(p) for p in adm_pfx): return "gastos_administracion"
        if any(c.startswith(p) for p in ven_pfx): return "gastos_ventas"
        if any(c.startswith(p) for p in fin_pfx): return "gastos_financieros"
        if any(c.startswith(p) for p in dep_pfx): return "depreciacion_amortizacion"
        # description-keyword fallback (most specific first)
        if any(k in nom_u for k in ("DEPRECIA", "AMORTIZA")):
            return "depreciacion_amortizacion"
        if any(k in nom_u for k in ("FINANCIERO", "INTERÉS", "INTERES",
                                     "DIFERENCIA CAMBIO", "COMISIÓN BANCO")):
            return "gastos_financieros"
        if any(k in nom_u for k in ("COSTO", "MANO DE OBRA", "MATERIALES",
                                     "MATERIA PRIMA", "MERCADERÍA", "MERCADERIA")):
            return "costo_ventas"
        if any(k in nom_u for k in ("PUBLICIDAD", "MARKETING", "FLETE VENTA",
                                     "COMISIÓN VENTA", "COMISION VENTA")):
            return "gastos_ventas"
        if any(k in nom_u for k in ("ADMINISTR", "REMUNERAC", "HONORARIO",
                                     "SUELDO", "ARRIENDO", "SEGURO",
                                     "SERVICIOS BÁS", "TELÉFONO", "TELEFONO",
                                     "AGUA", " LUZ ", "IMPUESTO")):
            return "gastos_administracion"
        return "otros_egresos"

    return "sin_clasificar"


def _saldo(df: pd.DataFrame, tipo: int) -> float:
    """Compute the natural balance for a given account type."""
    if tipo in (1, 5):  # debit-normal
        return float((df["debe"] - df["haber"]).sum())
    return float((df["haber"] - df["debe"]).sum())  # credit-normal


# ---------------------------------------------------------------------------
# Balance General
# ---------------------------------------------------------------------------

def compute_balance_general(periodos: int = 1) -> dict:
    """
    Returns Balance General for the most recent completed period.

    IMPORTANT — CWSalDetCta vs CWMOVIM:
    • CWSalDetCta stores accumulated account *balances* per period
      → filter to latest period gives the correct balance sheet.
    • CWMOVIM stores individual *journal-entry movements* (flujos)
      → must accumulate ALL movements to obtain the balance sheet.
      Filtering to just one period would give only that period's flow.

    When CWSalDetCta is absent we fetch all movements (9 999 months)
    so the period filter resolves to something like year 1200, effectively
    returning every row in the table, and we sum them all.
    """
    from ..etl.extractors.base_extractor import table_exists as _te
    use_all_movements = not _te("CWSalDetCta")

    mov = get_movimientos(9999 if use_all_movements else periodos + 1)
    if mov.empty:
        return {"error": "Sin datos contables disponibles."}

    plan = get_plan_cuentas()
    tipo_raw_map: dict = {}
    if not plan.empty:
        tipo_map = dict(zip(plan["cod_cuenta"], plan["tipo_cuenta"]))
        mov["tipo_cuenta"] = mov["cod_cuenta"].map(tipo_map).fillna(mov["tipo_cuenta"])
        # Keep original text for corriente/no-corriente hinting
        if "tipo_cuenta" in plan.columns:
            tipo_raw_map = dict(zip(plan["cod_cuenta"],
                                    plan.get("tipo_raw", pd.Series(dtype=str))))

    latest_periodo = mov["periodo"].max()

    # Accumulate ALL movements for true balance sheet; or use latest only when
    # CWSalDetCta provides period-end balances directly.
    df = mov.copy() if use_all_movements else mov[mov["periodo"] == latest_periodo].copy()

    df["categoria"] = df.apply(
        lambda r: _classify_account(
            r["cod_cuenta"],
            int(r["tipo_cuenta"]),
            str(r.get("nom_cuenta", "")),
            tipo_raw_map.get(r["cod_cuenta"], ""),
        ),
        axis=1,
    )

    def agg(cat: str, tipo: int) -> float:
        sub = df[df["categoria"] == cat]
        return abs(_saldo(sub, tipo)) if not sub.empty else 0.0

    ac  = agg("activo_corriente", 1)
    anc = agg("activo_no_corriente", 1)
    pc  = agg("pasivo_corriente", 2)
    pnc = agg("pasivo_no_corriente", 2)
    pat = agg("patrimonio", 3)

    # ── Resultado del Ejercicio ─────────────────────────────────────────────
    # Computed from tipos 4 (Ingresos) y 5 (Gastos/Egresos) of the current year.
    # This is always shown separately from Patrimonio in Chilean PCGA balance.
    # We compute it from P&L to avoid double-counting if there is also a
    # tipo=3 "Resultado del Ejercicio" account (we detect and subtract it from pat).
    pnl_df = mov[mov["tipo_cuenta"].isin({4, 5})].copy()
    if not pnl_df.empty:
        anio_latest = int(str(latest_periodo)[:4]) if latest_periodo else 0
        # Filter P&L to current year (tipos 4/5 are cumulative Jan→period)
        pnl_year = pnl_df[pnl_df["anio"] == anio_latest] if "anio" in pnl_df.columns else pnl_df
        ing  = float((pnl_year["haber"] - pnl_year["debe"]).where(pnl_year["tipo_cuenta"] == 4, 0).sum())
        egr  = float((pnl_year["debe"] - pnl_year["haber"]).where(pnl_year["tipo_cuenta"] == 5, 0).sum())
        resultado = ing - egr
    else:
        resultado = 0.0

    # Detect if "Resultado del Ejercicio" is already a tipo=3 account inside pat
    # (avoid double-count). Check by name.
    pat_rdo_mask = df["categoria"] == "patrimonio"
    rdo_kw = ("RESULTADO DEL EJERC", "RESULTADO EJERC", "RESULTADO DEL AÑO",
               "RESULTADO DEL ANO", "UTILIDAD DEL EJERC", "PERDIDA DEL EJERC")
    if pat_rdo_mask.any() and "nom_cuenta" in df.columns:
        rdo_in_pat = df[pat_rdo_mask]["nom_cuenta"].str.upper().apply(
            lambda n: any(k in n for k in rdo_kw)
        ).any()
    else:
        rdo_in_pat = False

    # If resultado already lives inside pat, don't double-add
    resultado_display = 0.0 if rdo_in_pat else round(resultado)

    return {
        "periodo":              latest_periodo,
        "activo_corriente":     round(ac),
        "activo_no_corriente":  round(anc),
        "activo_total":         round(ac + anc),
        "pasivo_corriente":     round(pc),
        "pasivo_no_corriente":  round(pnc),
        "pasivo_total":         round(pc + pnc),
        "patrimonio":           round(pat),
        "resultado_ejercicio":  resultado_display,
        "patrimonio_total":     round(pat + resultado_display),
        "pasivo_patrimonio":    round(pc + pnc + pat + resultado_display),
        # Audit: difference should be < 1 peso if accounts are well classified
        "cuadre_diferencia":    round(abs((ac + anc) - (pc + pnc + pat + resultado_display))),
    }


# ---------------------------------------------------------------------------
# Estado de Resultados
# ---------------------------------------------------------------------------

def compute_estado_resultados(periodos: int = 13) -> dict:
    """
    Returns income statement summary per period (last N months).
    """
    mov = get_movimientos(periodos)
    if mov.empty:
        return {"error": "Sin datos contables disponibles."}

    plan = get_plan_cuentas()
    if not plan.empty:
        tipo_map = dict(zip(plan["cod_cuenta"], plan["tipo_cuenta"]))
        mov["tipo_cuenta"] = mov["cod_cuenta"].map(tipo_map).fillna(mov["tipo_cuenta"])

    mov["categoria"] = mov.apply(
        lambda r: _classify_account(
            r["cod_cuenta"],
            int(r["tipo_cuenta"]),
            str(r.get("nom_cuenta", "")),
        ),
        axis=1,
    )

    def periodo_agg(grp):
        def s(cat, tipo):
            sub = grp[grp["categoria"] == cat]
            return abs(_saldo(sub, tipo)) if not sub.empty else 0.0

        ing_op  = s("ingresos_operacionales", 4)
        cv      = s("costo_ventas", 5)
        gadm    = s("gastos_administracion", 5)
        gven    = s("gastos_ventas", 5)
        gfin    = s("gastos_financieros", 5)
        depr    = s("depreciacion_amortizacion", 5)
        otros   = s("otros_egresos", 5)          # ← unclassified expenses
        reaj    = s("resultado_reajuste", 5)     # ← resultado por unidad de reajuste (4-2-08)
        # Impuesto = movimiento de la PROVISIÓN IMPUESTO RENTA (2-1-09, pasivo):
        # el aumento de la provisión (haber−debe) es el gasto por impuesto del período.
        prov = grp[grp["cod_cuenta"].astype(str).str.startswith("2-1-09")]
        imp  = float((prov["haber"] - prov["debe"]).sum()) if not prov.empty else 0.0
        ing_nop = s("ingresos_no_operacionales", 4)

        margen  = ing_op - cv
        # EBIT = Margen Bruto − all opex (NO incluye impuesto ni reajuste)
        res_op  = margen - gadm - gven - depr - otros
        # EBITDA = EBIT + D&A (add back non-cash charge)
        ebitda  = res_op + depr
        # Resultado antes de impuesto, reajuste e impuesto → resultado del ejercicio
        res_aii  = res_op - gfin + ing_nop
        res_neto = res_aii - reaj - imp

        return pd.Series({
            "ingresos_operacionales":  round(ing_op),
            "costo_ventas":            round(cv),
            "margen_bruto":            round(margen),
            "margen_bruto_pct":        round(margen  / ing_op * 100, 2) if ing_op > 0 else 0,
            "gastos_administracion":   round(gadm),
            "gastos_ventas":           round(gven),
            "otros_egresos":           round(otros),
            "resultado_operacional":   round(res_op),
            "ebitda":                  round(ebitda),
            "ebitda_margin":           round(ebitda  / ing_op * 100, 2) if ing_op > 0 else 0,
            "gastos_financieros":      round(gfin),
            "ingresos_no_operacionales": round(ing_nop),
            "resultado_antes_impuesto": round(res_aii),
            "resultado_reajuste":      round(reaj),
            "impuesto_renta":          round(imp),
            "resultado_neto":          round(res_neto),
            "margen_neto_pct":         round(res_neto / ing_op * 100, 2) if ing_op > 0 else 0,
        })

    by_period = mov.groupby("periodo").apply(periodo_agg).reset_index()
    by_period = by_period.sort_values("periodo")

    # ── Elegir el período del RESUMEN (tarjetas KPI) ─────────────────────────
    # El último período suele ser el mes en curso, donde las VENTAS ya están
    # registradas pero los COSTOS (inventario/compras) se cargan con rezago.
    # Eso produce un Margen Bruto irreal (~100%). Para las tarjetas se usa el
    # último período "completo": ingresos > 0 y un ratio de costo coherente con
    # la mediana histórica (al menos la mitad del costo típico del negocio).
    resumen = {}
    if not by_period.empty:
        ratios = [
            (r["costo_ventas"] / r["ingresos_operacionales"])
            for _, r in by_period.iterrows()
            if (r["ingresos_operacionales"] or 0) > 0
        ]
        ratios_pos = [x for x in ratios if x > 0]
        mediana = float(np.median(ratios_pos)) if ratios_pos else 0.0
        umbral  = mediana * 0.5  # al menos la mitad del costo típico

        def _completo(r) -> bool:
            ing = r["ingresos_operacionales"] or 0
            cv  = r["costo_ventas"] or 0
            if ing <= 0:
                return False
            if mediana <= 0:          # sin info de costos en ningún período
                return True
            return (cv / ing) >= umbral

        completos = by_period[by_period.apply(_completo, axis=1)]
        fuente = completos if not completos.empty else by_period
        resumen = fuente.iloc[-1].to_dict()

    return {
        "resumen": resumen,
        "periodo_resumen": resumen.get("periodo"),
        "ultimo_periodo": by_period.iloc[-1]["periodo"] if not by_period.empty else None,
        "tendencia": by_period.to_dict(orient="records"),
    }


# ---------------------------------------------------------------------------
# Horizontal & Vertical Analysis
# ---------------------------------------------------------------------------

def compute_estado_resultados_ytd(anio: int, mes: Optional[int] = None) -> dict:
    """
    YTD accumulated P&L: January through `mes` of `anio`.
    Correct for BS accounts with annual adjustments:
    - Provisión Impuesto Renta (2-1-09): acumulated haber-debe = impuesto del año
    - Reajuste (4-2-08): accumulated flow = corrección monetaria anual
    """
    mov_all = get_movimientos(28)
    if mov_all.empty:
        return {"error": "Sin datos contables disponibles."}

    plan = get_plan_cuentas()
    if not plan.empty:
        tipo_map = dict(zip(plan["cod_cuenta"], plan["tipo_cuenta"]))
        mov_all["tipo_cuenta"] = mov_all["cod_cuenta"].map(tipo_map).fillna(mov_all["tipo_cuenta"])

    yr_str = str(anio)
    year_periods = sorted(
        p for p in mov_all["periodo"].unique()
        if str(p).startswith(yr_str) and not str(p).endswith("00")
    )
    if not year_periods:
        return {"error": f"Sin datos contables para el año {anio}."}

    if mes is None:
        target = year_periods[-1]
        mes = int(str(target)[4:6])
    else:
        target = f"{anio}{mes:02d}"

    ytd_periods = [p for p in year_periods if str(p) <= str(target)]
    if not ytd_periods:
        return {"error": f"Sin datos hasta {anio}-{mes:02d}."}

    # Pre-classify all P&L movements for the year in one pass
    pnl_all = mov_all[
        mov_all["periodo"].isin(ytd_periods) &
        mov_all["tipo_cuenta"].isin({4, 5})
    ].copy()
    pnl_all["categoria"] = pnl_all.apply(
        lambda r: _classify_account(
            r["cod_cuenta"], int(r["tipo_cuenta"]), str(r.get("nom_cuenta", ""))
        ),
        axis=1,
    )

    # Provisión impuesto renta (BS account): accumulated haber-debe = impuesto devengado YTD
    prov_all = mov_all[
        mov_all["periodo"].isin(ytd_periods) &
        mov_all["cod_cuenta"].astype(str).str.startswith("2-1-09")
    ]

    def _ytd_row(periods_subset: list) -> dict:
        pnl  = pnl_all[pnl_all["periodo"].isin(periods_subset)]
        prov = prov_all[prov_all["periodo"].isin(periods_subset)]

        def s(cat: str, tipo: int) -> float:
            sub = pnl[pnl["categoria"] == cat]
            return abs(_saldo(sub, tipo)) if not sub.empty else 0.0

        ing_op  = s("ingresos_operacionales", 4)
        cv      = s("costo_ventas", 5)
        gadm    = s("gastos_administracion", 5)
        gven    = s("gastos_ventas", 5)
        gfin    = s("gastos_financieros", 5)
        depr    = s("depreciacion_amortizacion", 5)
        otros   = s("otros_egresos", 5)
        reaj    = s("resultado_reajuste", 5)
        ing_nop = s("ingresos_no_operacionales", 4)
        imp     = float((prov["haber"] - prov["debe"]).sum()) if not prov.empty else 0.0

        margen   = ing_op - cv
        res_op   = margen - gadm - gven - depr - otros
        ebitda   = res_op + depr
        res_aii  = res_op - gfin + ing_nop
        res_neto = res_aii - reaj - imp

        return {
            "periodo": periods_subset[-1],
            "ingresos_operacionales":    round(ing_op),
            "costo_ventas":              round(cv),
            "margen_bruto":              round(margen),
            "margen_bruto_pct":          round(margen / ing_op * 100, 2) if ing_op > 0 else 0,
            "gastos_administracion":     round(gadm),
            "gastos_ventas":             round(gven),
            "otros_egresos":             round(otros),
            "resultado_operacional":     round(res_op),
            "ebitda":                    round(ebitda),
            "ebitda_margin":             round(ebitda / ing_op * 100, 2) if ing_op > 0 else 0,
            "gastos_financieros":        round(gfin),
            "ingresos_no_operacionales": round(ing_nop),
            "resultado_antes_impuesto":  round(res_aii),
            "resultado_reajuste":        round(reaj),
            "impuesto_renta":            round(imp),
            "resultado_neto":            round(res_neto),
            "margen_neto_pct":           round(res_neto / ing_op * 100, 2) if ing_op > 0 else 0,
        }

    tendencia = [_ytd_row(ytd_periods[:i + 1]) for i in range(len(ytd_periods))]
    resumen   = tendencia[-1] if tendencia else {}

    return {
        "resumen":        resumen,
        "periodo_resumen": str(target),
        "ultimo_periodo":  str(year_periods[-1]),
        "tendencia":       tendencia,
        "modo":            "ytd",
        "anio":            anio,
        "mes":             mes,
    }


def compute_analisis_horizontal(periodos: int = 13) -> list[dict]:
    """Year-over-year and month-over-month % variation for key P&L lines."""
    er = compute_estado_resultados(periodos)
    if "error" in er:
        return []

    trend = pd.DataFrame(er["tendencia"])
    if trend.empty:
        return []

    metrics = ["ingresos_operacionales", "costo_ventas", "margen_bruto",
               "resultado_operacional", "ebitda", "resultado_neto"]
    rows = []
    for col in metrics:
        if col not in trend.columns:
            continue
        vals = trend[["periodo", col]].copy()
        vals["variacion_mom"] = vals[col].pct_change() * 100
        vals["variacion_yoy"] = vals[col].pct_change(12) * 100
        rows.append({
            "metrica": col,
            "periodos": vals.to_dict(orient="records"),
        })
    return rows


def compute_analisis_vertical(periodos: int = 1) -> list[dict]:
    """Express each P&L line as % of total revenues."""
    er = compute_estado_resultados(periodos)
    if "error" in er:
        return []

    r = er.get("resumen", {})
    base = r.get("ingresos_operacionales", 0) or 1
    items = [
        ("Ingresos Operacionales", r.get("ingresos_operacionales", 0)),
        ("Costo de Ventas",        -r.get("costo_ventas", 0)),
        ("Margen Bruto",            r.get("margen_bruto", 0)),
        ("Gastos Administración",  -r.get("gastos_administracion", 0)),
        ("Gastos de Ventas",       -r.get("gastos_ventas", 0)),
        ("Resultado Operacional",   r.get("resultado_operacional", 0)),
        ("EBITDA",                  r.get("ebitda", 0)),
        ("Resultado Neto",          r.get("resultado_neto", 0)),
    ]
    return [
        {"linea": name, "monto": val, "pct_ventas": round(val / base * 100, 2)}
        for name, val in items
    ]


# ---------------------------------------------------------------------------
# Flujo de Caja
# ---------------------------------------------------------------------------

def compute_flujo_caja(meses: int = 13) -> dict:
    """Returns cash flow data from CWMovEF if available, otherwise estimates."""
    ef = get_flujo_efectivo(meses)
    if not ef.empty and "monto" in ef.columns:
        by_period = (
            ef.groupby(["periodo", "tipo"])["monto"]
            .sum()
            .unstack(fill_value=0)
            .reset_index()
        )
        return {"fuente": "CWMovEF", "datos": by_period.to_dict(orient="records")}

    # Estimate from income statement
    er = compute_estado_resultados(meses)
    if "error" in er:
        return {"fuente": "estimado", "datos": []}

    trend = pd.DataFrame(er.get("tendencia", []))
    if trend.empty:
        return {"fuente": "estimado", "datos": []}

    # FCO ≈ EBITDA − ΔCapital Work. (simplified: just use EBITDA)
    trend["flujo_operacional"] = trend.get("ebitda", pd.Series(dtype=float))
    return {
        "fuente": "estimado_ebitda",
        "datos": trend[["periodo", "flujo_operacional"]].to_dict(orient="records"),
    }


# ---------------------------------------------------------------------------
# Detalle de cuentas por línea del P&L
# ---------------------------------------------------------------------------

#: Mapeo categoría → tipo contable para cálculo de saldo natural
_CAT_TIPO: dict[str, int] = {
    "ingresos_operacionales":    4,
    "ingresos_no_operacionales": 4,
    "costo_ventas":              5,
    "gastos_administracion":     5,
    "gastos_ventas":             5,
    "gastos_financieros":        5,
    "depreciacion_amortizacion": 5,
    "otros_egresos":             5,
    "impuesto_renta":            5,
    "resultado_reajuste":        5,
    # Balance
    "activo_corriente":          1,
    "activo_no_corriente":       1,
    "pasivo_corriente":          2,
    "pasivo_no_corriente":       2,
    "patrimonio":                3,
}

#: Etiquetas legibles para el frontend
_CAT_LABEL: dict[str, str] = {
    "ingresos_operacionales":    "Ingresos Operacionales",
    "ingresos_no_operacionales": "Ingresos No Operacionales",
    "costo_ventas":              "Costo de Ventas",
    "gastos_administracion":     "Gastos Administración",
    "gastos_ventas":             "Gastos de Ventas",
    "gastos_financieros":        "Gastos Financieros",
    "depreciacion_amortizacion": "Depreciación y Amortización",
    "otros_egresos":             "Otros Egresos",
    "impuesto_renta":            "Impuesto Renta",
    "resultado_reajuste":        "Resultado por Unidad de Reajuste",
    "activo_corriente":          "Activo Corriente",
    "activo_no_corriente":       "Activo No Corriente",
    "pasivo_corriente":          "Pasivo Corriente",
    "pasivo_no_corriente":       "Pasivo No Corriente",
    "patrimonio":                "Patrimonio",
}


def compute_detalle_linea_er(
    categoria: str,
    periodo: str | None = None,
    ultimos_meses: int = 1,
) -> dict:
    """
    Returns the individual chart-of-accounts entries that compose a given
    P&L or Balance category for the specified (or latest) period.

    Args:
        categoria: one of the keys in _CAT_TIPO
                   e.g. 'ingresos_operacionales', 'costo_ventas', ...
        periodo:   'YYYYMM' string; if None uses the latest period in CWMOVIM.
        ultimos_meses: how many months to pull from CWMOVIM.

    Returns dict with:
        categoria, label, periodo, fuente_tabla, clasificacion_hint,
        cuentas: [{cod_cuenta, nom_cuenta, debe, haber, saldo, pct}],
        total, n_cuentas
    """
    if categoria not in _CAT_TIPO:
        return {
            "error": f"Categoría '{categoria}' no reconocida. "
                     f"Válidas: {list(_CAT_TIPO.keys())}",
        }

    tipo_natural = _CAT_TIPO[categoria]

    # Decide how many months to pull; for balance categories we need all history
    is_balance = categoria in ("activo_corriente", "activo_no_corriente",
                               "pasivo_corriente", "pasivo_no_corriente", "patrimonio")
    from ..etl.extractors.base_extractor import table_exists as _te
    use_all = not _te("CWSalDetCta") and is_balance
    meses_query = 9999 if use_all else max(ultimos_meses + 1, 2)

    mov = get_movimientos(meses_query)
    if mov.empty:
        return {
            "categoria": categoria,
            "label": _CAT_LABEL.get(categoria, categoria),
            "periodo": periodo or "",
            "cuentas": [],
            "total": 0,
            "n_cuentas": 0,
            "fuente_tabla": "CWMOVIM",
            "warning": "Sin datos contables disponibles.",
        }

    # Enrich account types from plan de cuentas
    plan = get_plan_cuentas()
    if not plan.empty:
        tipo_map = dict(zip(plan["cod_cuenta"], plan["tipo_cuenta"]))
        mov["tipo_cuenta"] = mov["cod_cuenta"].map(tipo_map).fillna(mov["tipo_cuenta"])

    # Classify each movement row
    mov["cat"] = mov.apply(
        lambda r: _classify_account(
            r["cod_cuenta"],
            int(r["tipo_cuenta"]),
            str(r.get("nom_cuenta", "")),
        ),
        axis=1,
    )

    # Select period
    available = sorted(mov["periodo"].dropna().unique())
    if periodo:
        target_period = periodo
    else:
        # Skip Mes=0 opening balance periods (end in '00')
        real_periods = [p for p in available if not str(p).endswith("00")]
        target_period = real_periods[-1] if real_periods else (available[-1] if available else "")

    if not target_period:
        return {"categoria": categoria, "cuentas": [], "total": 0, "n_cuentas": 0,
                "fuente_tabla": "CWMOVIM", "periodo": ""}

    # For P&L: use just the selected period's movements
    # For Balance: use ALL accumulated movements (or just the period if CWSalDetCta)
    if is_balance:
        filt = mov[mov["cat"] == categoria].copy()
    else:
        filt = mov[(mov["cat"] == categoria) & (mov["periodo"] == target_period)].copy()

    if filt.empty:
        return {
            "categoria": categoria,
            "label": _CAT_LABEL.get(categoria, categoria),
            "periodo": target_period,
            "cuentas": [],
            "total": 0,
            "n_cuentas": 0,
            "fuente_tabla": "CWMOVIM",
            "info": f"Sin movimientos en categoría '{categoria}' para período {target_period}",
        }

    # Aggregate by account
    by_acct = (
        filt.groupby(["cod_cuenta", "nom_cuenta"])
        .agg(debe=("debe", "sum"), haber=("haber", "sum"))
        .reset_index()
    )

    cuentas: list[dict] = []
    for _, row in by_acct.iterrows():
        d = float(row["debe"])
        h = float(row["haber"])
        # Natural saldo direction
        if tipo_natural in (1, 5):   # debit-normal
            saldo = abs(d - h)
        else:                         # credit-normal
            saldo = abs(h - d)
        if saldo < 1:                 # skip zero balances
            continue
        cuentas.append({
            "cod_cuenta": str(row["cod_cuenta"]),
            "nom_cuenta": str(row["nom_cuenta"]),
            "debe":  round(d),
            "haber": round(h),
            "saldo": round(saldo),
        })

    cuentas.sort(key=lambda x: x["saldo"], reverse=True)
    total = sum(c["saldo"] for c in cuentas)

    # Add participation %
    for c in cuentas:
        c["pct"] = round(c["saldo"] / total * 100, 1) if total > 0 else 0

    return {
        "categoria": categoria,
        "label":     _CAT_LABEL.get(categoria, categoria),
        "periodo":   target_period,
        "cuentas":   cuentas,
        "total":     round(total),
        "n_cuentas": len(cuentas),
        "fuente_tabla": "CWMOVIM",
        "fuente_clasificacion": "Prefijo cod_cuenta + keywords nom_cuenta",
        "periodos_disponibles": [p for p in available if not str(p).endswith("00")][-13:],
    }
