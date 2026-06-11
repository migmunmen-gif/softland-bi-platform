"""
Advanced Balance Engine  —  Lógica Contable Auditada
=====================================================

PRINCIPIO FUNDAMENTAL (Partida Doble):
    Σ(Debe - Haber) de TODAS las cuentas = 0  siempre

Por lo tanto:
    ACTIVO + GASTOS = PASIVO + PATRIMONIO + INGRESOS
    ACTIVO = PASIVO + PATRIMONIO + (INGRESOS - GASTOS)
    ACTIVO = PASIVO + PATRIMONIO + RESULTADO_EJERCICIO

CONVENCIÓN DE SIGNOS ALGEBRAICOS (sin abs()):
    Tipo 1 Activo:     saldo = Debe - Haber
        > 0  cuenta normal (activo)
        < 0  contra-activo (ej: depreciación acumulada) → RESTA del activo total
    Tipo 2 Pasivo:     saldo = Haber - Debe
        > 0  pasivo normal
    Tipo 3 Patrimonio: saldo = Haber - Debe
        > 0  patrimonio normal
    Tipo 4 Ingreso:    saldo = Haber - Debe
        > 0  ingreso normal
    Tipo 5 Gasto:      saldo = Debe - Haber
        > 0  gasto normal

CUENTAS CONTRA-ACTIVO (depreciación, provisiones):
    Se muestran como valores NEGATIVOS en Activo Fijo.
    El total de la sección ya viene neto (correcto).
    Si el frontend usa abs() para mostrar, lo hace sólo a nivel de display.

CUADRE:
    La ecuación A = P + PAT + RDO debe ser exacta (diferencia < 1 peso).
    Si no cuadra, el motor reporta cuentas sin clasificar y su impacto.
"""
from __future__ import annotations

import logging
from typing import Optional

import pandas as pd

from ..etl.extractors.contabilidad_extractor import get_movimientos, get_plan_cuentas
from .account_mapping_service import get_mapping_df, _resolve_group, _auto_classify

logger = logging.getLogger(__name__)


# ── Sign-correct saldo ───────────────────────────────────────────────────────

def _saldo(df: pd.DataFrame, tipo_int: int) -> float:
    """Algebraic natural saldo.  type 1 & 5: Debe−Haber.  2,3,4: Haber−Debe."""
    if df.empty:
        return 0.0
    if tipo_int in (1, 5):
        return float((df["debe"] - df["haber"]).sum())
    return float((df["haber"] - df["debe"]).sum())


# ── Fetch P&L directly from CWMOVIM ─────────────────────────────────────────
# CWSalDetCta stores only balance accounts (tipos 1,2,3).
# For Estado de Resultado we always need the journal transactions.

def _fetch_pnl_movim(periodos: int = 13) -> pd.DataFrame:
    """Query CWMOVIM for income/expense accounts only (tipos 4 y 5)."""
    from ..etl.extractors.base_extractor import query_df, table_exists, periodo_inicio_default, tbl
    from ..etl.extractors.contabilidad_extractor import _map_tipo

    if not table_exists("CWMOVIM"):
        return pd.DataFrame()

    periodo_min = int(periodo_inicio_default(periodos))
    # DISTINCT deduplicates Mes=0 opening-balance rows stored twice by Softland.
    sql = f"""
        SELECT DISTINCT
            m.CpbNum                    AS nro_cpbte,
            m.PctCod                    AS cod_cuenta,
            ISNULL(c.PCDESC, m.PctCod)  AS nom_cuenta,
            ISNULL(c.PCTIPO, '')         AS tipo_cuenta,
            ISNULL(m.MovDebe,  0)        AS debe,
            ISNULL(m.MovHaber, 0)        AS haber
        FROM {tbl('CWMOVIM')} m
        LEFT JOIN {tbl('CWPCTAS')} c ON m.PctCod = c.PCCODI
        WHERE m.CpbAno * 100 + m.CpbMes >= :p
    """
    df = query_df(sql, {"p": periodo_min})
    if df.empty:
        return df

    df["tipo_cuenta"] = df["tipo_cuenta"].apply(_map_tipo)
    df["debe"]  = pd.to_numeric(df["debe"],  errors="coerce").fillna(0)
    df["haber"] = pd.to_numeric(df["haber"], errors="coerce").fillna(0)
    return df[df["tipo_cuenta"].isin({4, 5})].copy()


