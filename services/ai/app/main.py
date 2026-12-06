"""Sightline AI servisi. Yalnız iç ağdan, API'nin taşıyıcı jetonuyla çağrılır.

Uçlar: /v1/triage (katalog önerisi), /v1/similar (benzer kayıt), /v1/summarize (durum özeti).
Çalıştırma: uvicorn app.main:create_app --factory. Varsayılan sağlayıcı kural tabanlıdır; Claude yalnız yapılandırılınca devreye girer ve bütçe defterine bağlıdır.
"""

from __future__ import annotations

import hmac
import logging

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from . import heuristic
from .claude import BudgetExceeded, ClaudeProvider, ProviderError
from .config import Settings, load_settings
from .ledger import Ledger
from .schemas import SimilarIn, SimilarOut, SummarizeIn, SummarizeOut, TriageIn, TriageOut

log = logging.getLogger("sightline.ai")
MAX_BODY = 512 * 1024


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    ledger = Ledger(settings.ledger_path, settings.daily_budget_usd, settings.subject_daily_budget_usd)
    claude = ClaudeProvider(settings, ledger) if settings.provider == "claude" else None

    app = FastAPI(title="Sightline AI", docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        length = request.headers.get("content-length")
        if length and (not length.isdigit() or int(length) > MAX_BODY):
            return JSONResponse({"error": "too_large"}, status_code=413)
        response = await call_next(request)
        response.headers["cache-control"] = "no-store"
        response.headers["x-content-type-options"] = "nosniff"
        return response

    def auth(request: Request) -> None:
        header = request.headers.get("authorization", "")
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer" or not hmac.compare_digest(token.encode(), settings.token.encode()):
            raise HTTPException(status_code=401, detail="unauthorized")

    @app.get("/health")
    async def health() -> dict:
        return {"ok": True, "provider": settings.provider}

    @app.get("/v1/budget", dependencies=[Depends(auth)])
    async def budget() -> dict:
        return {**ledger.today(), "provider": settings.provider, "model": settings.model if claude else None}

    @app.post("/v1/triage", dependencies=[Depends(auth)])
    async def triage(body: TriageIn) -> TriageOut:
        if claude:
            try:
                return TriageOut(suggestions=await claude.triage(body.text, body.catalog, body.subject), provider="claude")
            except (ProviderError, BudgetExceeded) as e:
                log.info("triage kural tabanlıya düştü: %s", e)
        return TriageOut(suggestions=heuristic.triage(body.text, body.catalog), provider="rules")

    @app.post("/v1/similar", dependencies=[Depends(auth)])
    async def similar(body: SimilarIn) -> SimilarOut:
        # Benzerlik yerel TF-IDF ile hesaplanır; aday metinler kurum dışına çıkmaz.
        return SimilarOut(matches=heuristic.similar(body.text, [(c.id, c.text) for c in body.candidates]), provider="tfidf")

    @app.post("/v1/summarize", dependencies=[Depends(auth)])
    async def summarize(body: SummarizeIn) -> SummarizeOut:
        if claude:
            try:
                return SummarizeOut(summary=await claude.summarize(body, body.subject), provider="claude")
            except (ProviderError, BudgetExceeded) as e:
                log.info("özet kural tabanlıya düştü: %s", e)
        return SummarizeOut(summary=heuristic.summarize(body), provider="rules")

    return app

