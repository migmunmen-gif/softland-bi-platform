"""
Account Mapping Service
=======================
Manages the financial_account_mapping SQLite table.

Responsibilities:
  • Auto-populate from CWPCTAS (sync)
  • Return classified mapping for use by advanced engines
  • Allow per-account edits (API layer calls these)

This service is the bridge between raw ERP accounts and
the advanced financial intelligence layer.
"""
from __future__ import annotations

import logging
from typing import Optional

import pandas as pd

from ..database import SessionLocal, engine
from ..models.account_mapping import FinancialAccountMapping
from ..utils.ttl_cache import ttl_cache, invalidate

# Ensure the table exists at import time
FinancialAccountMapping.metadata.create_all(bind=engine)

logger = logging.getLogger(__name__)

# ── Classification helpers (mirrors financial_engine logic) ──────────────────

_CAT1_MAP = {
    1: "Activo",       2: "Pasivo",
    3: "Patrimonio",   4: "Ingresos",   5: "Costos y Gastos",
}

_CORRIENTE = {1: "Corriente", 2: "Corriente", 3: None, 4: None, 5: None}

def _auto_classify(cod: str, tipo: int, nom: str) -> dict:
    """
    Return auto-classification dict for a given account using prefix heuristics.
    Mirrors _classify_account() in financial_engine but returns structured dict.

    REGLA: el prefijo del código de cuenta tiene PRIORIDAD ABSOLUTA sobre las
    palabras clave del nombre.  Un código 1-1-xx SIEMPRE es Corriente aunque el
    nombre diga "INVERSIÓN" (ej: "INVERSIONES A CORTO PLAZO").
    Las palabras clave solo se aplican cuando el código no tiene prefijo definido.
    """
    c   = str(cod).strip()
    nu  = str(nom).upper()
    t   = tipo

    # Safety override: code 2-3-xx is PATRIMONIO in the traditional Chilean plan
    # (Pasivo+Patrimonio share PCTIPO='P'). Force tipo=3.
    if c.startswith(("2-3", "2.3")):
        t = 3
    # IFRS: tipo=2 but code starts with "3" → Patrimonio.
    elif t == 2 and c and c[0] == '3':
        t = 3
    # If tipo=0 (unrecognized), infer from account code first digit.
    elif t == 0 and c:
        first = c[0]
        if first == '1': t = 1
        elif first == '2': t = 2
        elif first == '3': t = 3
        elif first == '4': t = 4
        elif first in ('5', '6'): t = 5

    # Determine statement type
    statement = "Balance" if t in (1, 2, 3) else "Resultado"

    # Financial type label
    fin_type = {1: "Activo", 2: "Pasivo", 3: "Patrimonio",
                4: "Ingreso", 5: "Gasto"}.get(t, "Sin Clasificar")

    # current_flag  ── CÓDIGO PRIMERO, nombre como tiebreaker ──────────────────
    current = None
    if t == 1:
        # "INVERSIÓN"/"INVERSION" eliminado de nc_kw — demasiado amplio:
        # capturaba "INVERSIONES A CORTO PLAZO" (activo corriente) incorrectamente.
        nc_kw = ("FIJO","INTANGIBLE","PLANTA","EQUIPO",
                 "TERRENO","EDIFICIO","VEHÍCULO","VEHICULO","DEPRECIA",
                 "LARGO PLAZO","NO CORRIENTE","L/P","MAQUINARIA",
                 "INSTALACION","INSTALACIÓN","MUEBLE","MOBILIARIO","COMPUTADOR",
                 "HERRAMIENTA","MEJORA","OBRA","CONSTRUCCION","CONSTRUCCIÓN",
                 "LEASEHOLD","BIENES RAICES","BIEN RAIZ")
        # Palabras que confirman CORRIENTE incluso si hay ambigüedad
        cp_kw = ("CORTO PLAZO","C/P","SHORT TERM","DISPONIBLE",
                 "FONDO MUTUO","DEPOSITO A PLAZO","DEPÓSITO A PLAZO",
                 "INSTRUMENTO FINANCIERO")
        ac_pfx = ("1.1","1-1","11","1.0","1-0","10")
        nc_pfx = ("1.2","1-2","12","1.3","1-3","13",
                  "1.4","1-4","14","1.5","1-5","15")
        # ── Código primero (regla absoluta) ──────────────────────────────────
        if any(c.startswith(p) for p in ac_pfx):
            current = "Corriente"
        elif any(c.startswith(p) for p in nc_pfx):
            current = "No Corriente"
        # ── Sin prefijo definido → keywords del nombre ────────────────────────
        elif any(k in nu for k in cp_kw):
            current = "Corriente"
        elif any(k in nu for k in nc_kw):
            current = "No Corriente"
        else:
            current = "Corriente"
    elif t == 2:
        nc_kw = ("LARGO PLAZO","L/P","HIPOTECA","NO CORRIENTE","LEASING",
                 "PRÉSTAMO LP","PRESTAMO LP","CRÉDITO LP","CREDITO LP",
                 "OBLIGACION LP","OBLIGACIÓN LP")
        nc_pfx = ("2.2","2-2","22","2.3","2-3","23","2.4","2-4","24")
        pc_pfx = ("2.1","2-1","21","2.0","2-0","20")
        # Código primero
        if any(c.startswith(p) for p in pc_pfx):
            current = "Corriente"
        elif any(c.startswith(p) for p in nc_pfx):
            current = "No Corriente"
        elif any(k in nu for k in nc_kw):
            current = "No Corriente"
        else:
            current = "Corriente"

    # Executive group & category levels
    exec_group, cat1, cat2 = _resolve_group(c, t, nu)

    # Analytics flags
    ebitda = t in (4, 5)
    liq    = t == 1 and current == "Corriente"
    debt   = t == 2
    fin_f  = any(k in nu for k in ("INTERÉS","INTERES","FINANCIERO","BANCO","COMISIÓN BANCO"))
    nop    = any(k in nu for k in ("NO OPERAT","FINANCIERO","INTERÉS","DIVIDENDO","CORRECCIÓN MONETARIA"))
    depr   = any(k in nu for k in ("DEPRECIA","AMORTIZA"))
    cf_type = _cashflow_bucket(t, nu)

    return dict(
        statement_type    = statement,
        financial_type    = fin_type,
        current_flag      = current,
        executive_group   = exec_group,
        category_level_1  = cat1,
        category_level_2  = cat2,
        ebitda_flag       = ebitda and not depr,
        cashflow_type     = cf_type,
        liquidity_flag    = liq,
        debt_flag         = debt,
        operational_flag  = not nop,
        non_operational_flag = nop,
        financial_flag    = fin_f,
        forecast_group    = _forecast_group(t, exec_group),
    )


