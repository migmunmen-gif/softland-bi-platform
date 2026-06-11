"""
Accounting Panels Engine — Fase 1 (todo desde Softland, SOLO LECTURA).

Datos del módulo Análisis Contable → pestaña "Operación / Tributario".
TODOS los paneles son por PERÍODO (año/mes): el dato es sensible y debe
corresponder al período seleccionado.

  • Cuentas por cobrar (rubro 1-1-03/04)   → saldo del Balance al período
  • Deudores incobrables (1-1-03-10)        → saldo del Balance + movs con glosa
  • Notas de crédito emitidas (por cliente) → dte_doccab TipoDTE=61 del período
  • Retiros (detalle mensual: qué/cuándo)   → CWMOVIM 2-3-04-xx
  • PPM (vol 1-1-07-03 / oblig 1-1-07-02)   → pagos (débitos) del año
  • Arriendos ingreso (3-2-01-01)           → del año hasta el período
  • Seguros (1-1-08-03 / 4-2-04-11/12)
  • IVA interino (F29 estimado) del mes
  • KPIs contables

Cuadre: saldos (CxC, incobrables, seguros activo) = Balance al período;
flujos (retiros, PPM, arriendos, gasto, IVA) = movimientos del año/mes.
F29 real (libro ventas/compras) → Fase 2 desde LibreDTE.
"""
from __future__ import annotations

import logging
import pandas as pd

from ..etl.extractors.base_extractor import query_df, tbl, table_exists

logger = logging.getLogger(__name__)

_MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]


def _flabel(ano: int, mes: int) -> str:
    return f"{_MESES[mes - 1]} {ano}" if 1 <= mes <= 12 else f"{ano}-{mes}"


def _ultimo_periodo() -> tuple[int, int]:
    """(año, mes) más reciente con datos en CWMOVIM."""
    try:
        df = query_df(f"""SELECT TOP 1 CpbAno AS a, CpbMes AS m FROM {tbl('CWMOVIM')}
                          WHERE CpbMes > 0 ORDER BY CpbAno DESC, CpbMes DESC""")
        if not df.empty:
            return int(df.iloc[0]["a"]), int(df.iloc[0]["m"])
    except Exception:
        pass
    import datetime
    n = datetime.date.today()
    return n.year, n.month


def _window(anio: int, mes: int, meses: int = 12) -> tuple[int, int]:
    """Ventana [pmin, pmax] YYYYMM de N meses terminando en (anio, mes)."""
    pmax = anio * 100 + mes
    y, m = anio, mes
    for _ in range(meses - 1):
        m -= 1
        if m == 0:
            m = 12; y -= 1
    return y * 100 + m, pmax


# ─────────────────────────────────────────────────────────────────────────────
# Helpers CWMOVIM (scoped al período)
# ─────────────────────────────────────────────────────────────────────────────
def _saldo_anio(prefijo: str, debit_normal: bool, anio: int, hasta_mes: int = 12,
                solo_debe: bool = False) -> float:
    """Suma del AÑO hasta el mes (flujo). solo_debe=True → solo MovDebe (pagos)."""
    if not table_exists("CWMOVIM"):
        return 0.0
    sql = f"""
        SELECT ISNULL(SUM(MovDebe),0) AS debe, ISNULL(SUM(MovHaber),0) AS haber
        FROM {tbl('CWMOVIM')}
        WHERE PctCod LIKE :pref AND CpbAno = :anio AND CpbMes > 0 AND CpbMes <= :hm
    """
    df = query_df(sql, {"pref": prefijo + "%", "anio": anio, "hm": hasta_mes})
    if df.empty:
        return 0.0
    debe = float(df.iloc[0]["debe"] or 0); haber = float(df.iloc[0]["haber"] or 0)
    if solo_debe:
        return debe
    return debe - haber if debit_normal else haber - debe


