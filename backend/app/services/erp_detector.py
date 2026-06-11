"""
ERP Detector — post-connection metadata and dictionary builder.
Runs after successful SQL Server connection to map Softland tables
into executive-readable models.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from ..connectors.softland_connector import connector
from ..etl.extractors.base_extractor import detect_schema

# Human-readable descriptions for known Softland tables
TABLE_DESCRIPTIONS: dict[str, dict] = {
    # ── Contabilidad ────────────────────────────────────────────────────────
    "CWMOVIM": {
        "label": "Movimientos Contables",
        "description": "Todos los asientos contables registrados en el sistema",
        "key_fields": ["CpbAno", "CpbMes", "CpbNum", "PctCod", "MovDebe", "MovHaber"],
    },
    "CWCPBTE": {
        "label": "Comprobantes",
        "description": "Cabeceras de comprobantes contables",
        "key_fields": ["CpbNum", "CpbTipo", "CpbFec", "CpbGlosa"],
    },
    "CWPCTAS": {
        "label": "Plan de Cuentas",
        "description": "Estructura completa del plan de cuentas contable",
        "key_fields": ["PCCODI", "PCDESC", "PCTIPO", "PCNIVEL", "PCACTI"],
    },
    "CWTAUXI": {
        "label": "Clientes y Proveedores",
        "description": "Maestro de auxiliares: clientes, proveedores y otros",
        "key_fields": ["CodAux", "NomAux", "RutAux", "ClaCli", "ClaPro", "ActAux"],
    },
    "CWTCCos": {
        "label": "Centros de Costo",
        "description": "Centros de costo para análisis de gestión",
        "key_fields": ["CodiCC", "DescCC"],
    },
    "CWBcoCta": {
        "label": "Cuentas Bancarias",
        "description": "Cuentas bancarias registradas en el sistema",
        "key_fields": ["CodBco", "NroCta", "NomBco"],
    },
    "CWMovCB": {
        "label": "Cartola Bancaria",
        "description": "Movimientos de cartolas bancarias",
        "key_fields": ["Fecha", "CodBco", "Monto", "Saldo"],
    },
    "CWMovEF": {
        "label": "Flujo de Efectivo",
        "description": "Movimientos de flujo de efectivo por año y comprobante",
        "key_fields": ["CpbAno", "CpbNum", "PctCod", "EfCodi", "EfMontoDebe", "EfMontoHaber"],
    },
    "CWSalDetCta": {
        "label": "Saldos Contables",
        "description": "Saldos detallados por cuenta contable y período",
        "key_fields": ["Ano", "Mes", "PCTCOD", "DebeMB", "HaberMB", "AUXCOD", "CCCOD"],
    },
    # ── Inventario ──────────────────────────────────────────────────────────
    "IW_TPROD": {
        "label": "Productos",
        "description": "Catálogo maestro de productos e insumos",
        "key_fields": ["CodProd", "DesProd", "CodGrupo", "CodSubGr", "PrecioVta", "CostoRep", "Inactivo"],
    },
    "IW_GMOVI": {
        "label": "Movimientos de Inventario",
        "description": "Todos los movimientos de entrada y salida de inventario",
        "key_fields": ["Fecha", "CodProd", "Tipo", "CantIngresada", "CantDespachada", "PreUniMB", "TotLinea"],
    },
    "IW_GSAEN": {
        "label": "Entradas y Salidas",
        "description": "Registro de entradas y salidas de bodega",
        "key_fields": ["Fecha", "CodProd", "Tipo", "Cantidad"],
    },
    "IW_TGRUPO": {
        "label": "Grupos de Productos",
        "description": "Grupos de clasificación de productos",
        "key_fields": ["CodGRUPO", "DesGRUPO"],
    },
    "IW_TSUBGR": {
        "label": "Subgrupos de Productos",
        "description": "Subgrupos de clasificación de productos",
        "key_fields": ["CodSubGr", "DesSubGr"],
    },
    # ── Ventas ──────────────────────────────────────────────────────────────
    "NW_NVENTA": {
        "label": "Notas de Venta",
        "description": "Documentos de venta (Estado: A=Aprobada, C=Concluida, N=Nula, P=Pendiente)",
        "key_fields": ["NVNumero", "NvFem", "NvEstado", "CodAux", "NvNetoAfecto", "NvMonto", "VenCod"],
    },
    "NW_DETNV": {
        "label": "Detalle de Ventas",
        "description": "Líneas de detalle de los documentos de venta",
        "key_fields": ["NVNumero", "CodProd", "NvCant", "NvPrecio", "NvTotLinea", "NvTotDesc"],
    },
    # ── Compras ─────────────────────────────────────────────────────────────
    "OWORDENCOM": {
        "label": "Órdenes de Compra",
        "description": "Órdenes de compra emitidas a proveedores",
        "key_fields": ["NumOC", "FechaOC", "CodAux", "ValorTOTOC", "CodEstado", "CodMon"],
    },
    "OWORDENDET": {
        "label": "Detalle Órdenes de Compra",
        "description": "Líneas de detalle de órdenes de compra",
        "key_fields": ["NumOC", "CodProd", "Cantidad", "PrecioUnit"],
    },
    "PWDOCCOM": {
        "label": "Documentos de Compra",
        "description": "Facturas y documentos recibidos de proveedores",
        "key_fields": ["NumDoc", "TtdCod", "MovFe", "CodAux", "DliMto01", "DliMto02", "MovDebe"],
    },
    "PWCONTR": {
        "label": "Contrapartidas de Compra",
        "description": "Contrapartidas contables de documentos de compra",
        "key_fields": ["NumDoc", "PctCod", "Debe", "Haber"],
    },
    # ── RRHH ────────────────────────────────────────────────────────────────
    "SW_PERSONAL": {
        "label": "Personal",
        "description": "Nómina de trabajadores (activos: fechaFiniquito IS NULL)",
        "key_fields": ["ficha", "rut", "nombre", "appaterno", "fechaIngreso", "fechaFiniquito", "sexo"],
    },
    "SW_VARIABLEPERSONA": {
        "label": "Variables de Remuneración",
        "description": "Variables mensuales de remuneración por trabajador (join por Ficha)",
        "key_fields": ["Ficha", "Ano", "Mes", "CodVariable", "valor"],
    },
    "Sw_VariablePersona_NUEVO": {
        "label": "Variables RRHH (Nuevo)",
        "description": "Variables mensuales versión nueva (join por Ficha, valor es texto)",
        "key_fields": ["Ficha", "Ano", "Mes", "CodVariable", "valor"],
    },
    "SW_VARIABLE": {
        "label": "Definición de Variables",
        "description": "Catálogo de variables y conceptos de remuneración",
        "key_fields": ["CodVariable", "NomVariable"],
    },
}


def build_erp_dictionary() -> dict:
    """
    After a successful connection, build a complete ERP dictionary:
    - Detected modules
    - Table metadata
    - Human-readable labels
    - Record counts
    - Last updated estimate
    """
    modules = connector.detect_erp_modules()
    all_tables = connector.get_tables()

    enriched_tables = []
    for t in all_tables:
        info = TABLE_DESCRIPTIONS.get(t["name"], {})
        enriched_tables.append({
            **t,
            "label": info.get("label", t["name"]),
            "description": info.get("description", "Tabla del sistema"),
            "key_fields": info.get("key_fields", []),
            "is_softland": t["name"] in TABLE_DESCRIPTIONS,
        })

    total_softland_records = sum(
        sum(m["record_counts"].values()) for m in modules
    )

    return {
        "generated_at": datetime.now().isoformat(),
        "modules": modules,
        "all_tables": enriched_tables,
        "summary": {
            "total_tables": len(all_tables),
            "softland_tables": sum(1 for t in enriched_tables if t["is_softland"]),
            "detected_modules": sum(1 for m in modules if m["is_detected"]),
            "total_modules": len(modules),
            "total_softland_records": total_softland_records,
        },
    }


def get_last_activity_dates() -> dict[str, Optional[str]]:
    """
    Query each detected Softland module to find the most recent data date.
    Returns a dict of module -> last date string.
    Uses real Softland column names and auto-detected schema.
    """
    sch = detect_schema()

    # Real Softland column names per table
    date_queries: dict[str, str] = {
        "contabilidad": f"SELECT MAX(CpbFec) FROM [{sch}].[CWMOVIM]",
        "ventas":       f"SELECT MAX(NvFem)   FROM [{sch}].[NW_NVENTA]",
        "compras":      f"SELECT MAX(MovFe)   FROM [{sch}].[PWDOCCOM]",
        "inventario":   f"SELECT MAX(Fecha)   FROM [{sch}].[IW_GMOVI]",
        "rrhh":         f"SELECT MAX(fechaIngreso) FROM [{sch}].[SW_PERSONAL]",
    }
    results: dict[str, Optional[str]] = {}
    for module, sql in date_queries.items():
        try:
            data = connector.execute_query(sql, max_rows=1)
            val = data["rows"][0].get(data["columns"][0]) if data["rows"] else None
            results[module] = str(val) if val else None
        except Exception:
            results[module] = None
    return results