def _resolve_group(cod: str, tipo: int, nom_u: str):
    """Return (executive_group, category_level_1, category_level_2).

    REGLA DE PRIORIDAD:
      1. Prefijo del código (absoluto — siempre gana)
      2. Sub-prefijo del código (para grupos específicos, ej: 1-1-02 → Inversiones Temporales)
      3. Palabras clave del nombre (solo cuando el código no determina el grupo)
    """
    if tipo == 1:
        # ── 1. Determinar Corriente vs No Corriente por PREFIJO DE CÓDIGO ────────
        ac_pfx = ("1.1","1-1","11","1.0","1-0","10")
        nc_pfx = ("1.2","1-2","12","1.3","1-3","13","1.4","1-4","14","1.5","1-5","15")
        nc_kw  = ("FIJO","INTANGIBLE","PLANTA","EQUIPO","TERRENO","EDIFICIO",
                  "VEHÍCULO","VEHICULO","DEPRECIA","MAQUINARIA","INSTALACION",
                  "INSTALACIÓN","MUEBLE","MOBILIARIO","COMPUTADOR","HERRAMIENTA",
                  "LEASEHOLD","MEJORA","OBRA","CONSTRUCCION","CONSTRUCCIÓN",
                  "LARGO PLAZO","L/P","NO CORRIENTE")
        # "INVERSIÓN"/"INVERSION" eliminado — capturaba "INVERSIONES A CORTO PLAZO"
        if any(cod.startswith(p) for p in ac_pfx):
            is_nc = False
        elif any(cod.startswith(p) for p in nc_pfx):
            is_nc = True
        else:
            is_nc = any(k in nom_u for k in nc_kw)

        cat1 = "Activo No Corriente" if is_nc else "Activo Corriente"

        # ── 2. No Corriente: grupo por nombre ───────────────────────────────────
        if is_nc:
            if any(k in nom_u for k in ("DEPRECIA","AMORTIZA")):
                return "Depreciación Acumulada", cat1, "Depreciación Acumulada"
            if any(k in nom_u for k in ("VEHÍCULO","VEHICULO","CAMION","CAMIÓN","AUTO")):
                return "Vehículos", cat1, "Activo Fijo"
            if any(k in nom_u for k in ("EQUIPO","MAQUINARIA","PLANTA","COMPUTADOR",
                                         "HERRAMIENTA","COMPUTACION","COMPUTACIÓN")):
                return "Equipos y Maquinaria", cat1, "Activo Fijo"
            if any(k in nom_u for k in ("TERRENO","EDIFICIO","PROPIED","INMUEBLE",
                                         "LOCAL","INSTALACION","INSTALACIÓN","MEJORA",
                                         "OBRA","CONSTRUCCION","CONSTRUCCIÓN",
                                         "BIENES RAIZ","BIENES RAÍZ","RAICE","RAÍCE")):
                return "Propiedades", cat1, "Activo Fijo"
            if any(k in nom_u for k in ("MUEBLE","MOBILIARIO","SILLA","ESCRITORIO")):
                return "Muebles y Útiles", cat1, "Activo Fijo"
            if any(k in nom_u for k in ("INTANGIBLE","SOFTWARE","MARCA","PATENTE","LICENCIA")):
                return "Intangibles", cat1, "Activos Intangibles"
            return "Otros Activos Fijos", cat1, "Activo Fijo"

        # ── 3. Corriente: grupos por SUB-PREFIJO primero, luego nombre ──────────
        # 1-1-02-xx: VALORES NEGOCIABLES (fondos mutuos, depósitos a plazo, etc.)
        if any(cod.startswith(p) for p in ("1-1-02","1.1.02","1102")):
            return "Inversiones Temporales", cat1, "Inversiones Temporales"
        # 1-1-04-xx: DOCUMENTOS POR COBRAR (cheques, tarjetas de crédito)
        if any(cod.startswith(p) for p in ("1-1-04","1.1.04","1104")):
            return "Documentos por Cobrar", cat1, "Cuentas por Cobrar"
        # 1-1-05-xx: EMPRESAS RELACIONADAS (inversiones en relacionadas, 5-12, 5-40..43)
        if any(cod.startswith(p) for p in ("1-1-05","1.1.05","1105")):
            return "Empresas Relacionadas", cat1, "Empresas Relacionadas"
        # Caja y Bancos (1-1-01-xx)
        if any(k in nom_u for k in ("CAJA","EFECTIVO","FONDO FIJO")):
            return "Caja", cat1, "Caja y Bancos"
        if any(k in nom_u for k in ("BANCO","CUENTA CORRIENTE","CUENTA VISTA")):
            return "Bancos", cat1, "Caja y Bancos"
        # Clientes y CXC (1-1-03-xx)
        if any(k in nom_u for k in ("CLIENTE","DEUDOR","CXC","POR COBRAR","FACTURAS POR COB")):
            return "Clientes", cat1, "Cuentas por Cobrar"
        if any(k in nom_u for k in ("DOCUMENTO","LETRA","PAGARÉ","PAGARE","CHEQUE","TARJETA")):
            return "Documentos por Cobrar", cat1, "Cuentas por Cobrar"
        # Existencias (1-1-06-xx / 1-1-07-xx)
        if any(k in nom_u for k in ("INVENTARIO","EXISTENCIA","MERCADERÍA","MERCADERIA",
                                     "STOCK","BODEGA")):
            return "Inventarios", cat1, "Existencias"
        # Impuestos recuperables
        if any(k in nom_u for k in ("IVA CRÉDITO","IVA CREDITO","CRÉDITO FISCAL","CREDITO FISCAL")):
            return "IVA Crédito Fiscal", cat1, "Impuestos Recuperables"
        if any(k in nom_u for k in ("PPM","RETENCION","RETENCIÓN","IMPUESTO POR RECUPERAR")):
            return "Impuestos por Recuperar", cat1, "Impuestos Recuperables"
        # Anticipos y otros
        if any(k in nom_u for k in ("ANTICIPO","PREPAGO","PREPAID","GARANTÍA","GARANTIA")):
            return "Anticipos y Prepagos", cat1, "Otros Activos Corrientes"
        return "Otros Activos Corrientes", cat1, "Otros Activos Corrientes"

    elif tipo == 2:
        # ── 1. Determinar Corriente vs No Corriente por PREFIJO DE CÓDIGO ────────
        # 2.3/2-3/23 NO se incluye — ese prefijo es Patrimonio (plan chileno trad.)
        pc_pfx = ("2.1","2-1","21","2.0","2-0","20")
        nc_pfx = ("2.2","2-2","22","2.4","2-4","24")
        nc_kw  = ("LARGO PLAZO","L/P","HIPOTECA","NO CORRIENTE","LEASING LP","DEUDA LP",
                  "PRESTAMO LP","PRÉSTAMO LP","CRÉDITO LP","CREDITO LP")
        if any(cod.startswith(p) for p in pc_pfx):
            is_nc = False
        elif any(cod.startswith(p) for p in nc_pfx):
            is_nc = True
        else:
            is_nc = any(k in nom_u for k in nc_kw)

        cat1 = "Pasivo No Corriente" if is_nc else "Pasivo Corriente"

        # ── 2. No Corriente: grupo por nombre ───────────────────────────────────
        if is_nc:
            if any(k in nom_u for k in ("HIPOTECA","CRÉDITO HIPOTECARIO")):
                return "Hipotecas", cat1, "Deudas Bancarias LP"
            if any(k in nom_u for k in ("LEASING","ARRENDAMIENTO FINANCIERO")):
                return "Leasing", cat1, "Leasing LP"
            return "Obligaciones LP", cat1, "Deudas Bancarias LP"

        # ── 3. Corriente: grupos por SUB-PREFIJO primero, luego nombre ──────────
        # 2-1-04-xx: DEUDAS CON EL FISCO (retenciones, IVA débito, impuestos)
        if any(cod.startswith(p) for p in ("2-1-04","2.1.04","2104")):
            return "Impuestos por Pagar", cat1, "Impuestos por Pagar"
        # 2-1-06-xx: ACREEDORES VARIOS
        if any(cod.startswith(p) for p in ("2-1-06","2.1.06","2106")):
            return "Acreedores Varios", cat1, "Otros Pasivos Corrientes"
        # 2-1-07-xx: INGRESOS PERCIBIDOS POR ADELANTADO
        if any(cod.startswith(p) for p in ("2-1-07","2.1.07","2107")):
            return "Ingresos Percibidos", cat1, "Otros Pasivos Corrientes"
        # 2-1-08-xx: PROVISIONES
        if any(cod.startswith(p) for p in ("2-1-08","2.1.08","2108")):
            return "Provisiones", cat1, "Provisiones"
        # Grupos por nombre (para subprefijos no mapeados arriba)
        if any(k in nom_u for k in ("PROVEEDOR","POR PAGAR","CXP")):
            return "Proveedores", cat1, "Cuentas por Pagar"
        if "ACREEDOR" in nom_u:
            return "Acreedores Varios", cat1, "Otros Pasivos Corrientes"
        if any(k in nom_u for k in ("BANCO","CRÉDITO","PRESTAMO","PRÉSTAMO","PAGARÉ CP")):
            return "Obligaciones Bancarias CP", cat1, "Deudas Bancarias CP"
        if any(k in nom_u for k in ("REMUNERACION","REMUNERACIÓN","SUELDO","PERSONAL")):
            return "Remuneraciones", cat1, "Remuneraciones por Pagar"
        if any(k in nom_u for k in ("IVA DÉBITO","IVA DEBITO","DÉBITO FISCAL","DEBITO FISCAL")):
            return "IVA Débito Fiscal", cat1, "Impuestos por Pagar"
        if any(k in nom_u for k in ("IMPUESTO","RENTA","PPM","SII","ISAPRE","AFP","PREVISION")):
            return "Impuestos por Pagar", cat1, "Impuestos por Pagar"
        if any(k in nom_u for k in ("PROVISION","PROVISIÓN")):
            return "Provisiones", cat1, "Provisiones"
        return "Otros Pasivos Corrientes", cat1, "Otros Pasivos Corrientes"

    elif tipo == 3:
        if any(k in nom_u for k in ("CAPITAL","APORTE","ACCION","ACCIÓN")):
            return "Capital", "Patrimonio", "Capital Pagado"
        if any(k in nom_u for k in ("RESERVA",)):
            return "Reservas", "Patrimonio", "Reservas"
        if any(k in nom_u for k in ("UTILIDAD","RESULTADO ACUM","RESULTADOS ACUM")):
            return "Utilidades Retenidas", "Patrimonio", "Utilidades Acumuladas"
        if any(k in nom_u for k in ("RESULTADO EJERC","RESULTADO DEL EJERC")):
            return "Resultado Ejercicio", "Patrimonio", "Resultado del Ejercicio"
        if any(k in nom_u for k in ("RETIRO","RETIROS","DIVIDENDO PAGADO","REPARTO")):
            return "Retiros", "Patrimonio", "Retiros"
        return "Otros Patrimonio", "Patrimonio", "Otros"

    elif tipo == 4:
        if any(k in nom_u for k in ("NO OPERAT","FINANCIERO","INTERÉS","DIVIDENDO","CORRECCIÓN MONETARIA")):
            return "Ingresos No Operacionales", "Ingresos", "Ingresos No Operacionales"
        return "Ingresos Operacionales", "Ingresos", "Ingresos Operacionales"

    else:  # tipo == 5
        if any(k in nom_u for k in ("DEPRECIA","AMORTIZA")):
            return "Depreciación", "Costos y Gastos", "Depreciación"
        if any(k in nom_u for k in ("COSTO","MANO DE OBRA","MATERIALES","MERCADERÍA","MERCADERIA")):
            return "Costo de Ventas", "Costos y Gastos", "Costo de Ventas"
        if any(k in nom_u for k in ("INTERÉS","INTERES","BANCO","COMISIÓN BANCO","DIFERENCIA CAMBIO")):
            return "Gastos Financieros", "Costos y Gastos", "Gastos Financieros"
        if any(k in nom_u for k in ("PUBLICIDAD","MARKETING","FLETE","COMISIÓN VENTA")):
            return "Gastos de Ventas", "Costos y Gastos", "Gastos de Ventas"
        if any(k in nom_u for k in ("ADMINISTR","REMUNERAC","SUELDO","HONORARIO","ARRIENDO",
                                     "SEGURO","TELÉFONO","TELEFONO","AGUA","LUZ","IMPUESTO")):
            return "Gastos de Administración", "Costos y Gastos", "Gastos de Administración"
        return "Otros Gastos", "Costos y Gastos", "Otros Gastos"


