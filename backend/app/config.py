from pydantic_settings import BaseSettings
from typing import List
import json

class Settings(BaseSettings):
    APP_NAME: str = "Enterprise Intelligence Platform"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = True

    DATABASE_URL: str = "sqlite:///./data/analytics.db"

    SOFTLAND_SERVER: str = "localhost"
    SOFTLAND_DATABASE: str = "SOFTLAND_DB"
    SOFTLAND_USERNAME: str = ""
    SOFTLAND_PASSWORD: str = ""
    SOFTLAND_DRIVER: str = "ODBC Driver 11 for SQL Server"
    SOFTLAND_ENABLED: bool = False

    COMPANY_NAME: str = "EMPRESA DEMO S.A."
    COMPANY_RUT: str = "76.000.000-0"
    CURRENCY: str = "CLP"

    API_HOST: str = "0.0.0.0"
    API_PORT: int = 8000
    CORS_ORIGINS: str = '["http://localhost:5173","http://localhost:3000"]'

    @property
    def cors_origins_list(self) -> List[str]:
        return json.loads(self.CORS_ORIGINS)

    class Config:
        env_file = ".env"

settings = Settings()