def _serie_mensual(prefijo: str, debit_normal: bool, anio: int, mes: int,
                   meses: int = 12, solo_debe: bool = False) -> list[dict]:
    """Serie mensual en la ventana de N meses terminando en (anio, mes)."""
    if not table_exists("CWMOVIM"):
        return []
    pmin, pmax = _window(anio, mes, meses)
    val_expr = "ISNULL(SUM(MovDebe),0)" if solo_debe else \
               ("ISNULL(SUM(MovDebe),0)-ISNULL(SUM(MovHaber),0)" if debit_normal
                else "ISNULL(SUM(MovHaber),0)-ISNULL(SUM(MovDebe),0)")
    sql = f"""
        SELECT CpbAno AS ano, CpbMes AS mes, {val_expr} AS val
        FROM {tbl('CWMOVIM')}
        WHERE PctCod LIKE :pref AND CpbMes > 0
          AND (CpbAno*100+CpbMes) >= :pmin AND (CpbAno*100+CpbMes) <= :pmax
        GROUP BY CpbAno, CpbMes
    """
    df = query_df(sql, {"pref": prefijo + "%", "pmin": pmin, "pmax": pmax})
    if df.empty:
        return []
    df = df.sort_values(["ano", "mes"])
    return [{"periodo": f"{int(r.ano)}{int(r.mes):02d}", "label": _flabel(int(r.ano), int(r.mes)),
             "valor": round(float(r.val))} for r in df.itertuples()]


# ─────────────────────────────────────────────────────────────────────────────
# 1. Cuentas por cobrar — desglose por sub-cuenta (del Balance al período)
# ─────────────────────────────────────────────────────────────────────────────
def _cxc_cuentas(bal: dict) -> list[dict]:
    cuentas: list[dict] = []
    try:
        for g in bal.get("activo", {}).get("corriente", {}).get("grupos", []):
            if "COBRAR" in str(g.get("cat2", "")).upper():
                for c in g.get("cuentas", []):
                    cuentas.append({"cod": str(c["codigo"]), "nombre": str(c["nombre"]),
                                    "saldo": round(float(c["saldo"]))})
    except Exception as exc:
        logger.warning("_cxc_cuentas: %s", exc)
    return cuentas


def compute_cxc(bal: dict) -> dict:
    cuentas = _cxc_cuentas(bal)
    cobrables = [c for c in cuentas if not c["cod"].startswith("1-1-03-10")]
    cobrables.sort(key=lambda x: -abs(x["saldo"]))
    return {
        "cuentas": cobrables,
        "total_cxc": round(sum(c["saldo"] for c in cuentas)),
        "periodo": bal.get("periodo", ""),
    }


# ─────────────────────────────────────────────────────────────────────────────
# 2. Deudores incobrables (1-1-03-10): saldo del Balance + movs con glosa
# ─────────────────────────────────────────────────────────────────────────────
def compute_incobrables(bal: dict, anio: int, mes: int, top_n: int = 60) -> dict:
    saldo = next((c["saldo"] for c in _cxc_cuentas(bal) if c["cod"].startswith("1-1-03-10")), 0.0)
    movimientos = []
    if table_exists("CWMOVIM"):
        pmin, pmax = _window(anio, mes, 24)
        sql = f"""
            SELECT m.CpbFec AS fecha, ISNULL(m.MovGlosa,'') AS glosa, ISNULL(m.CodAux,'') AS cod_aux,
                   ISNULL(m.MovDebe,0)-ISNULL(m.MovHaber,0) AS monto
            FROM {tbl('CWMOVIM')} m
            WHERE m.PctCod LIKE '1-1-03-10%' AND m.CpbMes > 0
              AND (m.CpbAno*100+m.CpbMes) <= :pmax
              AND (ISNULL(m.MovDebe,0) <> 0 OR ISNULL(m.MovHaber,0) <> 0)
        """
        try:
            df = query_df(sql, {"pmax": pmax})
            if not df.empty:
                df["monto"] = pd.to_numeric(df["monto"], errors="coerce").fillna(0)
                df["fecha_dt"] = pd.to_datetime(df["fecha"], errors="coerce")
                df = df.sort_values("fecha_dt", ascending=False)
                movimientos = [{
                    "fecha": r["fecha_dt"].strftime("%d-%m-%Y") if pd.notna(r["fecha_dt"]) else "",
                    "glosa": str(r["glosa"] or "")[:55], "cod_aux": str(r["cod_aux"] or ""),
                    "monto": round(float(r["monto"])),
                } for _, r in df.head(top_n).iterrows()]
        except Exception as exc:
            logger.warning("compute_incobrables: %s", exc)
    return {"movimientos": movimientos, "total": round(saldo), "n": len(movimientos)}