def _cashflow_bucket(tipo: int, nom_u: str) -> Optional[str]:
    if tipo == 4:
        return "Operación"
    if tipo == 5:
        if any(k in nom_u for k in ("INTERÉS","INTERES","BANCO","PRÉSTAMO","PRESTAMO")):
            return "Financiamiento"
        if any(k in nom_u for k in ("DEPRECIA","AMORTIZA")):
            return "Ajuste Operación"
        return "Operación"
    if tipo == 1:
        if any(k in nom_u for k in ("FIJO","EQUIPO","VEHÍCULO","VEHICULO","MAQUINARIA","TERRENO","EDIFICIO")):
            return "Inversión"
        return "Operación"
    if tipo == 2:
        if any(k in nom_u for k in ("BANCO","HIPOTECA","LEASING","LARGO PLAZO","PRÉSTAMO","PRESTAMO")):
            return "Financiamiento"
        return "Operación"
    return None


def _forecast_group(tipo: int, exec_group: Optional[str]) -> Optional[str]:
    map_ = {
        "Ingresos Operacionales": "Ventas",
        "Costo de Ventas":        "COGS",
        "Gastos de Administración": "OPEX",
        "Gastos de Ventas":       "OPEX",
        "Gastos Financieros":     "Gastos Financieros",
    }
    return map_.get(exec_group or "", None)


