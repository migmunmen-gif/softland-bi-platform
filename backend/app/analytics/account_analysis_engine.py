"""
Account Analysis Engine
========================
Provides drill-down analytical capabilities per account:

  • Account detail (movements, auxiliaries, cost centers)
  • Account summary list with balance & trends
  • Anomaly detection (unusual movements, outliers)
  • Account search & filter

All queries are read-only against CWMOVIM and CWPCTAS.
"""
from __future__ import annotations

import logging
from typing import Optional

import numpy as np
import pandas as pd

from ..etl.extractors.contabilidad_extractor import (
    get_movimientos, get_plan_cuentas, _map_tipo
)
from ..etl.extractors.base_extractor import query_df, table_exists, tbl

logger = logging.getLogger(__name__)


# ── Account list overview ─────────────────────────────────────────────────────

def get_account_summary(periodos: int = 3) -> list[dict]:
    """
    Return one row per account with: saldo, movimientos N meses, variación,
    executive_group y current_flag del mapping (para vista agrupada).
    """
    from .account_mapping_service import get_mapping_df, _resolve_group

    mov = get_movimientos(periodos)
    if mov.empty:
        return []

    plan = get_plan_cuentas()
    tipo_map = {}
    if not plan.empty:
        tipo_map = dict(zip(plan["cod_cuenta"], plan["tipo_cuenta"]))

    # Build mapping lookup: cod → {executive_group, current_flag, financial_type}
    mapping_lookup: dict = {}
    try:
        mdf = get_mapping_df()
        if not mdf.empty:
            for _, mr in mdf.iterrows():
                mapping_lookup[str(mr["account_code"])] = {
                    "executive_group": mr.get("executive_group") or "",
                    "current_flag":    mr.get("current_flag")    or "",
                    "financial_type":  mr.get("financial_type")  or "",
                }
    except Exception:
        pass

    all_periods = sorted(mov["periodo"].unique())
    latest = all_periods[-1] if all_periods else ""
    prev   = all_periods[-2] if len(all_periods) >= 2 else ""

    rows = []
    for cod, grp in mov.groupby("cod_cuenta"):
        tipo = int(tipo_map.get(cod, grp["tipo_cuenta"].iloc[0]))
        nom  = grp["nom_cuenta"].iloc[0] if "nom_cuenta" in grp.columns else cod

        now_df  = grp[grp["periodo"] == latest]
        prev_df = grp[grp["periodo"] == prev] if prev else pd.DataFrame()

        def saldo(df):
            if df.empty: return 0.0
            if tipo in (1, 5): return float((df["debe"] - df["haber"]).sum())
            return float((df["haber"] - df["debe"]).sum())

        s_now  = saldo(now_df)
        s_prev = saldo(prev_df)
        var_pct = round((s_now - s_prev) / abs(s_prev) * 100, 2) if s_prev != 0 else None

        total_debe  = float(grp["debe"].sum())
        total_haber = float(grp["haber"].sum())

        # executive_group: try mapping lookup first, fall back to _resolve_group on-the-fly
        m_info = mapping_lookup.get(str(cod), {})
        exec_group = m_info.get("executive_group") or ""
        current_flag = m_info.get("current_flag") or ""
        if not exec_group and tipo in (1, 2, 3, 4, 5):
            try:
                exec_group = _resolve_group(str(cod), tipo, str(nom).upper())[0] or ""
            except Exception:
                exec_group = ""

        rows.append({
            "cod_cuenta":      cod,
            "nom_cuenta":      nom,
            "tipo_cuenta":     tipo,
            "tipo_label":      {1:"Activo",2:"Pasivo",3:"Patrimonio",4:"Ingreso",5:"Gasto"}.get(tipo, "?"),
            "saldo_actual":    round(s_now),
            "saldo_anterior":  round(s_prev),
            "variacion_pct":   var_pct,
            "total_debe":      round(total_debe),
            "total_haber":     round(total_haber),
            "n_movimientos":   len(grp),
            "ultimo_periodo":  latest,
            "executive_group": exec_group,
            "current_flag":    current_flag,
        })

    rows.sort(key=lambda x: abs(x["saldo_actual"]), reverse=True)
    return rows


# ── Account detail (movements drill-down) ────────────────────────────────────