# ─────────────────────────────────────────────────────────────────────────────
# 3. Notas de crédito emitidas — por cliente (dte_doccab TipoDTE=61) del año
# ─────────────────────────────────────────────────────────────────────────────
def compute_notas_credito(anio: int, mes: int) -> dict:
    if not table_exists("dte_doccab"):
        return {"clientes": [], "n_docs": 0, "total_neto": 0, "total_iva": 0, "total": 0}
    pmin = anio * 100 + 1   # desde enero del año
    pmax = anio * 100 + mes
    sql = f"""
        SELECT ISNULL(NULLIF(RznSocRecep,''), RUTRecep) AS cliente, ISNULL(RUTRecep,'') AS rut,
               COUNT(*) AS n_nc,
               ISNULL(SUM(ISNULL(MntNeto,0)+ISNULL(MntExe,0)),0) AS neto,
               ISNULL(SUM(ISNULL(IVA,0)),0) AS iva, ISNULL(SUM(ISNULL(MntTotal,0)),0) AS total
        FROM {tbl('dte_doccab')}
        WHERE TipoDTE = 61
          AND (YEAR(FchEmis)*100 + MONTH(FchEmis)) >= :pmin
          AND (YEAR(FchEmis)*100 + MONTH(FchEmis)) <= :pmax
        GROUP BY ISNULL(NULLIF(RznSocRecep,''), RUTRecep), ISNULL(RUTRecep,'')
    """
    try:
        df = query_df(sql, {"pmin": pmin, "pmax": pmax})
    except Exception as exc:
        logger.warning("compute_notas_credito: %s", exc)
        return {"clientes": [], "n_docs": 0, "total_neto": 0, "total_iva": 0, "error": str(exc)}
    if df.empty:
        return {"clientes": [], "n_docs": 0, "n_clientes": 0, "total_neto": 0, "total_iva": 0, "total": 0}
    for c in ("neto", "iva", "total"):
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0)
    df = df.sort_values("total", ascending=False)
    clientes = [{"cliente": str(r["cliente"] or "")[:40], "rut": str(r["rut"] or ""),
                 "n_nc": int(r["n_nc"]), "neto": round(float(r["neto"])),
                 "iva": round(float(r["iva"])), "total": round(float(r["total"]))}
                for _, r in df.iterrows()]
    return {"clientes": clientes, "n_docs": int(df["n_nc"].sum()), "n_clientes": len(clientes),
            "total_neto": round(float(df["neto"].sum())), "total_iva": round(float(df["iva"].sum())),
            "total": round(float(df["total"].sum()))}


# ─────────────────────────────────────────────────────────────────────────────
# 4. Retiros — detalle mensual (qué/cuándo) — CWMOVIM 2-3-04-xx
# ─────────────────────────────────────────────────────────────────────────────
def compute_retiros(anio: int, mes: int, top_n: int = 80) -> dict:
    if not table_exists("CWMOVIM"):
        return {"movimientos": [], "serie": [], "total_acum": 0}
    pmin, pmax = _window(anio, mes, 12)
    sql = f"""
        SELECT m.CpbFec AS fecha, ISNULL(c.PCDESC, m.PctCod) AS socio,
               ISNULL(m.MovGlosa,'') AS glosa, ISNULL(m.MovDebe,0)-ISNULL(m.MovHaber,0) AS monto
        FROM {tbl('CWMOVIM')} m LEFT JOIN {tbl('CWPCTAS')} c ON m.PctCod = c.PCCODI
        WHERE m.PctCod LIKE '2-3-04%' AND m.CpbMes > 0
          AND (m.CpbAno*100+m.CpbMes) >= :pmin AND (m.CpbAno*100+m.CpbMes) <= :pmax
          AND (ISNULL(m.MovDebe,0) <> 0 OR ISNULL(m.MovHaber,0) <> 0)
    """
    movimientos = []
    try:
        df = query_df(sql, {"pmin": pmin, "pmax": pmax})
        if not df.empty:
            df["monto"] = pd.to_numeric(df["monto"], errors="coerce").fillna(0)
            df["fecha_dt"] = pd.to_datetime(df["fecha"], errors="coerce")
            df = df.sort_values("fecha_dt", ascending=False)
            movimientos = [{
                "fecha": r["fecha_dt"].strftime("%d-%m-%Y") if pd.notna(r["fecha_dt"]) else "",
                "socio": str(r["socio"]), "glosa": str(r["glosa"] or "")[:50],
                "monto": round(float(r["monto"])),
            } for _, r in df.head(top_n).iterrows()]
    except Exception as exc:
        logger.warning("compute_retiros: %s", exc)
    return {
        "movimientos": movimientos,
        "serie": _serie_mensual("2-3-04", True, anio, mes),
        "total_acum": round(_saldo_anio("2-3-04", True, anio, mes)),
    }


