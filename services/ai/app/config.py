"""Servis ayarları. Ortam değişkenlerinden okunur; varsa yerel .env dosyası da yüklenir."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

DEV_TOKEN = "dev-ai-token-not-for-production"

# AI-03: fiyatı bilinmeyen modelle başlanmaz. USD / 1M token (girdi, çıktı).
PRICES: dict[str, tuple[float, float]] = {
    "claude-fable-5-2": (8.0, 40.0),
    "claude-opus-5-5": (4.0, 20.0),
    "claude-opus-5": (5.0, 25.0),
    "claude-opus-4-8": (5.0, 25.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-sonnet-5": (2.0, 10.0),
    "claude-haiku-5-5": (0.10, 0.50),
}
MAX_PRICE = max(PRICES.values(), key=lambda p: p[1])


def _load_dotenv(path: Path) -> None:
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


class ConfigError(RuntimeError):
    pass


@dataclass(frozen=True)
class Settings:
    env: str
    token: str
    provider: str  # heuristic | claude
    model: str
    daily_budget_usd: float
    subject_daily_budget_usd: float
    ledger_path: str
    timeout_s: float

    @property
    def is_prod(self) -> bool:
        return self.env == "production"


def load_settings(environ: dict[str, str] | None = None) -> Settings:
    if environ is None:
        _load_dotenv(Path(__file__).resolve().parent.parent / ".env")
        environ = dict(os.environ)
    env = environ.get("AI_ENV", "development")
    token = environ.get("AI_SERVICE_TOKEN", DEV_TOKEN)
    # KEY-01: üretimde varsayılan ya da kısa sır ile açılmaz.
    if env == "production" and (token == DEV_TOKEN or len(token) < 32):
        raise ConfigError("Üretimde AI_SERVICE_TOKEN en az 32 karakter olmalı ve geliştirme değeri olmamalı.")

    wanted = environ.get("AI_PROVIDER", "auto")
    if wanted not in ("auto", "heuristic", "claude"):
        raise ConfigError("AI_PROVIDER auto, heuristic ya da claude olmalı.")
    has_key = bool(environ.get("ANTHROPIC_API_KEY") or environ.get("ANTHROPIC_AUTH_TOKEN"))
    provider = "claude" if wanted == "claude" or (wanted == "auto" and has_key) else "heuristic"

    model = environ.get("AI_MODEL", "claude-opus-5-5")
    if provider == "claude" and model not in PRICES:
        raise ConfigError(f"Fiyatı bilinmeyen model ile başlanmaz: {model}. PRICES tablosuna ekleyin.")

    return Settings(
        env=env,
        token=token,
        provider=provider,
        model=model,
        daily_budget_usd=float(environ.get("AI_DAILY_BUDGET_USD", "5")),
        subject_daily_budget_usd=float(environ.get("AI_SUBJECT_DAILY_BUDGET_USD", "0.5")),
        ledger_path=environ.get("AI_LEDGER_PATH", str(Path(__file__).resolve().parent.parent / ".data" / "ledger.sqlite3")),
        timeout_s=float(environ.get("AI_TIMEOUT_S", "12")),
    )
