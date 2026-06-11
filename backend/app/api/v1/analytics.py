"""
Analytics API — all business intelligence endpoints.

All endpoints require an active Softland SQL Server connection.
Data is queried and computed in real-time from ERP tables.
"""
from fastapi import APIRouter, HTTPException, Query
from typing import Optional
from ...connectors.softland_connector import connector

router = APIRouter(prefix="/analytics", tags=["Analytics"])


def _require():
    if not connector.get_status()["connected"]:
        raise HTTPException(503, "Sin conexión activa a SQL Server. Conecte primero.")


# ---------------------------------------------------------------------------
# Financial
# ---------------------------------------------------------------------------

@router.get("/financials/debug-cuentas")
async def debug_cuentas():
    """
    Diagnostic: shows distinct PCTIPO values in CWPCTAS and how they map
    to internal type codes.  Use this to verify account classification.
    """
    _require()
    from ...etl.extractors.base_extractor import query_df, table_exists, tbl
    from ...etl.extractors.contabilidad_extractor import _map_tipo
    try:
        if not table_exists("CWPCTAS"):
            return {"error": "CWPCTAS no encontrada"}
        # Aggregate by PCTIPO
        sql = f"""
            SELECT PCTIPO, COUNT(*) AS n_cuentas,
                   COUNT(CASE WHEN ISNULL(PCACTI,'S')='S' THEN 1 END) AS n_activas
            FROM {tbl('CWPCTAS')}
            GROUP BY PCTIPO
            ORDER BY n_cuentas DESC
        """
        df = query_df(sql)
        rows = df.to_dict(orient="records")
        for r in rows:
            r["tipo_mapeado"] = _map_tipo(r["PCTIPO"])
            tipo_labels = {0: "⚠ DESCONOCIDO", 1: "Activo", 2: "Pasivo",
                           3: "Patrimonio", 4: "Ingreso", 5: "Gasto/Costo"}
            r["tipo_label"] = tipo_labels.get(r["tipo_mapeado"], "??")

        # Sample of unrecognized accounts (tipo_mapeado = 0 without code fallback)
        sql2 = f"""
            SELECT TOP 20 PCCODI AS cod, PCDESC AS nombre, PCTIPO AS tipo_raw,
                   ISNULL(PCACTI,'S') AS activa
            FROM {tbl('CWPCTAS')}
            WHERE ISNULL(PCACTI,'S')='S'
            ORDER BY PCCODI
        """
        df2 = query_df(sql2)
        samples = []
        if not df2.empty:
            for _, row in df2.iterrows():
                t_raw = _map_tipo(row["tipo_raw"])
                t_cod = 0
                c = str(row["cod"]).strip()
                if c:
                    first = c[0]
                    if first == '1': t_cod = 1
                    elif first == '2': t_cod = 2
                    elif first == '3': t_cod = 3
                    elif first == '4': t_cod = 4
                    elif first in ('5','6'): t_cod = 5
                final = t_cod if t_raw == 0 else (3 if t_raw == 2 and t_cod == 3 else t_raw)
                samples.append({
                    "cod": row["cod"], "nombre": row["nombre"],
                    "pctipo_raw": row["tipo_raw"],
                    "tipo_por_texto": t_raw,
                    "tipo_por_codigo": t_cod,
                    "tipo_final": final,
                    "label_final": {0:"⚠ SIN TIPO",1:"Activo",2:"Pasivo",3:"Patrimonio",4:"Ingreso",5:"Gasto"}.get(final,"??"),
                })

        return {
            "pctipo_values": rows,
            "sample_accounts": samples,
            "hint": "tipo_mapeado=0 means PCTIPO not recognized — fallback uses account code first digit.",
            "regla": "código 1xxxxx→Activo, 2xxxxx→Pasivo, 3xxxxx→Patrimonio, 4xxxxx→Ingreso, 5/6xxxxx→Gasto",
        }
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/financials/balance-sheet")
async def balance_sheet():
    _require()
    from ...analytics.financial_engine import compute_balance_general
    try:
        return compute_balance_general()
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/financials/income-statement")
async def income_statement(
    periodos: int           = Query(13, ge=1, le=36),
    year:     Optional[int] = Query(None, ge=2000, le=2100),
    month:    Optional[int] = Query(None, ge=1, le=12),
    modo:     str           = Query("mensual", pattern="^(mensual|ytd)$"),
):
    _require()
    try:
        if modo == "ytd":
            from ...analytics.financial_engine import compute_estado_resultados_ytd
            import datetime
            anio = year or datetime.date.today().year
            return compute_estado_resultados_ytd(anio, month)
        from ...analytics.financial_engine import compute_estado_resultados
        return compute_estado_resultados(periodos)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/financials/vertical-analysis")
async def vertical_analysis():
    _require()
    from ...analytics.financial_engine import compute_analisis_vertical
    try:
        return {"analisis": compute_analisis_vertical()}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/financials/horizontal-analysis")
