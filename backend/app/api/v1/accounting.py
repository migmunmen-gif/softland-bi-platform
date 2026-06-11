"""
Accounting API — advanced financial intelligence endpoints.

All endpoints are NEW and do NOT replace any existing analytics endpoints.
Requires active Softland SQL Server connection.

Routes:
  GET  /accounting/balance-clasificado     → advanced classified balance
  GET  /accounting/ratios                  → full financial ratios
  GET  /accounting/cashflow-indirect       → indirect method cash flow
  GET  /accounting/account-summary         → account list with balances
  GET  /accounting/account-movements/{cod} → paginated movements per account
  GET  /accounting/anomalies               → automatic anomaly detection
  GET  /accounting/search-accounts         → account search
  GET  /accounting/account-mapping         → full mapping table
  POST /accounting/account-mapping/sync    → re-sync mapping from CWPCTAS
  PUT  /accounting/account-mapping/{cod}   → edit single account classification
"""
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from typing import Optional

from ...connectors.softland_connector import connector

router = APIRouter(prefix="/accounting", tags=["Accounting Intelligence"])


def _require():
    if not connector.get_status()["connected"]:
        raise HTTPException(503, "Sin conexión activa a SQL Server.")


# ─── Pydantic models ──────────────────────────────────────────────────────────

class AccountMappingUpdate(BaseModel):
    account_name:       Optional[str] = None
    statement_type:     Optional[str] = None
    financial_type:     Optional[str] = None
    current_flag:       Optional[str] = None
    executive_group:    Optional[str] = None
    category_level_1:   Optional[str] = None
    category_level_2:   Optional[str] = None
    category_level_3:   Optional[str] = None
    ebitda_flag:        Optional[bool] = None
    cashflow_type:      Optional[str] = None
    liquidity_flag:     Optional[bool] = None
    debt_flag:          Optional[bool] = None
    operational_flag:   Optional[bool] = None
    non_operational_flag: Optional[bool] = None
    financial_flag:     Optional[bool] = None
    forecast_group:     Optional[str] = None
    visible_executive:  Optional[bool] = None
    visible_financial:  Optional[bool] = None
    visible_accounting: Optional[bool] = None
    notes:              Optional[str] = None


# ─── Balance Clasificado ──────────────────────────────────────────────────────

@router.get("/available-periods")
async def available_periods():
    """
    Returns the years and year-month pairs that have accounting data.
    Used by the frontend date-filter selector to show only valid options.
    """
    _require()
    from ...etl.extractors.contabilidad_extractor import get_available_periods
    try:
        return get_available_periods()
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/balance-clasificado")
async def balance_clasificado(
    resync: bool         = Query(False),
    year:   Optional[int] = Query(None, ge=2000, le=2100,
                                  description="Año específico (None = último disponible)"),
    month:  Optional[int] = Query(None, ge=1, le=12,
                                  description="Mes 1-12 (None = diciembre)"),
):
    """
    Advanced classified balance sheet with drill-down structure.

    year + month → balance en ese período exacto
    year only    → balance al cierre del año (diciembre)
    (none)       → período más reciente disponible

    resync=true  → force re-sync of account mapping before computing
    """
    _require()
    from ...analytics.advanced_balance_engine import compute_advanced_balance
    try:
        if resync:
            from ...utils.ttl_cache import invalidate
            from ...analytics.account_mapping_service import sync_from_erp
            # Invalidate plan_cuentas cache so _map_tipo gets the new code-based fix
            invalidate("plan_cuentas")
            sync_from_erp(force=True)
        return compute_advanced_balance(anio=year, mes=month)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/balance-comparison")
async def balance_comparison(
    years: str           = Query(...,
                                 description="Años separados por coma, ej: '2022,2023,2024'"),
    month: Optional[int] = Query(None, ge=1, le=12,
                                 description="Mes a comparar (None = diciembre / cierre año)"),
):
    """
    Side-by-side balance comparison for 1-3 years.
    Returns 'snapshots' array, one full balance object per year.
    """
    _require()
    from ...analytics.advanced_balance_engine import compute_balance_comparison
    try:
        year_list = [int(y.strip()) for y in years.split(",") if y.strip().isdigit()]
        if not year_list:
            raise HTTPException(400, "Se requiere al menos un año válido.")
        if len(year_list) > 3:
            raise HTTPException(400, "Máximo 3 años para comparación simultánea.")
        return compute_balance_comparison(year_list, month)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


# ─── Panel Operación / Tributario (Fase 1) ──────────────────────────────────

