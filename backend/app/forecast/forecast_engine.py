"""
Forecast Engine — generates projections using linear regression + trend analysis.

Three scenarios: optimistic (+15% over trend), base (trend), pessimistic (-15% under trend).
Uses scipy for regression, numpy for interpolation.
"""
from __future__ import annotations

import logging
from datetime import date
from typing import Optional

import numpy as np
import pandas as pd
from scipy import stats

from ..etl.extractors.ventas_extractor import get_ventas
from ..analytics.financial_engine import compute_estado_resultados

logger = logging.getLogger(__name__)

OPTIMISTA_FACTOR = 1.15
PESIMISTA_FACTOR = 0.85
N_MESES_FORECAST = 6


def _next_periods(from_periodo: str, n: int) -> list[str]:
    """Generate N YYYYMM strings following from_periodo."""
    year, month = int(from_periodo[:4]), int(from_periodo[4:])
    result = []
    for _ in range(n):
        month += 1
        if month > 12:
            month = 1
            year += 1
        result.append(f"{year:04d}{month:02d}")
    return result


def _linear_forecast(values: list[float], n_future: int) -> tuple[list[float], float]:
    """
    Fit OLS on the last N values and project n_future steps.
    Returns (projected_values, r_squared).
    """
    x = np.arange(len(values))
    slope, intercept, r_value, _, _ = stats.linregress(x, values)
    future_x = np.arange(len(values), len(values) + n_future)
    projected = [intercept + slope * xi for xi in future_x]
    return projected, round(r_value ** 2, 3)


def compute_forecast_ventas(n_future: int = N_MESES_FORECAST) -> dict:
    """
    Forecast sales for the next N months using linear trend.
    """
    df = get_ventas(18)
    if df.empty:
        return {"error": "Sin datos de ventas para proyección."}

    by_period = (
        df.groupby("periodo")["neto_neto"]
        .sum()
        .sort_index()
    )
    if len(by_period) < 3:
        return {"error": "Insuficientes períodos históricos (mínimo 3)."}

    historico = by_period.tolist()
    periodos_hist = by_period.index.tolist()

    projected, r2 = _linear_forecast(historico, n_future)
    future_periods = _next_periods(periodos_hist[-1], n_future)

    escenarios = []
    for i, (period, base_val) in enumerate(zip(future_periods, projected)):
        base_val = max(0, base_val)
        escenarios.append({
            "periodo": period,
            "optimista": round(base_val * OPTIMISTA_FACTOR),
            "base": round(base_val),
            "pesimista": round(base_val * PESIMISTA_FACTOR),
        })

    hist_records = [
        {"periodo": p, "real": round(v), "tipo": "historico"}
        for p, v in zip(periodos_hist, historico)
    ]

    return {
        "historico": hist_records,
        "proyeccion": escenarios,
        "r_cuadrado": r2,
        "confianza": "alta" if r2 > 0.7 else "media" if r2 > 0.4 else "baja",
        "tendencia": "creciente" if projected[-1] > projected[0] else "decreciente",
        "crecimiento_proyectado_pct": round(
            (projected[-1] - historico[-1]) / abs(historico[-1]) * 100, 2
        ) if historico[-1] != 0 else 0,
    }


def compute_forecast_resultados(n_future: int = N_MESES_FORECAST) -> dict:
    """
    Forecast P&L (revenue, COGS, gross margin, net result) for N months.
    """
    er = compute_estado_resultados(18)
    if "error" in er:
        return {"error": er["error"]}

    trend = pd.DataFrame(er.get("tendencia", []))
    if trend.empty or len(trend) < 3:
        return {"error": "Insuficientes períodos para proyección de resultados."}

    trend = trend.sort_values("periodo")
    periodos_hist = trend["periodo"].tolist()
    last_period = periodos_hist[-1]
    future_periods = _next_periods(last_period, n_future)

    def forecast_serie(col: str) -> dict:
        vals = trend[col].fillna(0).tolist() if col in trend.columns else []
        if not vals:
            return {"base": [0] * n_future, "r2": 0}
        proj, r2 = _linear_forecast(vals, n_future)
        return {"base": [max(0, v) for v in proj], "r2": r2}

    ing = forecast_serie("ingresos_operacionales")
    cv = forecast_serie("costo_ventas")
    gadm = forecast_serie("gastos_administracion")
    gven = forecast_serie("gastos_ventas")

    proyeccion = []
    for i, period in enumerate(future_periods):
        ing_v = ing["base"][i]
        cv_v = cv["base"][i]
        gadm_v = gadm["base"][i]
        gven_v = gven["base"][i]
        mb = ing_v - cv_v
        ro = mb - gadm_v - gven_v
        ebitda = ro * 1.05  # simplified

        proyeccion.append({
            "periodo": period,
            "ingresos": {"base": round(ing_v), "optimista": round(ing_v * OPTIMISTA_FACTOR),
                         "pesimista": round(ing_v * PESIMISTA_FACTOR)},
            "costo_ventas": {"base": round(cv_v)},
            "margen_bruto": {"base": round(mb),
                             "optimista": round(mb * OPTIMISTA_FACTOR),
                             "pesimista": round(mb * PESIMISTA_FACTOR)},
            "resultado_operacional": {"base": round(ro)},
            "ebitda": {"base": round(ebitda)},
            "margen_bruto_pct": round(mb / ing_v * 100, 2) if ing_v > 0 else 0,
        })

    hist_records = trend[[
        "periodo", "ingresos_operacionales", "margen_bruto",
        "resultado_operacional", "ebitda"
    ]].to_dict(orient="records")

    return {
        "historico": hist_records,
        "proyeccion": proyeccion,
        "indicadores": {
            "r2_ingresos": ing["r2"],
            "tendencia_ingresos": "creciente" if ing["base"][-1] > ing["base"][0] else "decreciente",
        },
    }


def compute_forecast_flujo_caja(n_future: int = N_MESES_FORECAST) -> dict:
    """Simplified cash flow forecast based on EBITDA trend."""
    forecast = compute_forecast_resultados(n_future)
    if "error" in forecast:
        return forecast

    proyeccion = [
        {
            "periodo": p["periodo"],
            "flujo_operacional_base": p["ebitda"]["base"],
            "flujo_operacional_optimista": round(p["ebitda"]["base"] * OPTIMISTA_FACTOR),
            "flujo_operacional_pesimista": round(p["ebitda"]["base"] * PESIMISTA_FACTOR),
        }
        for p in forecast["proyeccion"]
    ]

    hist = [
        {"periodo": h["periodo"], "ebitda": h.get("ebitda", 0)}
        for h in forecast["historico"]
    ]

    return {"historico": hist, "proyeccion": proyeccion}
