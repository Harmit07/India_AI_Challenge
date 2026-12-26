"""FastAPI entrypoint for Krikbuzz Live AI microservice."""

from __future__ import annotations

import os
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, Field

from .commentary import generate_commentary
from .grounded_qa import ask_the_match
from .llm_client import LLMClient
from .moderation import moderate_message
from .summary import generate_innings_summary

app = FastAPI(title="Krikbuzz Live AI Service", version="1.0.0")
llm_client = LLMClient(timeout_seconds=float(os.getenv("LLM_TIMEOUT_SECONDS", "4.0")))


class ModerateRequest(BaseModel):
    text: str = Field(default="", max_length=1000)


class CommentaryRequest(BaseModel):
    ball: dict[str, Any]


class AskRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=500)
    matchContext: dict[str, Any]


class SummaryRequest(BaseModel):
    inningsContext: dict[str, Any]


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "krikbuzz-ai",
        "provider": llm_client.active_provider,
    }


@app.post("/moderate")
async def moderate(req: ModerateRequest) -> dict[str, Any]:
    return await moderate_message(req.text, llm_client)


@app.post("/commentary")
async def commentary(req: CommentaryRequest) -> dict[str, Any]:
    return await generate_commentary(req.ball, llm_client)


@app.post("/ask")
async def ask(req: AskRequest) -> dict[str, Any]:
    return await ask_the_match(req.question, req.matchContext, llm_client)


@app.post("/summary")
async def summary(req: SummaryRequest) -> dict[str, Any]:
    return await generate_innings_summary(req.inningsContext, llm_client)
