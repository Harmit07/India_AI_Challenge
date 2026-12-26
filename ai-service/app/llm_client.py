"""Multi-provider async LLM client supporting Gemini, Groq, OpenRouter, and OpenAI.

Gracefully returns None when no API key is configured or when a provider call fails,
allowing callers to fall back to deterministic, strictly grounded logic.
"""

from __future__ import annotations

import logging
import os
from typing import Optional

import httpx

logger = logging.getLogger("krikbuzz.ai.llm")


class LLMClient:
    def __init__(self, timeout_seconds: float = 4.0) -> None:
        self.timeout_seconds = timeout_seconds
        self.provider = self._detect_provider()

    def _detect_provider(self) -> Optional[str]:
        if os.getenv("GEMINI_API_KEY"):
            return "gemini"
        if os.getenv("GROQ_API_KEY"):
            return "groq"
        if os.getenv("OPENROUTER_API_KEY"):
            return "openrouter"
        if os.getenv("OPENAI_API_KEY"):
            return "openai"
        return None

    @property
    def active_provider(self) -> str:
        return self.provider or "deterministic"

    async def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int = 180,
        temperature: float = 0.2,
    ) -> Optional[str]:
        if not self.provider:
            return None

        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                if self.provider == "gemini":
                    return await self._call_gemini(client, system_prompt, user_prompt, max_tokens, temperature)
                if self.provider == "groq":
                    return await self._call_openai_compat(
                        client,
                        url="https://api.groq.com/openai/v1/chat/completions",
                        api_key=os.environ["GROQ_API_KEY"],
                        model=os.getenv("GROQ_MODEL", "llama-3.1-8b-instant"),
                        system_prompt=system_prompt,
                        user_prompt=user_prompt,
                        max_tokens=max_tokens,
                        temperature=temperature,
                    )
                if self.provider == "openrouter":
                    return await self._call_openai_compat(
                        client,
                        url="https://openrouter.ai/api/v1/chat/completions",
                        api_key=os.environ["OPENROUTER_API_KEY"],
                        model=os.getenv("OPENROUTER_MODEL", "meta-llama/llama-3.1-8b-instruct:free"),
                        system_prompt=system_prompt,
                        user_prompt=user_prompt,
                        max_tokens=max_tokens,
                        temperature=temperature,
                    )
                if self.provider == "openai":
                    return await self._call_openai_compat(
                        client,
                        url="https://api.openai.com/v1/chat/completions",
                        api_key=os.environ["OPENAI_API_KEY"],
                        model=os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
                        system_prompt=system_prompt,
                        user_prompt=user_prompt,
                        max_tokens=max_tokens,
                        temperature=temperature,
                    )
        except Exception as exc:
            logger.warning("LLM call via %s failed: %s", self.provider, exc)
            return None
        return None

    async def _call_gemini(
        self,
        client: httpx.AsyncClient,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int,
        temperature: float,
    ) -> Optional[str]:
        api_key = os.environ["GEMINI_API_KEY"]
        model = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        payload = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": temperature,
                "maxOutputTokens": max_tokens,
            },
        }
        resp = await client.post(url, params={"key": api_key}, json=payload)
        resp.raise_for_status()
        data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            return None
        parts = candidates[0].get("content", {}).get("parts") or []
        text = "".join(p.get("text", "") for p in parts).strip()
        return text or None

    async def _call_openai_compat(
        self,
        client: httpx.AsyncClient,
        url: str,
        api_key: str,
        model: str,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int,
        temperature: float,
    ) -> Optional[str]:
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "max_tokens": max_tokens,
            "temperature": temperature,
        }
        resp = await client.post(url, headers=headers, json=payload)
        resp.raise_for_status()
        data = resp.json()
        choices = data.get("choices") or []
        if not choices:
            return None
        text = (choices[0].get("message", {}).get("content") or "").strip()
        return text or None