# ─────────────────────────────────────────────────────────────────────────────
# 5. PPM (pagos = débitos del año hasta el mes)
# ─────────────────────────────────────────────────────────────────────────────
def compute_ppm(anio: int, mes: int) -> dict:
    vol   = _serie_mensual("1-1-07-03", True, anio, mes, solo_debe=True)
    oblig = _serie_mensual("1-1-07-02", True, anio, mes, solo_debe=True)
    vmap = {x["periodo"]: x["valor"] for x in vol}
    omap = {x["periodo"]: x["valor"] for x in oblig}
    periodos = sorted(set(list(vmap) + list(omap)))
    serie = [{"periodo": p, "label": next((x["label"] for x in vol + oblig if x["periodo"] == p), p),
              "voluntario": vmap.get(p, 0), "obligatorio": omap.get(p, 0)} for p in periodos]
    return {
        "serie": serie,
        "total_vol":   round(_saldo_anio("1-1-07-03", True, anio, mes, solo_debe=True)),
        "total_oblig": round(_saldo_anio("1-1-07-02", True, anio, mes, solo_debe=True)),
    }


# ─────────────────────────────────────────────────────────────────────────────
# 6. Arriendos (ingreso) — 3-2-01-01 del año hasta el mes
# ─────────────────────────────────────────────────────────────────────────────
def compute_arriendos(anio: int, mes: int) -> dict:
    serie = _serie_mensual("3-2-01-01", False, anio, mes)
    return {
        "serie": serie,
        "total": round(_saldo_anio("3-2-01-01", False, anio, mes)),
        "ultimo_mes": serie[-1]["valor"] if serie else 0,
    }


# ─────────────────────────────────────────────────────────────────────────────
# 7. Seguros — saldo (activo/pasivo) all-time; gasto = año hasta el mes
# ─────────────────────────────────────────────────────────────────────────────
def _saldo_total(prefijo: str, debit_normal: bool, hasta: int) -> float:
    if not table_exists("CWMOVIM"):
        return 0.0
    sql = f"""SELECT ISNULL(SUM(MovDebe),0) AS debe, ISNULL(SUM(MovHaber),0) AS haber
              FROM {tbl('CWMOVIM')} WHERE PctCod LIKE :pref AND (CpbAno*100+CpbMes) <= :hasta"""
    df = query_df(sql, {"pref": prefijo + "%", "hasta": hasta})
    if df.empty:
        return 0.0
    debe = float(df.iloc[0]["debe"] or 0); haber = float(df.iloc[0]["haber"] or 0)
    return debe - haber if debit_normal else haber - debe


def compute_seguros(anio: int, mes: int) -> dict:
    pmax = anio * 100 + mes
    cuentas = [
        ("1-1-08-03", "Seguros Vigentes",        True,  "activo"),
        ("4-2-04-11", "Seguros Generales",        True,  "gasto"),
        ("4-2-04-12", "Seguros Mercaderías Imp.", True,  "gasto"),
        ("2-1-06-02", "Seguros por Pagar",        False, "pasivo"),
    ]
    items = []
    for cod, nom, debit, clase in cuentas:
        saldo = _saldo_total(cod, debit, pmax) if clase in ("activo", "pasivo") \
                else _saldo_anio(cod, debit, anio, mes)
        if abs(saldo) < 1:
            continue
        items.append({"cod_cuenta": cod, "nombre": nom, "clase": clase, "saldo": round(saldo)})
    return {"items": items,
            "total_vigente": round(sum(i["saldo"] for i in items if i["clase"] == "activo")),
            "total_gasto":   round(sum(i["saldo"] for i in items if i["clase"] == "gasto"))}