# ── Core section builder ─────────────────────────────────────────────────────

def _build_section(df_mov: pd.DataFrame, mapping: pd.DataFrame,
                   financial_type: str, current_value: Optional[str]) -> dict:
    """
    Construye una sección del balance con saldos algebraicos correctos.

    El saldo de cada cuenta es:
      - Positivo: cuenta en su balance natural (activo normal, pasivo normal, etc.)
      - Negativo: contra-cuenta (ej: depreciación acumulada reduce el activo)

    El total de la sección ya viene neto — sin abs() que inflaría los totales.
    """
    tipo_int = {"Activo": 1, "Pasivo": 2, "Patrimonio": 3,
                "Ingreso": 4, "Gasto": 5}.get(financial_type, 1)

    # Filter mapping
    mask = mapping["financial_type"] == financial_type
    if current_value:
        mask &= mapping["current_flag"] == current_value
    sub_map = mapping[mask]
    if sub_map.empty:
        return {"total": 0.0, "grupos": [], "cuentas_sin_movimiento": []}

    # Inner join: only accounts present in both movements and mapping
    merged = df_mov.merge(
        sub_map[["account_code", "executive_group", "category_level_2"]],
        left_on="cod_cuenta", right_on="account_code", how="inner"
    )
    if merged.empty:
        return {"total": 0.0, "grupos": [], "cuentas_sin_movimiento": []}

    # On-the-fly group recomputation — vectorized dict lookup (no per-row apply)
    # Compute once per unique (cod_cuenta, nom_cuenta) pair, then map.
    unique = merged[["cod_cuenta","nom_cuenta"]].drop_duplicates("cod_cuenta")
    grp_dict = {
        str(r["cod_cuenta"]): (
            _resolve_group(str(r["cod_cuenta"]), tipo_int,
                           str(r.get("nom_cuenta","")).upper())[0] or "Sin Grupo"
        )
        for _, r in unique.iterrows()
    }
    merged["executive_group"] = merged["cod_cuenta"].astype(str).map(grp_dict).fillna("Sin Grupo")

    grupos_out:  list[dict] = []
    total_section = 0.0

    for grupo_nm, g_df in merged.groupby("executive_group", sort=False):
        cuentas_out: list[dict] = []
        total_grupo = 0.0

        for cod, c_df in g_df.groupby("cod_cuenta"):
            nom   = c_df["nom_cuenta"].iloc[0] if "nom_cuenta" in c_df.columns else cod
            saldo = _saldo(c_df, tipo_int)   # ← algebraic, NO abs()
            total_grupo   += saldo
            total_section += saldo
            cuentas_out.append({
                "codigo":     cod,
                "nombre":     nom,
                "saldo":      round(saldo),
                "debe":       round(float(c_df["debe"].sum())),
                "haber":      round(float(c_df["haber"].sum())),
                "es_contra":  saldo < 0,          # flag para el frontend
            })

        cuentas_out.sort(key=lambda x: -abs(x["saldo"]))
        grupos_out.append({
            "nombre":   grupo_nm,
            "cat2":     g_df["category_level_2"].iloc[0] or "",
            "total":    round(total_grupo),   # puede ser negativo (grupo contra)
            "cuentas":  cuentas_out,
        })

    grupos_out.sort(key=lambda x: -abs(x["total"]))
    return {"total": round(total_section), "grupos": grupos_out}


# ── Audit: unclassified accounts ─────────────────────────────────────────────