@router.get("/panels")
async def accounting_panels(
    year:  Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
):
    """
    Panel Operación/Tributario para un PERÍODO específico (year/month; por
    defecto el último disponible): CxC por cuenta, deudores incobrables, notas
    de crédito por cliente, retiros (detalle mensual), PPM, arriendos, seguros,
    IVA interino y KPIs. Todo desde Softland (solo lectura).
    """
    _require()
    from ...analytics.accounting_panels_engine import compute_accounting_panels
    try:
        return compute_accounting_panels(anio=year, mes=month)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/panels-periods")
async def accounting_panels_periods():
    """Años y meses con datos contables, para el selector de período del panel."""
    _require()
    from ...analytics.accounting_panels_engine import periodos_disponibles
    try:
        return periodos_disponibles()
    except Exception as e:
        raise HTTPException(500, str(e))


# ─── Trial Balance (auditoría) ───────────────────────────────────────────────

@router.get("/trial-balance")
async def trial_balance():
    """
    Balance de Comprobación: suma Debe y Haber por cuenta.
    Verifica que ΣDebe = ΣHaber (partida doble).
    Reporta cuentas sin clasificar con su impacto en la ecuación.
    """
    _require()
    from ...analytics.advanced_balance_engine import (
        compute_advanced_balance, _fetch_pnl_movim, _audit_unclassified
    )
    from ...etl.extractors.contabilidad_extractor import get_movimientos, get_plan_cuentas
    from ...analytics.account_mapping_service import get_mapping_df
    from ...etl.extractors.base_extractor import table_exists
    import pandas as pd

    try:
        use_all = not table_exists("CWSalDetCta")
        mov = get_movimientos(9999 if use_all else 3)
        if mov.empty:
            raise HTTPException(503, "Sin datos contables.")

        plan = get_plan_cuentas()
        name_map = {}
        if not plan.empty:
            name_map = dict(zip(plan["cod_cuenta"].astype(str),
                                plan.get("nom_cuenta", pd.Series(dtype=str))))

        latest = sorted(mov["periodo"].unique())[-1] if not mov.empty else ""
        df_bal = mov.copy() if use_all else mov[mov["periodo"] == latest].copy()
        df_pnl = _fetch_pnl_movim(13) if not mov["tipo_cuenta"].isin({4,5}).any() else pd.DataFrame()

        df_all = pd.concat([df_bal, df_pnl]) if not df_pnl.empty else df_bal

        mapping = get_mapping_df()
        auditoria = _audit_unclassified(df_all, mapping, name_map)

        # Compute per-account totals
        agg = df_all.groupby("cod_cuenta")[["debe","haber"]].sum().reset_index()
        if not plan.empty:
            agg["nom_cuenta"] = agg["cod_cuenta"].astype(str).map(name_map).fillna(agg["cod_cuenta"])

        total_debe  = round(float(df_all["debe"].sum()))
        total_haber = round(float(df_all["haber"].sum()))

        return {
            "periodo":     latest,
            "total_debe":  total_debe,
            "total_haber": total_haber,
            "diferencia":  total_debe - total_haber,
            "cuadrado":    abs(total_debe - total_haber) < 1,
            "total_cuentas": len(agg),
            "auditoria":   auditoria,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


# ─── Financial Ratios ─────────────────────────────────────────────────────────

@router.get("/ratios")
async def financial_ratios(periodos: int = Query(13, ge=1, le=36)):
    """
    Complete financial ratio suite: Liquidity, Leverage, Profitability, Activity.
    """
    _require()
    from ...analytics.ratios_engine import compute_all_ratios
    try:
        return compute_all_ratios(periodos)
    except Exception as e:
        raise HTTPException(500, str(e))


# ─── Indirect Cash Flow ───────────────────────────────────────────────────────

@router.get("/cashflow-indirect")
async def cashflow_indirect(meses: int = Query(13, ge=2, le=36)):
    """
    Indirect-method Statement of Cash Flows.
    Segments into Operating, Investing and Financing activities.
    """
    _require()
    from ...analytics.cashflow_engine import compute_cashflow_indirect
    try:
        return compute_cashflow_indirect(meses)
    except Exception as e:
        raise HTTPException(500, str(e))


# ─── Account Analysis ─────────────────────────────────────────────────────────

@router.get("/account-summary")
async def account_summary(periodos: int = Query(3, ge=1, le=24)):
    """
    Returns all accounts with current balance, prior balance, and variation.
    """
    _require()
    from ...analytics.account_analysis_engine import get_account_summary
    try:
        return {"cuentas": get_account_summary(periodos)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/account-movements/{account_code}")
async def account_movements(
    account_code: str,
    meses: int     = Query(6,   ge=1, le=36),
    page: int      = Query(1,   ge=1),
    page_size: int = Query(100, ge=10, le=500),
):
    """
    Paginated movement detail for a single account.
    Includes running balance, glosa, auxiliar, cost center.
    """
    _require()
    from ...analytics.account_analysis_engine import get_account_movements
    try:
        return get_account_movements(account_code, meses, page, page_size)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/anomalies")
async def anomalies(periodos: int = Query(6, ge=3, le=24)):
    """
    Automatic anomaly detection: statistical outliers, unexpected balances.
    """
    _require()
    from ...analytics.account_analysis_engine import detect_anomalies
    try:
        return {"anomalias": detect_anomalies(periodos)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/search-accounts")
async def search_accounts(q: str = Query(..., min_length=2), limit: int = Query(30, le=100)):
    """Search accounts by code or description."""
    _require()
    from ...analytics.account_analysis_engine import search_accounts as _search
    try:
        return {"cuentas": _search(q, limit)}
    except Exception as e:
        raise HTTPException(500, str(e))


# ─── Account Mapping ──────────────────────────────────────────────────────────

@router.get("/account-mapping")
async def get_account_mapping(
    financial_type: Optional[str] = Query(None),
    statement_type: Optional[str] = Query(None),
    limit: int = Query(500, ge=1, le=5000),
):
    """
    Return the full financial_account_mapping table.
    Optional filters: financial_type (Activo/Pasivo/…), statement_type (Balance/Resultado).
    """
    from ...analytics.account_mapping_service import get_mapping_df
    try:
        df = get_mapping_df()
        if df.empty:
            return {"mapping": [], "total": 0}
        if financial_type:
            df = df[df["financial_type"] == financial_type]
        if statement_type:
            df = df[df["statement_type"] == statement_type]
        df = df.head(limit)
        return {"mapping": df.fillna("").to_dict(orient="records"), "total": len(df)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.post("/account-mapping/sync")
async def sync_account_mapping(force: bool = Query(False)):
    """
    Re-synchronize the mapping table from CWPCTAS.
    force=True overwrites manual edits too.
    Requires active Softland connection.
    """
    _require()
    from ...analytics.account_mapping_service import sync_from_erp
    try:
        result = sync_from_erp(force=force)
        if "error" in result:
            raise HTTPException(500, result["error"])
        return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


@router.put("/account-mapping/{account_code}")
async def update_account_mapping(account_code: str, body: AccountMappingUpdate):
    """
    Edit the classification of a single account.
    Marks the account as manually edited (auto_classified=False).
    """
    from ...analytics.account_mapping_service import update_account
    try:
        updates = {k: v for k, v in body.dict().items() if v is not None}
        ok = update_account(account_code, updates)
        if not ok:
            raise HTTPException(404, f"Cuenta {account_code} no encontrada en la tabla de mapeo.")
        return {"ok": True, "account_code": account_code, "updated_fields": list(updates.keys())}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


# ─── Dashboard summary (for new Financial sub-tabs) ───────────────────────────

@router.get("/financial-intelligence-summary")
async def financial_intelligence_summary():
    """
    Single call returning: ratios, cashflow summary, anomaly count.
    Used by the Financial Intelligence advanced tab to avoid multiple round-trips.
    """
    _require()
    from ...analytics.ratios_engine import compute_all_ratios
    from ...analytics.cashflow_engine import compute_cashflow_indirect
    from ...analytics.account_analysis_engine import detect_anomalies

    result: dict = {}

    try:
        result["ratios"] = compute_all_ratios(13)
    except Exception as exc:
        result["ratios"] = {"error": str(exc)}

    try:
        cf = compute_cashflow_indirect(13)
        result["cashflow"] = {
            "total_operacion":      cf.get("actividades_operacion", {}).get("total", 0),
            "total_inversion":      cf.get("actividades_inversion", {}).get("total", 0),
            "total_financiamiento": cf.get("actividades_financiamiento", {}).get("total", 0),
            "variacion_caja":       cf.get("variacion_caja", 0),
            "metodo":               cf.get("metodo"),
            "evolucion":            cf.get("evolucion_flujo", []),
        }
    except Exception as exc:
        result["cashflow"] = {"error": str(exc)}

    try:
        anom = detect_anomalies(6)
        result["anomalias"] = {
            "total": len(anom),
            "altos": sum(1 for a in anom if a.get("nivel") == "alto"),
            "preview": anom[:3],
        }
    except Exception as exc:
        result["anomalias"] = {"error": str(exc), "total": 0}

    return result