async def horizontal_analysis(periodos: int = Query(13, ge=3, le=36)):
    _require()
    from ...analytics.financial_engine import compute_analisis_horizontal
    try:
        return {"analisis": compute_analisis_horizontal(periodos)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/financials/cashflow")
async def cashflow(meses: int = Query(13, ge=1, le=36)):
    _require()
    from ...analytics.financial_engine import compute_flujo_caja
    try:
        return compute_flujo_caja(meses)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/financials/linea-cuentas")
async def linea_cuentas(
    categoria: str = Query(..., description="Categoría del estado financiero, ej: ingresos_operacionales"),
    periodo: str | None = Query(None, description="Período YYYYMM; si no se indica usa el más reciente"),
    ultimos_meses: int = Query(1, ge=1, le=3),
):
    """
    Drill-down por categoría financiera: lista las cuentas contables que componen
    una línea del Balance o Estado de Resultados.
    Fuente: CWMOVIM (movimientos contables) + CWPCTAS (plan de cuentas).
    """
    _require()
    from ...analytics.financial_engine import compute_detalle_linea_er
    try:
        return compute_detalle_linea_er(categoria, periodo, ultimos_meses)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(500, str(e))


# ---------------------------------------------------------------------------
# KPIs
# ---------------------------------------------------------------------------

@router.get("/kpis")
async def all_kpis():
    _require()
    from ...analytics.kpi_engine import compute_all_kpis
    try:
        return compute_all_kpis()
    except Exception as e:
        raise HTTPException(500, str(e))


# ---------------------------------------------------------------------------
# Commercial
# ---------------------------------------------------------------------------

@router.get("/commercial/ventas-evolucion")
async def ventas_evolucion(meses: int = Query(13, ge=2, le=36)):
    _require()
    from ...analytics.commercial_engine import compute_ventas_evolucion
    try:
        return compute_ventas_evolucion(meses)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/top-clientes")
async def top_clientes(meses: int = Query(3, ge=1, le=12), top_n: int = Query(10, ge=1, le=50)):
    _require()
    from ...analytics.commercial_engine import compute_top_clientes
    try:
        return {"clientes": compute_top_clientes(meses, top_n)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/top-productos")
async def top_productos(meses: int = Query(3, ge=1, le=12), top_n: int = Query(15, ge=1, le=50)):
    _require()
    from ...analytics.commercial_engine import compute_top_productos
    try:
        return {"productos": compute_top_productos(meses, top_n)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/por-canal")
async def por_canal(meses: int = Query(3, ge=1, le=12)):
    _require()
    from ...analytics.commercial_engine import compute_ventas_por_canal
    try:
        return {"canales": compute_ventas_por_canal(meses)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/por-vendedor")
async def por_vendedor(meses: int = Query(3, ge=1, le=12), top_n: int = Query(10, ge=1, le=30)):
    _require()
    from ...analytics.commercial_engine import compute_ventas_por_vendedor
    try:
        return {"vendedores": compute_ventas_por_vendedor(meses, top_n)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/compras-evolucion")
async def compras_evolucion(meses: int = Query(13, ge=2, le=36)):
    _require()
    from ...analytics.commercial_engine import compute_compras_evolucion
    try:
        return compute_compras_evolucion(meses)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/top-proveedores")
async def top_proveedores(meses: int = Query(3, ge=1, le=12), top_n: int = Query(10, ge=1, le=50)):
    _require()
    from ...analytics.commercial_engine import compute_top_proveedores
    try:
        return {"proveedores": compute_top_proveedores(meses, top_n)}
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/overview")
async def commercial_overview():
    """Commercial dashboard overview: KPIs, trends, concentration, YoY."""
    _require()
    from ...analytics.commercial_engine import compute_commercial_overview
    try:
        return compute_commercial_overview()
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/aging-cxc")
async def aging_cxc():
    """Accounts receivable aging — 0-30, 31-60, 61-90, 90+ days."""
    _require()
    from ...analytics.commercial_engine import compute_aging_cxc
    try:
        return compute_aging_cxc()
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/pareto-clientes")
async def pareto_clientes(meses: int = Query(3, ge=1, le=12)):
    """Pareto 80/20 analysis for clients."""
    _require()
    from ...analytics.commercial_engine import compute_pareto_clientes
    try:
        return compute_pareto_clientes(meses)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/pareto-productos")
async def pareto_productos(meses: int = Query(3, ge=1, le=12)):
    """Pareto 80/20 analysis for products."""
    _require()
    from ...analytics.commercial_engine import compute_pareto_productos
    try:
        return compute_pareto_productos(meses)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/ventas-detalle")
async def ventas_detalle(
    anio: int | None = Query(None, ge=2000, le=2100),
    mes: int | None = Query(None, ge=1, le=12),
    cod_cliente: str | None = Query(None),
    meses: int = Query(24, ge=1, le=36),
):
    """
    Detailed sales view: KPIs (ventas/costo/margen), monthly trend,
    ranked B2B clients, and products sold (optionally filtered by client).
    Fuente: NW_DETNV · NW_NVENTA · IW_GMOVI · IW_TPROD · CWTAUXI (Softland ERP)
    """
    _require()
    from ...analytics.commercial_engine import compute_ventas_detalle
    try:
        return compute_ventas_detalle(anio, mes, cod_cliente, meses)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/ventas-dashboard")
async def ventas_dashboard(
    anio: int | None = Query(None, ge=2000, le=2100),
    mes: int | None = Query(None, ge=1, le=12),
    cliente: str | None = Query(None, description="Nombre normalizado del cliente (consolida sucursales)"),
    granularidad: str = Query("mensual", pattern="^(mensual|diario)$"),
):
    """
    Executive sales dashboard, fully cross-filtered by client.
    4 top cards always global; all other panels filter to the selected client.
    Fuente: NW_DETNV · NW_NVENTA · IW_GMOVI · CWTAUXI · CWMOVIM (Softland ERP)
    """
    _require()
    from ...analytics.commercial_engine import compute_ventas_dashboard
    try:
        return compute_ventas_dashboard(anio, mes, cliente, granularidad)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/commercial/margen-productos")
async def margen_productos(meses: int = Query(3, ge=1, le=12)):
    """
    Real gross margin per product: crosses NW_DETNV (sale price) with
    IW_GMOVI (inventory cost) to compute actual margin %.
    Fuente: NW_DETNV · NW_NVENTA · IW_GMOVI · IW_TPROD (Softland ERP)
    """
    _require()
    from ...analytics.commercial_engine import compute_margen_real_productos
    try:
        return compute_margen_real_productos(meses)
    except Exception as e:
        raise HTTPException(500, str(e))


# ---------------------------------------------------------------------------
# Risk
# ---------------------------------------------------------------------------

@router.get("/risks")
async def risks():
    _require()
    from ...analytics.risk_engine import compute_risks
    try:
        return compute_risks()
    except Exception as e:
        raise HTTPException(500, str(e))


# ---------------------------------------------------------------------------
# Insights
# ---------------------------------------------------------------------------

@router.get("/insights")
async def insights():
    _require()
    from ...analytics.insights_engine import compute_insights
    try:
        return {"insights": compute_insights()}
    except Exception as e:
        raise HTTPException(500, str(e))


# ---------------------------------------------------------------------------
# Forecast
# ---------------------------------------------------------------------------

@router.get("/forecast/ventas")
async def forecast_ventas(n_meses: int = Query(6, ge=1, le=12)):
    _require()
    from ...forecast.forecast_engine import compute_forecast_ventas
    try:
        return compute_forecast_ventas(n_meses)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/forecast/resultados")
async def forecast_resultados(n_meses: int = Query(6, ge=1, le=12)):
    _require()
    from ...forecast.forecast_engine import compute_forecast_resultados
    try:
        return compute_forecast_resultados(n_meses)
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/forecast/flujo-caja")
async def forecast_flujo(n_meses: int = Query(6, ge=1, le=12)):
    _require()
    from ...forecast.forecast_engine import compute_forecast_flujo_caja
    try:
        return compute_forecast_flujo_caja(n_meses)
    except Exception as e:
        raise HTTPException(500, str(e))


# ---------------------------------------------------------------------------
# Executive Intelligence Center (new)
# ---------------------------------------------------------------------------

@router.get("/executive-intelligence")
async def executive_intelligence():
    """
    All-in-one endpoint for the Executive Financial Intelligence Center.
    Returns strategic KPIs, waterfall P&L, situación financiera, risk center,
    key trends, compact insights and data quality — in a single call.
    """
    _require()
    from ...analytics.kpi_engine import compute_executive_intelligence
    try:
        return compute_executive_intelligence()
    except Exception as e:
        raise HTTPException(500, str(e))


# ---------------------------------------------------------------------------
# Executive summary (all-in-one)
# ---------------------------------------------------------------------------

@router.get("/executive-summary")
async def executive_summary():
    """Single call that returns all key metrics for the Executive Dashboard."""
    _require()
    import asyncio
    from ...analytics.kpi_engine import compute_all_kpis
    from ...analytics.risk_engine import compute_risks
    from ...analytics.insights_engine import compute_insights
    from ...analytics.commercial_engine import compute_ventas_evolucion
    from ...analytics.financial_engine import compute_estado_resultados

    try:
        kpis = compute_all_kpis()
        risks = compute_risks()
        insights_data = compute_insights()
        ventas = compute_ventas_evolucion(13)
        er = compute_estado_resultados(2)
        return {
            "kpis": kpis,
            "risks": {
                "score": risks["score_general"],
                "criticos": risks["criticos"],
                "altos": risks["altos"],
                "top_risks": risks["riesgos"][:3],
            },
            "insights": insights_data[:5],
            "ventas_tendencia": ventas.get("tendencia", [])[-6:] if "tendencia" in ventas else [],
            "resultados_resumen": er.get("resumen", {}),
        }
    except Exception as e:
        raise HTTPException(500, str(e))