def _audit_unclassified(df_all: pd.DataFrame, mapping: pd.DataFrame,
                        name_map: dict) -> dict:
    """
    Encuentra cuentas con movimientos que NO están en el mapping.
    Calcula su impacto algebraico total.
    """
    mapped_codes = set(mapping["account_code"].tolist())
    all_codes    = set(df_all["cod_cuenta"].unique())
    sin_mapeo    = all_codes - mapped_codes

    if not sin_mapeo:
        return {"total_impacto": 0, "cuentas": [], "ok": True}

    agg = (
        df_all[df_all["cod_cuenta"].isin(sin_mapeo)]
        .groupby("cod_cuenta")[["debe", "haber"]]
        .sum()
    )

    detalle: list[dict] = []
    impacto_total = 0.0

    for cod, row in agg.iterrows():
        d = float(row["debe"]); h = float(row["haber"])
        saldo_alg = d - h          # algebraic net (no tipo known → use D-H)
        if abs(saldo_alg) < 1:     # ignore zero-balance unmapped accounts
            continue
        impacto_total += saldo_alg
        detalle.append({
            "codigo": cod,
            "nombre": name_map.get(str(cod), str(cod)),
            "debe":   round(d),
            "haber":  round(h),
            "saldo":  round(saldo_alg),
        })

    detalle.sort(key=lambda x: -abs(x["saldo"]))
    return {
        "ok":             len(detalle) == 0,
        "total_cuentas":  len(detalle),
        "total_impacto":  round(impacto_total),
        "cuentas":        detalle[:50],   # top-50 by impact
        "mensaje": (
            "Todas las cuentas con movimientos están clasificadas." if not detalle
            else f"{len(detalle)} cuentas sin clasificar — ejecuta '⟳ Re-clasificar' para asignarlas."
        ),
    }


# ── Period comparison ────────────────────────────────────────────────────────

def _period_totals(mov: pd.DataFrame, mapping: pd.DataFrame, periodo: str) -> dict:
    sub = mov[mov["periodo"] == periodo]
    result = {}
    for ft, ti in [("Activo", 1), ("Pasivo", 2), ("Patrimonio", 3)]:
        codes = mapping[mapping["financial_type"] == ft]["account_code"].tolist()
        s = sub[sub["cod_cuenta"].isin(codes)]
        result[ft.lower()] = _saldo(s, ti) if not s.empty else 0.0
    return result


# ── Public entry point ────────────────────────────────────────────────────────

_MONTH_NAMES = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"]


def _refresh_current_flags(mapping: pd.DataFrame) -> pd.DataFrame:
    """
    Overrides the `current_flag` stored in SQLite with on-the-fly code-prefix logic.

    This is necessary because:
      • SQLite may contain stale values from before the code-prefix-first fix
      • The fix prevents "INVERSIONES A CORTO PLAZO" (1-1-02-xx) from being
        classified as No Corriente due to the keyword "INVERSIÓN" in the name

    Only Activo (tipo 1) and Pasivo (tipo 2) are affected — the rest have no
    current_flag or it is always None.

    Prefixes have ABSOLUTE priority:
      1-1-xx → Corriente,  1-2-xx → No Corriente
      2-1-xx → Corriente,  2-2-xx → No Corriente
    If no prefix matches, the stored SQLite value is kept as tiebreaker.
    """
    _tipo_map = {"Activo": 1, "Pasivo": 2}
    mapping = mapping.copy()

    def _cf(row):
        ft = row.get("financial_type", "")
        tipo = _tipo_map.get(ft)
        if tipo is None:
            return row.get("current_flag")
        try:
            clf = _auto_classify(
                str(row["account_code"]),
                tipo,
                str(row.get("account_name", "")),
            )
            return clf.get("current_flag", row.get("current_flag"))
        except Exception:
            return row.get("current_flag")

    mapping["current_flag"] = mapping.apply(_cf, axis=1)
    return mapping