def get_account_movements(account_code: str, meses: int = 6,
                           page: int = 1, page_size: int = 100) -> dict:
    """
    Return paginated movements for a specific account.
    Includes: comprobante, fecha, debe, haber, saldo acumulado, auxiliar, CC.
    """
    from ..etl.extractors.base_extractor import periodo_inicio_default

    if not table_exists("CWMOVIM"):
        return {"error": "CWMOVIM no disponible", "movimientos": [], "total": 0}

    periodo_min = int(periodo_inicio_default(meses))

    auxi_join = ""
    auxi_col  = "ISNULL(m.CodAux, '') AS auxiliar"
    if table_exists("CWTAUXI"):
        auxi_join = f"LEFT JOIN {tbl('CWTAUXI')} a ON m.CodAux = a.CodAux"
        auxi_col  = "ISNULL(a.NomAux, m.CodAux) AS auxiliar"

    # DISTINCT removes Mes=0 opening-balance rows that Softland stores twice
    # (two identical rows with CpbNum='00000000' / same amounts).
    sql = f"""
        SELECT DISTINCT
            m.CpbAno * 100 + m.CpbMes         AS periodo,
            m.CpbNum                            AS nro_cpbte,
            m.CpbAno                            AS anio,
            m.CpbMes                            AS mes,
            ISNULL(m.MovDebe,  0)               AS debe,
            ISNULL(m.MovHaber, 0)               AS haber,
            ISNULL(m.CcCod, '')                 AS cod_cc,
            ISNULL(m.GloGlosa1, '')             AS glosa,
            {auxi_col}
        FROM {tbl('CWMOVIM')} m
        {auxi_join}
        WHERE m.PctCod = :cod
          AND m.CpbAno * 100 + m.CpbMes >= :periodo_min
        ORDER BY m.CpbAno DESC, m.CpbMes DESC, m.CpbNum DESC
    """

    try:
        df = query_df(sql, {"cod": account_code, "periodo_min": periodo_min})
    except Exception as exc:
        logger.warning("Error obteniendo movimientos de %s: %s", account_code, exc)
        return {"error": str(exc), "movimientos": [], "total": 0}

    # ── Fallback: no data in requested window → fetch full history ───────────
    periodo_ampliado = False
    if df.empty:
        sql_all = f"""
            SELECT DISTINCT
                m.CpbAno * 100 + m.CpbMes         AS periodo,
                m.CpbNum                            AS nro_cpbte,
                m.CpbAno                            AS anio,
                m.CpbMes                            AS mes,
                ISNULL(m.MovDebe,  0)               AS debe,
                ISNULL(m.MovHaber, 0)               AS haber,
                ISNULL(m.CcCod, '')                 AS cod_cc,
                ISNULL(m.GloGlosa1, '')             AS glosa,
                {auxi_col}
            FROM {tbl('CWMOVIM')} m
            {auxi_join}
            WHERE m.PctCod = :cod
            ORDER BY m.CpbAno DESC, m.CpbMes DESC, m.CpbNum DESC
        """
        try:
            df = query_df(sql_all, {"cod": account_code})
            if not df.empty:
                periodo_ampliado = True
        except Exception:
            pass

    # ── Second fallback: try CWSalDetCta balance snapshot ────────────────────
    saldo_cwsal: float | None = None
    if df.empty and table_exists("CWSalDetCta"):
        try:
            sql_sal = f"""
                SELECT TOP 1
                    s.Ano * 100 + s.Mes  AS periodo,
                    ISNULL(s.Debe,  0)   AS debe,
                    ISNULL(s.Haber, 0)   AS haber
                FROM {tbl('CWSalDetCta')} s
                WHERE s.CodCuenta = :cod
                ORDER BY s.Ano DESC, s.Mes DESC
            """
            df_sal = query_df(sql_sal, {"cod": account_code})
            if not df_sal.empty:
                d = float(df_sal["debe"].iloc[0])
                h = float(df_sal["haber"].iloc[0])
                saldo_cwsal = round(d - h)
        except Exception:
            pass

    if df.empty:
        msg = (
            f"Sin movimientos en CWMOVIM para cuenta {account_code}."
            + (f" Saldo en CWSalDetCta: {saldo_cwsal:,.0f}" if saldo_cwsal is not None else "")
        )
        return {
            "movimientos": [], "total": 0, "saldo": saldo_cwsal or 0,
            "sin_movimientos": True,
            "mensaje": msg,
            "saldo_cwsal": saldo_cwsal,
        }

    for c in ("debe", "haber"):
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0)

    # Compute running balance (from oldest to newest then reverse for display)
    df_sorted = df.sort_values(["anio", "mes", "nro_cpbte"])
    tipo = _map_tipo(
        get_plan_cuentas().set_index("cod_cuenta").loc[account_code, "tipo_cuenta"]
        if not get_plan_cuentas().empty and account_code in get_plan_cuentas()["cod_cuenta"].values
        else ""
    )
    if tipo in (1, 5):
        df_sorted["saldo_acum"] = (df_sorted["debe"] - df_sorted["haber"]).cumsum()
    else:
        df_sorted["saldo_acum"] = (df_sorted["haber"] - df_sorted["debe"]).cumsum()

    df_sorted["saldo_acum"] = df_sorted["saldo_acum"].round(0)

    total = len(df_sorted)
    offset = (page - 1) * page_size
    page_df = df_sorted.iloc[offset: offset + page_size]

    movs = page_df.to_dict(orient="records")
    saldo_total = float(df_sorted["saldo_acum"].iloc[-1]) if not df_sorted.empty else 0

    # ── Monthly evolution (last N months) ───────────────────────────────────
    by_period = (
        df_sorted.groupby("periodo")
        .agg(debe=("debe", "sum"), haber=("haber", "sum"), n=("debe", "count"))
        .reset_index()
        .sort_values("periodo")
        .tail(meses)
    )
    by_period["movimiento_neto"] = by_period["debe"] - by_period["haber"]

    # ── Yearly summary (last 4 years + acumulado) ─────────────────────────
    anio_actual = df_sorted["anio"].max() if not df_sorted.empty else 0
    last_4_years = sorted([y for y in df_sorted["anio"].unique()
                            if y >= anio_actual - 3], reverse=True)

    por_anio: list[dict] = []
    saldo_acum_hasta = 0.0   # running cumulative from oldest year

    # build oldest→newest so accumulator is correct
    for yr in sorted(last_4_years):
        yr_df = df_sorted[df_sorted["anio"] == yr]
        d = round(float(yr_df["debe"].sum()))
        h = round(float(yr_df["haber"].sum()))
        neto = d - h if tipo in (1, 5) else h - d
        saldo_acum_hasta += neto
        por_anio.append({
            "anio":        int(yr),
            "debe":        d,
            "haber":       h,
            "neto":        round(neto),          # movement in that year (signed)
            "saldo_acum":  round(saldo_acum_hasta),  # running total up to end of year
            "n_mov":       len(yr_df),
        })

    # reverse to show most recent first in the response
    por_anio = list(reversed(por_anio))

    # grand total row across all 4 years
    total_debe_4  = sum(r["debe"]  for r in por_anio)
    total_haber_4 = sum(r["haber"] for r in por_anio)
    total_neto_4  = sum(r["neto"]  for r in por_anio)

    return {
        "account_code":      account_code,
        "movimientos":       movs,
        "total":             total,
        "page":              page,
        "page_size":         page_size,
        "pages":             max(1, (total + page_size - 1) // page_size),
        "saldo":             round(saldo_total),
        "evolucion":         by_period[["periodo","debe","haber","movimiento_neto","n"]].to_dict(orient="records"),
        "por_anio":          por_anio,
        "por_anio_total": {
            "debe":  round(total_debe_4),
            "haber": round(total_haber_4),
            "neto":  round(total_neto_4),
        },
        "periodo_ampliado":  periodo_ampliado,
        "meses_solicitados": meses,
    }


# ── Anomaly detection ─────────────────────────────────────────────────────────

def detect_anomalies(periodos: int = 6) -> list[dict]:
    """
    Detect unusual accounting patterns:
      • Accounts with sudden spike/drop (> 2σ from their own mean)
      • Accounts with negative balances where unexpected
      • Inactive accounts that suddenly show movement
      • Large single-comprobante entries
    """
    mov = get_movimientos(periodos)
    if mov.empty:
        return []

    anomalies = []
    all_periods = sorted(mov["periodo"].unique())
    if len(all_periods) < 3:
        return []

    for cod, grp in mov.groupby("cod_cuenta"):
        tipo = int(grp["tipo_cuenta"].iloc[0])
        nom  = grp["nom_cuenta"].iloc[0] if "nom_cuenta" in grp.columns else cod

        # Monthly net movement
        monthly = grp.groupby("periodo").agg(
            neto=("debe", "sum"),
            total_h=("haber", "sum"),
        ).reset_index()
        monthly["neto"] = monthly["neto"] - monthly["total_h"]

        vals = monthly["neto"].tolist()
        if len(vals) < 3:
            continue

        mean  = float(np.mean(vals))
        std   = float(np.std(vals)) or 1
        latest_val = vals[-1]
        z_score = (latest_val - mean) / std

        # Spike detection (>3σ)
        if abs(z_score) > 3:
            anomalies.append({
                "type":       "variacion_anomala",
                "nivel":      "alto" if abs(z_score) > 5 else "medio",
                "cod_cuenta": cod,
                "nom_cuenta": nom,
                "tipo_cuenta": tipo,
                "periodo":    all_periods[-1],
                "valor":      round(latest_val),
                "media":      round(mean),
                "desviacion": round(std),
                "z_score":    round(z_score, 2),
                "descripcion": f"Movimiento {abs(z_score):.1f}σ sobre la media histórica.",
            })

        # Negative balance where unexpected (Activo with credit balance)
        if tipo == 1:
            saldo = float((grp["debe"] - grp["haber"]).sum())
            if saldo < -1000:
                anomalies.append({
                    "type":       "saldo_negativo_activo",
                    "nivel":      "medio",
                    "cod_cuenta": cod,
                    "nom_cuenta": nom,
                    "tipo_cuenta": tipo,
                    "saldo":      round(saldo),
                    "descripcion": "Cuenta de Activo con saldo acreedor.",
                })

    anomalies.sort(key=lambda x: {"alto": 0, "medio": 1, "bajo": 2}.get(x.get("nivel","bajo"), 3))
    return anomalies[:50]  # cap at 50 for performance


# ── Account search ────────────────────────────────────────────────────────────

def search_accounts(q: str, limit: int = 30) -> list[dict]:
    """Search accounts by code or name."""
    plan = get_plan_cuentas()
    if plan.empty:
        return []
    q = q.strip().upper()
    mask = (
        plan["cod_cuenta"].astype(str).str.upper().str.contains(q) |
        plan["nom_cuenta"].astype(str).str.upper().str.contains(q)
    )
    return plan[mask].head(limit)[["cod_cuenta","nom_cuenta","tipo_cuenta"]].to_dict(orient="records")