# ── Public API ───────────────────────────────────────────────────────────────

def sync_from_erp(force: bool = False) -> dict:
    """
    Read CWPCTAS and populate/update financial_account_mapping.
    Skips accounts that were manually edited (auto_classified=False)
    unless force=True.
    Returns stats dict.
    """
    from ..etl.extractors.contabilidad_extractor import get_plan_cuentas, _map_tipo

    plan = get_plan_cuentas()
    if plan.empty:
        return {"error": "CWPCTAS no disponible o vacía", "inserted": 0, "updated": 0}

    db = SessionLocal()
    inserted = updated = skipped = 0
    try:
        for _, row in plan.iterrows():
            cod  = str(row["cod_cuenta"]).strip()
            nom  = str(row.get("nom_cuenta", "") or "")
            tipo = int(row.get("tipo_cuenta", 0) or 0)
            if not cod:
                continue
            # If tipo is still 0 after _map_tipo (unrecognized PCTIPO),
            # use account code first-digit convention (Chilean PCGA).
            if tipo == 0:
                from ..etl.extractors.contabilidad_extractor import _map_tipo_by_code
                tipo = _map_tipo_by_code(cod)
            if tipo == 0:
                continue  # truly unclassifiable — skip

            existing = db.query(FinancialAccountMapping)\
                         .filter_by(account_code=cod).first()

            clf = _auto_classify(cod, tipo, nom)

            if existing:
                if not existing.auto_classified and not force:
                    skipped += 1
                    continue
                for k, v in clf.items():
                    setattr(existing, k, v)
                existing.account_name = nom
                existing.auto_classified = True
                updated += 1
            else:
                obj = FinancialAccountMapping(
                    account_code=cod,
                    account_name=nom,
                    **clf
                )
                db.add(obj)
                inserted += 1

        db.commit()
        logger.info("Sync completado: %d insertados, %d actualizados, %d omitidos",
                    inserted, updated, skipped)
    except Exception as exc:
        db.rollback()
        logger.error("Error en sync_from_erp: %s", exc)
        return {"error": str(exc), "inserted": 0, "updated": 0}
    finally:
        db.close()

    invalidate("account_mapping_df")   # force fresh read after sync
    return {"inserted": inserted, "updated": updated, "skipped": skipped}