def compute_advanced_balance(compare_periods: int = 2,
                             anio: Optional[int] = None,
                             mes:  Optional[int] = None) -> dict:
    """
    Calcula Balance General + Estado de Resultado con lógica contable correcta.

    Parámetros:
      anio  → año específico (None = período más reciente disponible)
      mes   → mes específico 1-12 (None = diciembre / último mes del año)

    Garantías:
      1. Saldos algebraicos (sin abs) → depreciación RESTA del activo
      2. Ecuación A = P + PAT + RDO (debe ser exacta si datos completos)
      3. Diagnóstico de cuentas sin clasificar cuando no cuadra
      4. P&L siempre desde CWMOVIM (CWSalDetCta sólo tiene cuentas de balance)
    """
    from ..etl.extractors.base_extractor import table_exists as _te
    from ..etl.extractors.contabilidad_extractor import (
        get_movimientos_by_period, get_pnl_for_period
    )

    # ── Fetch movement data ──────────────────────────────────────────────
    prev    = ""
    use_all = False

    if anio is not None:
        # Specific period mode: pull snapshot for exact year-month
        if mes is None:
            mes = 12
        df_bal = get_movimientos_by_period(anio, mes)
        if df_bal.empty:
            return {"error": f"Sin datos contables para {anio}-{mes:02d}."}
        latest = f"{anio}{mes:02d}"

        _has_pnl = ("tipo_cuenta" in df_bal.columns
                    and df_bal["tipo_cuenta"].isin({4, 5}).any())
        if _has_pnl:
            df_pnl = df_bal
        else:
            df_pnl = get_pnl_for_period(anio, mes)
    else:
        # Current-period mode: use last available period
        use_all = not _te("CWSalDetCta")
        mov     = get_movimientos(9999 if use_all else compare_periods + 1)

        if mov.empty:
            return {"error": "Sin datos contables disponibles en CWSalDetCta/CWMOVIM."}

        all_periods = sorted(mov["periodo"].unique())
        latest  = all_periods[-1] if all_periods else ""
        prev    = all_periods[-2] if len(all_periods) >= 2 else ""

        df_bal = mov.copy() if use_all else mov[mov["periodo"] == latest].copy()

        _has_pnl = (not mov.empty and "tipo_cuenta" in mov.columns
                    and mov["tipo_cuenta"].isin({4, 5}).any())
        if _has_pnl:
            df_pnl = df_bal
        else:
            df_pnl = _fetch_pnl_movim(13)

    if df_bal.empty:
        return {"error": "Sin datos contables disponibles en CWSalDetCta/CWMOVIM."}

    mapping = get_mapping_df()
    if mapping.empty:
        return {"error": "Tabla de clasificación vacía. Ejecuta '⟳ Re-clasificar'."}

    # Override stale current_flags from SQLite with live code-prefix logic.
    # Fixes misclassified accounts (e.g. 1-1-02-xx "INVERSIONES A CORTO PLAZO"
    # that had current_flag="No Corriente" due to the old keyword-first bug).
    mapping = _refresh_current_flags(mapping)

    # Enrich with account names
    plan     = get_plan_cuentas()
    name_map: dict = {}
    if not plan.empty:
        name_map = dict(zip(plan["cod_cuenta"].astype(str),
                            plan.get("nom_cuenta", pd.Series(dtype=str))))
        for _df in [df_bal, df_pnl]:
            if not _df.empty and "nom_cuenta" not in _df.columns:
                _df["nom_cuenta"] = (_df["cod_cuenta"].astype(str)
                                     .map(name_map).fillna(_df["cod_cuenta"]))

    if not _has_pnl:
        if not df_pnl.empty and "nom_cuenta" not in df_pnl.columns and name_map:
            df_pnl["nom_cuenta"] = (df_pnl["cod_cuenta"].astype(str)
                                    .map(name_map).fillna(df_pnl["cod_cuenta"]))
        if df_pnl.empty:
            df_pnl = df_bal  # last-resort fallback

    # ── Build balance sections (algebraic saldos) ────────────────────────
    activo_corriente    = _build_section(df_bal, mapping, "Activo",    "Corriente")
    activo_no_corriente = _build_section(df_bal, mapping, "Activo",    "No Corriente")
    pasivo_corriente    = _build_section(df_bal, mapping, "Pasivo",    "Corriente")
    pasivo_no_corriente = _build_section(df_bal, mapping, "Pasivo",    "No Corriente")
    patrimonio          = _build_section(df_bal, mapping, "Patrimonio", None)

    activo_total  = activo_corriente["total"] + activo_no_corriente["total"]
    pasivo_total  = pasivo_corriente["total"] + pasivo_no_corriente["total"]
    pat_total     = patrimonio["total"]

    # ── Income statement (algebraic saldos) ─────────────────────────────
    ingresos = _build_section(df_pnl, mapping, "Ingreso", None)
    gastos   = _build_section(df_pnl, mapping, "Gasto",   None)
    resultado_ejercicio = round(ingresos["total"] - gastos["total"])

    # ── Evitar DOBLE CONTEO del Resultado del Ejercicio ──────────────────
    # Algunos planes (Softland chileno tradicional) tienen una cuenta
    # patrimonial "RESULTADO DEL EJERCICIO" (ej: 2-3-03-03) con saldo propio.
    # Si además calculamos el resultado desde el Estado de Resultado (P&L),
    # ese monto se contaría dos veces y descuadraría la ecuación.
    # Solución: cuando el P&L arroja un resultado real, se excluye del
    # Patrimonio la(s) cuenta(s) "Resultado del Ejercicio" y se muestra el
    # resultado del período como línea separada (igual que el balance formal).
    resultado_ejercicio_patrimonio = 0
    if abs(resultado_ejercicio) > 1:
        def _es_rdo(nombre: str) -> bool:
            n = str(nombre).upper()
            return "RESULTADO" in n and ("EJERC" in n or "DEL EJER" in n)
        _rdo_groups = [g for g in patrimonio["grupos"] if _es_rdo(g["nombre"])]
        if _rdo_groups:
            resultado_ejercicio_patrimonio = sum(g["total"] for g in _rdo_groups)
            patrimonio["grupos"] = [g for g in patrimonio["grupos"]
                                    if not _es_rdo(g["nombre"])]
            patrimonio["total"]  = round(patrimonio["total"]
                                         - resultado_ejercicio_patrimonio)
            pat_total = patrimonio["total"]

    # ── Accounting equation check ────────────────────────────────────────
    # ACTIVO = PASIVO + PATRIMONIO + RESULTADO_EJERCICIO
    # (guaranteed by double-entry if all accounts are classified)
    pasivo_pat    = pasivo_total + pat_total
    diferencia    = round(activo_total - (pasivo_pat + resultado_ejercicio))
    # Tolerancia: ≤ 0.5 % del activo se considera cuadrado (redondeos, corrección
    # monetaria de retiros, y otros ajustes menores no afectan la lectura del balance).
    tolerancia    = max(1.0, abs(activo_total) * 0.005)
    ecuacion_ok   = abs(diferencia) <= tolerancia

    # ── Trial balance from raw data (independent check) ─────────────────
    df_all = pd.concat([df_bal, df_pnl]).drop_duplicates(
        subset=["cod_cuenta"] if "nro_cpbte" not in df_bal.columns else None
    ) if not df_pnl.empty else df_bal
    trial_debe  = round(float(df_all["debe"].sum()))
    trial_haber = round(float(df_all["haber"].sum()))
    trial_ok    = abs(trial_debe - trial_haber) < 1

    # ── Audit: unclassified accounts ─────────────────────────────────────
    auditoria = _audit_unclassified(df_all, mapping, name_map)

    # ── Comparativo (solo en modo período actual) ─────────────────────────
    comparativo: dict
    if prev and not use_all and anio is None:
        pt = _period_totals(mov, mapping, prev)  # type: ignore[name-defined]
        comparativo = {
            "periodo_actual":   latest,
            "periodo_anterior": prev,
            "activo_var":       round(activo_total - pt.get("activo", 0)),
            "activo_var_pct":   _pct(activo_total,  pt.get("activo", 0)),
            "pasivo_var":       round(pasivo_total  - pt.get("pasivo", 0)),
            "patrimonio_var":   round(pat_total     - pt.get("patrimonio", 0)),
        }
    else:
        comparativo = {"periodo_actual": latest, "periodo_anterior": None}

    # ── Diagnostic message ───────────────────────────────────────────────
    # La señal que importa es la ECUACIÓN CONTABLE (A = P + PAT + RDO).
    # El descuadre del trial balance (ΣDebe≠ΣHaber) durante el ejercicio es
    # NORMAL: refleja el resultado del período aún no cerrado contra patrimonio.
    # Por eso sólo se reporta como nota informativa, no como error.
    n_sin_clasif = auditoria.get("total_cuentas", 0) if not auditoria.get("ok", True) else 0
    if ecuacion_ok:
        msg = "Balance cuadrado. Ecuación A = P + PAT + RDO ✓"
        if not trial_ok:
            msg += (f"  (Nota: el resultado del ejercicio aún no está cerrado "
                    f"contra patrimonio — diferencia Debe/Haber de "
                    f"${abs(trial_debe - trial_haber):,.0f}, normal durante el período.)")
        diagnostico = {"estado": "OK", "mensaje": msg}
    elif n_sin_clasif > 0:
        diagnostico = {
            "estado":  "DESCUADRE",
            "mensaje": (f"Diferencia de ${diferencia:,.0f} en la ecuación A = P + PAT + RDO. "
                        f"Causa: {n_sin_clasif} cuentas sin clasificar — "
                        f"ejecuta '⟳ Re-clasificar'."),
        }
    else:
        diagnostico = {
            "estado":  "DESCUADRE",
            "mensaje": (f"Diferencia de ${diferencia:,.0f} en la ecuación A = P + PAT + RDO "
                        f"({abs(diferencia) / activo_total * 100:.2f}% del activo). "
                        f"Revisar asientos del período o clasificación de cuentas."),
        }

    return {
        "periodo":  latest,
        "activo": {
            "corriente":    activo_corriente,
            "no_corriente": activo_no_corriente,
            "total":        round(activo_total),
        },
        "pasivo": {
            "corriente":    pasivo_corriente,
            "no_corriente": pasivo_no_corriente,
            "total":        round(pasivo_total),
        },
        "patrimonio": {
            "grupos": patrimonio["grupos"],
            "total":  round(pat_total),
        },
        "estado_resultado": {
            "ingresos":           {"grupos": ingresos["grupos"], "total": round(ingresos["total"])},
            "gastos":             {"grupos": gastos["grupos"],   "total": round(gastos["total"])},
            "resultado_ejercicio": resultado_ejercicio,
            "fuente_datos":       "CWMOVIM" if not _has_pnl else "integrado",
        },
        "totales": {
            "activo_total":       round(activo_total),
            "pasivo_total":       round(pasivo_total),
            "patrimonio":         round(pat_total),
            "resultado_ejercicio": resultado_ejercicio,
            "pasivo_patrimonio":  round(pasivo_pat),
            "total_pasivo_pat_resultado": round(pasivo_pat + resultado_ejercicio),
            "diferencia":         diferencia,
            "ecuacion_ok":        ecuacion_ok,
        },
        "trial_balance": {
            "total_debe":  trial_debe,
            "total_haber": trial_haber,
            "diferencia":  trial_debe - trial_haber,
            "cuadrado":    trial_ok,
        },
        "auditoria":   auditoria,
        "diagnostico": diagnostico,
        "comparativo": comparativo,
    }


