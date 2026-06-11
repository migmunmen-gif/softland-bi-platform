from sqlalchemy import Column, Integer, String, Float, Date, Boolean, Text, ForeignKey
from sqlalchemy.orm import relationship
from ..database import Base

class FactMovimiento(Base):
    __tablename__ = "fact_movimientos"
    id = Column(Integer, primary_key=True, index=True)
    fecha_id = Column(Integer, ForeignKey("dim_tiempo.id"), index=True)
    cuenta_id = Column(Integer, ForeignKey("dim_cuentas.id"), index=True)
    centro_costo_id = Column(Integer, ForeignKey("dim_centros_costo.id"))
    auxiliar_id = Column(Integer, ForeignKey("dim_clientes.id"))
    periodo = Column(String(7), index=True)
    tipo_comprobante = Column(String(50))
    debe = Column(Float, default=0)
    haber = Column(Float, default=0)
    saldo = Column(Float, default=0)
    moneda = Column(String(10), default="CLP")
    descripcion = Column(Text)

class FactVenta(Base):
    __tablename__ = "fact_ventas"
    id = Column(Integer, primary_key=True, index=True)
    fecha_id = Column(Integer, ForeignKey("dim_tiempo.id"), index=True)
    cliente_id = Column(Integer, ForeignKey("dim_clientes.id"), index=True)
    producto_id = Column(Integer, ForeignKey("dim_productos.id"))
    vendedor_id = Column(Integer, ForeignKey("dim_vendedores.id"))
    canal_id = Column(Integer, ForeignKey("dim_canales.id"))
    sucursal_id = Column(Integer, ForeignKey("dim_sucursales.id"))
    periodo = Column(String(7), index=True)
    nro_documento = Column(String(50))
    tipo_documento = Column(String(20))
    cantidad = Column(Float, default=1)
    precio_unitario = Column(Float, default=0)
    descuento_pct = Column(Float, default=0)
    neto = Column(Float, default=0)
    iva = Column(Float, default=0)
    total = Column(Float, default=0)
    costo = Column(Float, default=0)
    margen = Column(Float, default=0)
    moneda = Column(String(10), default="CLP")

class FactCompra(Base):
    __tablename__ = "fact_compras"
    id = Column(Integer, primary_key=True, index=True)
    fecha_id = Column(Integer, ForeignKey("dim_tiempo.id"), index=True)
    proveedor_id = Column(Integer, ForeignKey("dim_proveedores.id"), index=True)
    producto_id = Column(Integer, ForeignKey("dim_productos.id"))
    centro_costo_id = Column(Integer, ForeignKey("dim_centros_costo.id"))
    periodo = Column(String(7), index=True)
    nro_orden = Column(String(50))
    tipo_documento = Column(String(20))
    cantidad = Column(Float, default=1)
    precio_unitario = Column(Float, default=0)
    neto = Column(Float, default=0)
    iva = Column(Float, default=0)
    total = Column(Float, default=0)
    moneda = Column(String(10), default="CLP")
    es_importacion = Column(Boolean, default=False)
    tipo_cambio = Column(Float, default=1)

class FactInventario(Base):
    __tablename__ = "fact_inventario"
    id = Column(Integer, primary_key=True, index=True)
    fecha_id = Column(Integer, ForeignKey("dim_tiempo.id"), index=True)
    producto_id = Column(Integer, ForeignKey("dim_productos.id"), index=True)
    sucursal_id = Column(Integer, ForeignKey("dim_sucursales.id"))
    periodo = Column(String(7), index=True)
    stock_inicial = Column(Float, default=0)
    entradas = Column(Float, default=0)
    salidas = Column(Float, default=0)
    stock_final = Column(Float, default=0)
    valor_unitario = Column(Float, default=0)
    valor_total = Column(Float, default=0)
    dias_rotacion = Column(Float, default=0)

class FactRRHH(Base):
    __tablename__ = "fact_rrhh"
    id = Column(Integer, primary_key=True, index=True)
    fecha_id = Column(Integer, ForeignKey("dim_tiempo.id"), index=True)
    centro_costo_id = Column(Integer, ForeignKey("dim_centros_costo.id"))
    periodo = Column(String(7), index=True)
    headcount = Column(Integer, default=0)
    remuneraciones_brutas = Column(Float, default=0)
    cotizaciones = Column(Float, default=0)
    remuneraciones_netas = Column(Float, default=0)
    bonos = Column(Float, default=0)
    horas_extra = Column(Float, default=0)
    ausentismo_dias = Column(Float, default=0)

class FactCosto(Base):
    __tablename__ = "fact_costos"
    id = Column(Integer, primary_key=True, index=True)
    fecha_id = Column(Integer, ForeignKey("dim_tiempo.id"), index=True)
    cuenta_id = Column(Integer, ForeignKey("dim_cuentas.id"), index=True)
    centro_costo_id = Column(Integer, ForeignKey("dim_centros_costo.id"))
    periodo = Column(String(7), index=True)
    categoria = Column(String(100))
    subcategoria = Column(String(100))
    monto = Column(Float, default=0)
    presupuesto = Column(Float, default=0)
    variacion_pct = Column(Float, default=0)