@ttl_cache(seconds=300, key="account_mapping_df")   # 5 min — mapping rarely changes
def get_mapping_df() -> pd.DataFrame:
    """
    Return full mapping table as DataFrame.
    Auto-syncs if table is empty.
    Cached for 5 minutes — call invalidate('account_mapping_df') after sync/update.
    """
    db = SessionLocal()
    try:
        count = db.query(FinancialAccountMapping).count()
        if count == 0:
            db.close()
            sync_from_erp()
            db = SessionLocal()

        rows = db.query(FinancialAccountMapping).all()
        if not rows:
            return pd.DataFrame()

        data = []
        for r in rows:
            data.append({
                "account_code":       r.account_code,
                "account_name":       r.account_name,
                "statement_type":     r.statement_type,
                "financial_type":     r.financial_type,
                "current_flag":       r.current_flag,
                "executive_group":    r.executive_group,
                "category_level_1":   r.category_level_1,
                "category_level_2":   r.category_level_2,
                "category_level_3":   r.category_level_3,
                "ebitda_flag":        r.ebitda_flag,
                "cashflow_type":      r.cashflow_type,
                "liquidity_flag":     r.liquidity_flag,
                "debt_flag":          r.debt_flag,
                "operational_flag":   r.operational_flag,
                "non_operational_flag": r.non_operational_flag,
                "financial_flag":     r.financial_flag,
                "forecast_group":     r.forecast_group,
                "visible_executive":  r.visible_executive,
                "visible_financial":  r.visible_financial,
                "visible_accounting": r.visible_accounting,
                "editable_flag":      r.editable_flag,
                "auto_classified":    r.auto_classified,
                "notes":              r.notes,
            })
        return pd.DataFrame(data)
    finally:
        db.close()


def update_account(account_code: str, updates: dict) -> bool:
    """Update a single account mapping. Marks as manually edited."""
    db = SessionLocal()
    try:
        obj = db.query(FinancialAccountMapping)\
                .filter_by(account_code=account_code).first()
        if not obj:
            return False
        for k, v in updates.items():
            if hasattr(obj, k):
                setattr(obj, k, v)
        obj.auto_classified = False
        db.commit()
        invalidate("account_mapping_df")   # force fresh read after manual edit
        return True
    except Exception as exc:
        db.rollback()
        logger.error("Error actualizando account %s: %s", account_code, exc)
        return False
    finally:
        db.close()
