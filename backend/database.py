from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
import os
from dotenv import load_dotenv

# Carga variables de .env si existe (útil para desarrollo local)
load_dotenv()

SQLALCHEMY_DATABASE_URL = os.getenv("DATABASE_URL")
if not SQLALCHEMY_DATABASE_URL:
    raise RuntimeError(
        "DATABASE_URL no está configurada. Revisá el .env — "
        "no hay fallback por diseño, para evitar arrancar silenciosamente "
        "contra una BD equivocada."
    )

# SQLAlchemy >= 2.0 intenta usar psycopg 3 por defecto con URLs postgresql://.
# Forzamos el driver psycopg2 que ya está instalado (psycopg2-binary).
if SQLALCHEMY_DATABASE_URL.startswith("postgresql://"):
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace(
        "postgresql://", "postgresql+psycopg2://", 1
    )

# pool_pre_ping: valida la conexión antes de usarla y descarta las muertas
# (reinicios de Postgres, cortes de red) en vez de propagar el error al request.
engine = create_engine(SQLALCHEMY_DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
