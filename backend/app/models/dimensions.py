from sqlalchemy import Column, Integer, String, Float, Date, Boolean, Text
from sqlalchemy.orm import relationship
from ..database import Base

class DimTiempo(Base):
    __tablename__ = "dim_tiempo"
    id = Column(Integer, primary_key=True, index=True)
    fecha = Column(Date, unique=True, index=True)
    anio = Column(Integer, index=True)
    mes = Column(Integer, index=True)
    trimestre = Column(Integer)
    semana = Column(Integer)
    dia_semana = Column(Integer)
    nombre_mes = Column(String(20))
    nombre_dia = Column(String(20))
    es_fin_semana = Column(Boolean)
    es_feriado = Column(Boolean, default=False)
    periodo = Column(String(7), index=True)  # YYYY-MM

class DimCliente(Base):
    __tablename__ = "dim_clientes"
    id = Column(Integer, primary_key=True, index=True)
    codigo_erp = Column(String(50), index=True)
    nombre = Column(String(200))
    rut = Column(String(20))
    segmento = Column(String(50))
    canal = Column(String(50))
    region = Column(String(50))
    ciudad = Column(String(50))
    activo = Column(Boolean, default=True)
    credito_maximo = Column(Float, default=0)

class DimProveedor(Base):
    __tablename__ = "dim_proveedores"
    id = Column(Integer, primary_key=True, index=True)
    codigo_erp = Column(String(50), index=True)
    nombre = Column(String(200))
    rut = Column(String(20))
    categoria = Column(String(50))
    pais = Column(String(50), default="Chile")
    moneda = Column(String(10), default="CLP")
    activo = Column(Boolean, default=True)
    es_importacion = Column(Boolean, default=False)

class DimProducto(Base):
    __tablename__ = "dim_productos"
    id = Column(Integer, primary_key=True, index=True)
    codigo_erp = Column(String(50), index=True)
    nombre = Column(String(200))
    grupo = Column(String(100))
    subgrupo = Column(String(100))
    unidad_medida = Column(String(20))
    activo = Column(Boolean, default=True)
    precio_lista = Column(Float, default=0)

class DimCuenta(Base):
    __tablename__ = "dim_cuentas"
    id = Column(Integer, primary_key=True, index=True)
    codigo_erp = Column(String(50), index=True)
    nombre = Column(String(200))
    tipo = Column(String(50))  # ACTIVO, PASIVO, PATRIMONIO, INGRESO, EGRESO
    subtipo = Column(String(50))
    nivel = Column(Integer)
    es_hoja = Column(Boolean, default=True)
    clasificacion = Column(String(100))

class DimCentroCosto(Base):
    __tablename__ = "dim_centros_costo"
    id = Column(Integer, primary_key=True, index=True)
    codigo_erp = Column(String(50), index=True)
    nombre = Column(String(200))
    area = Column(String(100))
    responsable = Column(String(100))
    activo = Column(Boolean, default=True)

class DimVendedor(Base):
    __tablename__ = "dim_vendedores"
    id = Column(Integer, primary_key=True, index=True)
    codigo_erp = Column(String(50), index=True)
    nombre = Column(String(200))
    region = Column(String(50))
    canal = Column(String(50))
    activo = Column(Boolean, default=True)

class DimCanal(Base):
    __tablename__ = "dim_canales"
    id = Column(Integer, primary_key=True, index=True)
    codigo_erp = Column(String(50), index=True)
    nombre = Column(String(100))
    tipo = Column(String(50))

class DimSucursal(Base):
    __tablename__ = "dim_sucursales"
    id = Column(Integer, primary_key=True, index=True)
    codigo_erp = Column(String(50), index=True)
    nombre = Column(String(100))
    ciudad = Column(String(50))
    region = Column(String(50))
    activo = Column(Boolean, default=True)
