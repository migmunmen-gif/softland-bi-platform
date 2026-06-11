"""
Risk Engine — automatic detection of financial and operational risks.

Each risk has: id, level (bajo/medio/alto/crítico), semáforo color,
title, description, metric value, reference value, and recommendation.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field, asdict
from typing import Optional
import pandas as pd

from ..etl.extractors.ventas_extractor import get_ventas
from ..etl.extractors.compras_extractor import get_documentos_compra
from ..etl.extractors.inventario_extractor import get_productos
from .financial_engine import compute_balance_general, compute_estado_resultados

logger = logging.getLogger(__name__)

SEMAFORO = {
    "bajo":    "verde",
    "medio":   "amarillo",
    "alto":    "rojo",
    "crítico": "rojo_oscuro",
}


@dataclass
class Risk:
    id: str
    titulo: str
    descripcion: str
    nivel: str  # bajo, medio, alto, crítico
    categoria: str
    valor_actual: float = 0.0
    valor_referencia: float = 0.0
    unidad: str = ""
    recomendacion: str = ""
    datos_soporte: list = field(default_factory=list)

    @property
    def semaforo(self) -> str:
        return SEMAFORO.get(self.nivel, "gris")

    def to_dict(self) -> dict:
        d = asdict(self)
        d["semaforo"] = self.semaforo
        return d


# ---------------------------------------------------------------------------
# Individual risk detectors
# ---------------------------------------------------------------------------

def _risk_liquidez() -> list[Risk]:
    risks: list[Risk] = []
    bg = compute_balance_general()
    if "error" in bg:
        return risks

    ac = bg.get("activo_corriente", 0)
    pc = bg.get("pasivo_corriente", 0) or 1
    lc = ac / pc

    if lc < 1.0:
        risks.append(Risk(
            id="liquidez_critica",
            titulo="Liquidez Crítica",
            descripcion=f"La liquidez corriente es {lc:.2f}x — por debajo de 1.0. "
                        "El pasivo corriente supera al activo corriente.",
            nivel="crítico",
            categoria="liquidez",
            valor_actual=round(lc, 2),
            valor_referencia=1.5,
            unidad="x",
            recomendacion="Analizar refinanciamiento de pasivos corrientes o acelerar cobro de CxC."
        ))
    elif lc < 1.5:
        risks.append(Risk(
            id="liquidez_baja",
            titulo="Liquidez Bajo Umbral",
            descripcion=f"La liquidez corriente es {lc:.2f}x — bajo el umbral recomendado de 1.5x.",
            nivel="alto",
            categoria="liquidez",
            valor_actual=round(lc, 2),
            valor_referencia=1.5,
            unidad="x",
            recomendacion="Monitorear flujo de caja semanal y revisar compromisos de pago."
        ))
    elif lc < 2.0:
        risks.append(Risk(
            id="liquidez_alerta",
            titulo="Liquidez en Zona de Alerta",
            descripcion=f"La liquidez corriente es {lc:.2f}x. Dentro del rango aceptable pero mejorable.",
            nivel="medio",
            categoria="liquidez",
            valor_actual=round(lc, 2),
            valor_referencia=2.0,
            unidad="x",
        ))
    return risks


def _risk_margenes() -> list[Risk]:
    risks: list[Risk] = []
    er = compute_estado_resultados(6)
    if "error" in er:
        return risks

    trend = pd.DataFrame(er.get("tendencia", []))
    if trend.empty or len(trend) < 3:
        return risks

    if "margen_bruto_pct" not in trend.columns:
        return risks

    mb_vals = trend["margen_bruto_pct"].dropna().tolist()
    if len(mb_vals) >= 3:
        slope = mb_vals[-1] - mb_vals[-3]
        current_mb = mb_vals[-1]

        if slope < -5:
            risks.append(Risk(
                id="margen_deterioro_critico",
                titulo="Deterioro Crítico de Margen Bruto",
                descripcion=f"El margen bruto cayó {abs(slope):.1f} puntos porcentuales "
                            f"en los últimos 3 meses (actual: {current_mb:.1f}%).",
                nivel="crítico" if slope < -10 else "alto",
                categoria="rentabilidad",
                valor_actual=round(current_mb, 2),
                valor_referencia=round(mb_vals[-3], 2),
                unidad="%",
                recomendacion="Revisar política de precios y estructura de costos variables."
            ))
        elif slope < -2:
            risks.append(Risk(
                id="margen_deterioro",
                titulo="Deterioro de Margen Bruto",
                descripcion=f"Caída de {abs(slope):.1f}pp en margen bruto — tendencia negativa.",
                nivel="medio",
                categoria="rentabilidad",
                valor_actual=round(current_mb, 2),
                valor_referencia=round(mb_vals[-3], 2),
                unidad="%",
            ))

    if "ebitda_margin" in trend.columns:
        ebitda_vals = trend["ebitda_margin"].dropna().tolist()
        if len(ebitda_vals) >= 1 and ebitda_vals[-1] < 0:
            risks.append(Risk(
                id="ebitda_negativo",
                titulo="EBITDA Negativo",
                descripcion=f"El EBITDA es negativo ({ebitda_vals[-1]:.1f}%). "
                            "La empresa no genera caja operacional.",
                nivel="crítico",
                categoria="rentabilidad",
                valor_actual=round(ebitda_vals[-1], 2),
                valor_referencia=0,
                unidad="%",
                recomendacion="Análisis urgente de estructura de costos y reestructuración operacional."
            ))

    return risks


def _risk_costos() -> list[Risk]:
    risks: list[Risk] = []
    er = compute_estado_resultados(6)
    if "error" in er:
        return risks

    trend = pd.DataFrame(er.get("tendencia", []))
    if trend.empty or len(trend) < 3:
        return risks

    if "ingresos_operacionales" in trend.columns and "costo_ventas" in trend.columns:
        trend_nonempty = trend[trend["ingresos_operacionales"] > 0]
        if len(trend_nonempty) >= 3:
            crecim_ventas = (
                trend_nonempty["ingresos_operacionales"].pct_change(3).iloc[-1] * 100
            )
            crecim_costos = (
                trend_nonempty["costo_ventas"].pct_change(3).iloc[-1] * 100
            )
            if crecim_costos > crecim_ventas + 5:
                risks.append(Risk(
                    id="costos_superan_ventas",
                    titulo="Costos Crecen Más que Ventas",
                    descripcion=f"Los costos crecieron {crecim_costos:.1f}% vs ventas {crecim_ventas:.1f}% "
                                "en los últimos 3 meses. Compresión de margen sostenida.",
                    nivel="alto" if crecim_costos > crecim_ventas + 10 else "medio",
                    categoria="costos",
                    valor_actual=round(crecim_costos, 2),
                    valor_referencia=round(crecim_ventas, 2),
                    unidad="%",
                    recomendacion="Revisar negociación con proveedores y eficiencia operacional."
                ))

    return risks


def _risk_concentracion_clientes() -> list[Risk]:
    risks: list[Risk] = []
    df = get_ventas(3)
    if df.empty:
        return risks

    latest = df[df["periodo"] == df["periodo"].max()]
    total = latest["neto_neto"].sum()
    if total <= 0:
        return risks

    top_client = (
        latest.groupby("cod_cliente")["neto_neto"]
        .sum()
        .sort_values(ascending=False)
    )
    top1_pct = top_client.iloc[0] / total * 100 if len(top_client) > 0 else 0
    top3_pct = top_client.head(3).sum() / total * 100 if len(top_client) >= 3 else 0

    if top1_pct > 40:
        risks.append(Risk(
            id="concentracion_cliente_top1",
            titulo="Alta Concentración en Cliente Principal",
            descripcion=f"El cliente principal representa el {top1_pct:.1f}% de las ventas. "
                        "Dependencia comercial elevada.",
            nivel="alto" if top1_pct > 50 else "medio",
            categoria="comercial",
            valor_actual=round(top1_pct, 2),
            valor_referencia=20,
            unidad="%",
            recomendacion="Diversificar cartera de clientes. Plan de desarrollo nuevos clientes."
        ))

    if top3_pct > 70:
        risks.append(Risk(
            id="concentracion_top3",
            titulo="Alta Concentración Top 3 Clientes",
            descripcion=f"Los 3 principales clientes concentran el {top3_pct:.1f}% de las ventas.",
            nivel="medio",
            categoria="comercial",
            valor_actual=round(top3_pct, 2),
            valor_referencia=50,
            unidad="%",
        ))

    return risks


def _risk_inventario() -> list[Risk]:
    risks: list[Risk] = []
    productos = get_productos()
    if productos.empty:
        return risks

    # Stock negativo
    stock_neg = productos[productos["stock_actual"] < 0]
    if not stock_neg.empty:
        risks.append(Risk(
            id="stock_negativo",
            titulo="Stock Negativo Detectado",
            descripcion=f"{len(stock_neg)} productos con stock negativo. "
                        "Posibles errores de registro o faltantes no ingresados.",
            nivel="medio",
            categoria="inventario",
            valor_actual=len(stock_neg),
            valor_referencia=0,
            unidad="#",
            recomendacion="Revisar ajustes de inventario y realizar conteo físico."
        ))

    # Stock inmovilizado (valor alto, sin movimiento — needs movimientos data)
    valor_total = productos["valor_stock"].sum()
    if valor_total > 0:
        # Warn if stock is very high relative to (would need sales data for proper calc)
        n_sin_stock = len(productos[productos["stock_actual"] == 0])
        pct_sin_stock = n_sin_stock / len(productos) * 100
        if pct_sin_stock > 30:
            risks.append(Risk(
                id="productos_sin_stock",
                titulo="Alta Proporción de Productos Sin Stock",
                descripcion=f"{pct_sin_stock:.0f}% de los productos activos tienen stock cero.",
                nivel="medio",
                categoria="inventario",
                valor_actual=round(pct_sin_stock, 1),
                valor_referencia=10,
                unidad="%",
                recomendacion="Revisar política de reposición y productos descontinuados."
            ))

    return risks


def _risk_cambiario() -> list[Risk]:
    risks: list[Risk] = []
    compras = get_documentos_compra(3)
    if compras.empty:
        return risks

    total = compras["neto_neto"].sum()
    importaciones = compras[compras["es_importacion"] == True]["neto_neto"].sum()
    if total > 0 and importaciones / total > 0.3:
        pct = round(importaciones / total * 100, 1)
        risks.append(Risk(
            id="riesgo_cambiario",
            titulo="Exposición Cambiaria Elevada",
            descripcion=f"{pct}% de las compras son en moneda extranjera. "
                        "Exposición significativa a variaciones del tipo de cambio.",
            nivel="alto" if pct > 50 else "medio",
            categoria="cambiario",
            valor_actual=pct,
            valor_referencia=20,
            unidad="%",
            recomendacion="Evaluar cobertura cambiaria (forwards, opciones) para proteger márgenes."
        ))
    return risks


# ---------------------------------------------------------------------------
# Full risk scan
# ---------------------------------------------------------------------------

def compute_risks() -> dict:
    """Run all risk detectors and return scored results."""
    all_risks: list[Risk] = []
    detectors = [
        _risk_liquidez,
        _risk_margenes,
        _risk_costos,
        _risk_concentracion_clientes,
        _risk_inventario,
        _risk_cambiario,
    ]
    for fn in detectors:
        try:
            all_risks.extend(fn())
        except Exception as e:
            logger.warning("Risk detector %s failed: %s", fn.__name__, e)

    nivel_score = {"crítico": 4, "alto": 3, "medio": 2, "bajo": 1}
    all_risks.sort(key=lambda r: nivel_score.get(r.nivel, 0), reverse=True)

    return {
        "total_riesgos": len(all_risks),
        "criticos": sum(1 for r in all_risks if r.nivel == "crítico"),
        "altos": sum(1 for r in all_risks if r.nivel == "alto"),
        "medios": sum(1 for r in all_risks if r.nivel == "medio"),
        "bajos": sum(1 for r in all_risks if r.nivel == "bajo"),
        "score_general": _global_score(all_risks),
        "riesgos": [r.to_dict() for r in all_risks],
    }


def _global_score(risks: list[Risk]) -> dict:
    scores = {"crítico": 4, "alto": 3, "medio": 2, "bajo": 1}
    if not risks:
        return {"valor": 100, "nivel": "bajo", "label": "Sin alertas detectadas"}
    total = sum(scores.get(r.nivel, 0) for r in risks)
    # Normalize: 100 = no risk, 0 = all critical
    score = max(0, 100 - total * 5)
    nivel = "crítico" if score < 40 else "alto" if score < 60 else "medio" if score < 80 else "bajo"
    return {"valor": score, "nivel": nivel, "label": f"Score de riesgo: {score}/100"}