# ─────────────────────────────────────────────────────────────────────────────
# 8. IVA interino (F29 estimado) del mes seleccionado
# ─────────────────────────────────────────────────────────────────────────────
def compute_iva_interino(anio: int, mes: int) -> dict:
    # movimiento del mes exacto por cuenta
    def mes_val(pref, debit):
        if not table_exists("CWMOVIM"):
            return 0.0
        sql = f"""SELECT ISNULL(SUM(MovDebe),0) AS d, ISNULL(SUM(MovHaber),0) AS h
                  FROM {tbl('CWMOVIM')} WHERE PctCod LIKE :p AND CpbAno=:a AND CpbMes=:m"""
        df = query_df(sql, {"p": pref + "%", "a": anio, "m": mes})
        if df.empty:
            return 0.0
        d = float(df.iloc[0]["d"] or 0); h = float(df.iloc[0]["h"] or 0)
        return d - h if debit else h - d
    debito  = mes_val("2-1-04-01", False)
    credito = mes_val("1-1-07-01", True)
    credimp = mes_val("1-1-07-06", True)
    a_pagar = debito - credito - credimp
    return {
        "periodo": _flabel(anio, mes),
        "lineas": [
            {"concepto": "IVA Débito Fiscal (ventas)",   "monto": round(debito)},
            {"concepto": "IVA Crédito Fiscal (compras)", "monto": round(-credito)},
            {"concepto": "IVA CF Importación",            "monto": round(-credimp)},
        ],
        "iva_a_pagar": round(a_pagar),
        "interino": True,
        "nota": "Estimación contable. F29 real (libro ventas/compras) en Fase 2 desde LibreDTE.",
    }


# ─────────────────────────────────────────────────────────────────────────────
# Períodos disponibles
# ─────────────────────────────────────────────────────────────────────────────
def periodos_disponibles() -> dict:
    try:
        df = query_df(f"""SELECT DISTINCT CpbAno AS anio, CpbMes AS mes FROM {tbl('CWMOVIM')}
                          WHERE CpbMes > 0""")
        if df.empty:
            return {"years": [], "periods": []}
        years = sorted({int(a) for a in df["anio"].unique()})
        periods = sorted([{"year": int(r["anio"]), "month": int(r["mes"])} for _, r in df.iterrows()],
                         key=lambda x: (x["year"], x["month"]))
        return {"years": years, "periods": periods}
    except Exception:
        return {"years": [], "periods": []}


# ─────────────────────────────────────────────────────────────────────────────
# All-in-one + KPIs
# ─────────────────────────────────────────────────────────────────────────────
def compute_accounting_panels(anio: int | None = None, mes: int | None = None) -> dict:
    if anio is None or mes is None:
        anio, mes = _ultimo_periodo()

    from .advanced_balance_engine import compute_advanced_balance
    bal = compute_advanced_balance(anio=anio, mes=mes)

    cxc     = compute_cxc(bal)
    inc     = compute_incobrables(bal, anio, mes)
    nc      = compute_notas_credito(anio, mes)
    retiros = compute_retiros(anio, mes)
    ppm     = compute_ppm(anio, mes)
    arr     = compute_arriendos(anio, mes)
    seg     = compute_seguros(anio, mes)
    iva     = compute_iva_interino(anio, mes)

    kpis = [
        {"id": "iva_pagar",    "label": "IVA a Pagar",  "value": iva.get("iva_a_pagar", 0), "unit": "$", "sub": f"F29 estim. {iva.get('periodo','')}"},
        {"id": "cxc_total",    "label": "CxC Total",     "value": cxc.get("total_cxc", 0),   "unit": "$", "sub": f"al {cxc.get('periodo','')}"},
        {"id": "incobrables",  "label": "Incobrables",   "value": inc.get("total", 0),       "unit": "$", "sub": "cta 1-1-03-10"},
        {"id": "retiros_acum", "label": "Retiros Año",   "value": retiros.get("total_acum", 0), "unit": "$", "sub": "Acum. del año"},
        {"id": "ppm_acum",     "label": "PPM Año",       "value": ppm.get("total_vol", 0) + ppm.get("total_oblig", 0), "unit": "$", "sub": "Vol. + Oblig."},
        {"id": "arriendos",    "label": "Arriendos Año", "value": arr.get("total", 0),       "unit": "$", "sub": "Ingreso acum."},
    ]
    return {
        "periodo": _flabel(anio, mes), "anio": anio, "mes": mes,
        "kpis": kpis,
        "cuentas_por_cobrar": cxc, "incobrables": inc, "notas_credito": nc,
        "retiros": retiros, "ppm": ppm, "arriendos": arr, "seguros": seg, "iva": iva,
    }