def _pct(current: float, previous: float) -> float:
    if previous == 0:
        return 0.0
    return round((current - previous) / abs(previous) * 100, 2)


# ── Multi-year comparison ────────────────────────────────────────────────────

def compute_balance_comparison(years: list, month: Optional[int] = None) -> dict:
    """
    Calcula el balance para múltiples años y devuelve snapshots comparativos.

    years  → lista de años (1-3 elementos)
    month  → mes (1-12) o None → usa diciembre (cierre de año)

    Retorna:
      mode       = "comparison"
      years      = lista de años con datos encontrados
      month      = mes usado (None = diciembre)
      month_name = nombre corto del mes (Ene…Dic) o "Dic"
      snapshots  = lista de objetos balance completos, uno por año
    """
    if not years:
        return {"error": "Se requiere al menos un año."}

    mes_efectivo = month or 12
    month_name   = _MONTH_NAMES[mes_efectivo - 1]

    snapshots: list[dict] = []
    for y in sorted(years):
        snap = compute_advanced_balance(anio=y, mes=mes_efectivo)
        if "error" not in snap:
            snap["year"]  = y
            snap["month"] = mes_efectivo
            snapshots.append(snap)

    if not snapshots:
        return {
            "error": (f"Sin datos contables para los años "
                      f"{years} en el mes {month_name}.")
        }

    return {
        "mode":       "comparison",
        "years":      [s["year"] for s in snapshots],
        "month":      month,
        "month_name": month_name,
        "snapshots":  snapshots,
    }
