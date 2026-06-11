"""
Financial Account Mapping — local SQLite model.

Auxiliary classification table that enriches CWPCTAS accounts with
financial intelligence metadata.  Does NOT modify any Softland ERP table.

Each row maps one ERP account code to its full financial classification
(statement type, grouping, ratios flags, cash-flow bucket, etc.).
The table is auto-seeded from CWPCTAS on first sync and can be
overridden manually by analysts via the Account Analysis UI.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, Integer, String, Text

from ..database import Base


class FinancialAccountMapping(Base):
    __tablename__ = "financial_account_mapping"

    id             = Column(Integer, primary_key=True, autoincrement=True)
    account_code   = Column(String(50),  unique=True, index=True, nullable=False)
    account_name   = Column(String(200), nullable=True)

    # ── Statement classification ─────────────────────────────────────────
    statement_type   = Column(String(20),  nullable=True)   # Balance / Resultado
    financial_type   = Column(String(20),  nullable=True)   # Activo/Pasivo/Patrimonio/Ingreso/Gasto
    current_flag     = Column(String(20),  nullable=True)   # Corriente / No Corriente

    # ── Executive grouping (drill-down hierarchy) ────────────────────────
    executive_group   = Column(String(80),  nullable=True)  # Caja, Bancos, Clientes…
    category_level_1  = Column(String(100), nullable=True)  # Activo Corriente
    category_level_2  = Column(String(100), nullable=True)  # Caja y Bancos
    category_level_3  = Column(String(100), nullable=True)  # Caja Chica

    # ── Analytics flags ──────────────────────────────────────────────────
    ebitda_flag         = Column(Boolean, default=False)    # Included in EBITDA calc
    cashflow_type       = Column(String(30), nullable=True) # Operación/Inversión/Financiamiento
    liquidity_flag      = Column(Boolean, default=False)    # Used in liquidity ratios
    debt_flag           = Column(Boolean, default=False)    # Used in debt ratios
    operational_flag    = Column(Boolean, default=True)     # Operational account
    non_operational_flag= Column(Boolean, default=False)    # Non-operational
    financial_flag      = Column(Boolean, default=False)    # Financial income/expense

    # ── Forecast & visibility ────────────────────────────────────────────
    forecast_group     = Column(String(50),  nullable=True)
    visible_executive  = Column(Boolean, default=True)
    visible_financial  = Column(Boolean, default=True)
    visible_accounting = Column(Boolean, default=True)
    editable_flag      = Column(Boolean, default=True)

    # ── Metadata ─────────────────────────────────────────────────────────
    auto_classified = Column(Boolean,  default=True)        # Auto or manually edited
    last_updated    = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    notes           = Column(Text, nullable=True)
