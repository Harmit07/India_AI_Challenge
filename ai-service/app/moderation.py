"""Chat moderation combining fast deterministic rules with optional LLM review."""

from __future__ import annotations

import json
import re
import unicodedata
from typing import Any

from .llm_client import LLMClient

LEET_MAP = str.maketrans({
    "0": "o",
    "1": "i",
    "3": "e",
    "4": "a",
    "5": "s",
    "7": "t",
    "8": "b",
    "@": "a",
    "$": "s",
    "!": "i",
    "|": "i",
})

# Compiled word-boundary / phrase patterns for abuse, slurs, harassment, threats, spam.
# Kept concise and high-precision so normal cricket banter ("what a killer yorker!",
# "he crushed that six!", "go hell yeah", "destroy the stumps") is NOT falsely blocked.
PROFANITY_PATTERNS = [
    r"\bf+u+c+k+(?:e+r|i+n+g|e+d|s)?\b",
    r"\bf+u+k+\b",
    r"\bm+o+t+h+e+r+f+u+c+k+(?:e+r|i+n+g|s)?\b",
    r"\bs+h+i+t+(?:t+y|h+e+a+d)?\b",
    r"\bb+i+t+c+h+(?:e+s|y)?\b",
    r"\ba+s+s+h+o+l+e+s?\b",
    r"\bb+a+s+t+a+r+d+s?\b",
    r"\bd+i+c+k+(?:h+e+a+d)?\b",
    r"\bc+u+n+t+s?\b",
    r"\bs+l+u+t+s?\b",
    r"\bw+h+o+r+e+s?\b",
    r"\bm+a+d+a+r+c+h+o+d\b",
    r"\bb+h+e+n+c+h+o+d\b",
    r"\bb+e+h+e+n+c+h+o+d\b",
    r"\bc+h+u+t+i+y+a+s?\b",
    r"\bg+a+n+d+u+\b",
    r"\bb+h+o+s+d+i+k+e\b",
    r"\bh+a+r+a+m+i+\b",
    r"\bl+a+u+d+e+\b",
    r"\bs+a+a+l+a+\b",
]

SLUR_AND_HATE_PATTERNS = [
    r"\bn+i+g+g+(?:e+r|a)s?\b",
    r"\bf+a+g+g+o+t+s?\b",
    r"\br+e+t+a+r+d+(?:e+d|s)?\b",
    r"\bp+a+k+i+s?\b",
    r"\bk+i+k+e+s?\b",
    r"\bt+e+r+r+o+r+i+s+t+s?\b",
    r"\bgo\s+back\s+to\s+your\s+country\b",
    r"\bhate\s+all\s+(?:indians|aussies|australians|muslims|hindus|christians|sikhs|blacks|whites)\b",
]

HARASSMENT_PATTERNS = [
    r"\byou\s+(?:are|re)\s+(?:an?\s+)?(?:idiot|moron|loser|trash|garbage|pathetic|stupid|clown|scum|worthless)\b",
    r"\bshut\s+the\s+f\w*\s+up\b",
    r"\bstfu\b",
    r"\bgtfo\b",
    r"\bloser\s+fans?\b",
    r"\bdie\s+in\s+a\s+fire\b",
    r"\bkill\s+yourself\b",
    r"\bkys\b",
    r"\bi\s+(?:will|gonna|am going to)\s+(?:kill|hurt|stab|shoot|beat|murder)\s+(?:you|him|her|them)\b",
    r"\bhope\s+you\s+die\b",
    r"\bgo\s+die\b",
]

SPAM_PATTERNS = [
    r"\b(?:free\s+crypto|guaranteed\s+profit|dm\s+for\s+tips|fixed\s+match|whatsapp\s+me\s+at|buy\s+followers)\b",
    r"\b(?:bit\.ly|tinyurl\.com|t\.me/)\S+",
]

RULE_GROUPS = [
    ("profanity", "Contains profane or abusive language", PROFANITY_PATTERNS),
    ("hate_speech", "Contains hateful language or slurs", SLUR_AND_HATE_PATTERNS),
    ("harassment", "Contains harassment, insults, or threats", HARASSMENT_PATTERNS),
    ("spam", "Looks like spam or scam promotion", SPAM_PATTERNS),
]


def _normalize(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    stripped = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    lowered = stripped.lower().translate(LEET_MAP)
    # Collapse separators placed inside obfuscated words like "f.u.c.k" or "f u c k"
    cleaned = re.sub(r"[*_~`|\\/\-.]+", "", lowered)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def _collapse_spaced_letters(text: str) -> str:
    # Turn sequences of single letters ("f u c k", "k y s") into joined words
    def join_match(m: re.Match[str]) -> str:
        return m.group(0).replace(" ", "")

    return re.sub(r"\b(?:[a-z]\s+){2,}[a-z]\b", join_match, text)


def _collapse_repeats(text: str) -> str:
    return re.sub(r"(.)\1{2,}", r"\1\1", text)


def run_rule_moderation(text: str) -> dict[str, Any]:
    if not text or not text.strip():
        return {
            "allowed": False,
            "flagged": True,
            "categories": ["empty"],
            "reason": "Message cannot be empty.",
            "confidence": 1.0,
            "source": "rules",
        }

    raw_lower = text.lower()
    norm = _normalize(text)
    variants = [
        raw_lower,
        norm,
        _collapse_spaced_letters(norm),
        _collapse_repeats(_collapse_spaced_letters(norm)),
    ]

    matched_categories: list[str] = []
    reasons: list[str] = []

    for category, reason, patterns in RULE_GROUPS:
        for pat in patterns:
            if any(re.search(pat, v) for v in variants):
                if category not in matched_categories:
                    matched_categories.append(category)
                    reasons.append(reason)
                break

    if matched_categories:
        return {
            "allowed": False,
            "flagged": True,
            "categories": matched_categories,
            "reason": reasons[0],
            "confidence": 0.96,
            "source": "rules",
        }

    return {
        "allowed": True,
        "flagged": False,
        "categories": [],
        "reason": "Message looks respectful and safe.",
        "confidence": 0.90,
        "source": "rules",
    }


async def moderate_message(text: str, llm: LLMClient) -> dict[str, Any]:
    # Fast deterministic screen first (blocks clear abuse with near-zero latency)
    rule_result = run_rule_moderation(text)
    if not rule_result["allowed"]:
        return rule_result

    # Optional LLM nuance check (sarcastic abuse, coded hate speech, threats)
    if llm.provider is None:
        return rule_result

    system_prompt = (
        "You are a strict live cricket fan-chat safety moderator. "
        "Allow enthusiastic cricket banter, friendly rivalry, mild sports slang "
        "(e.g. 'killer yorker', 'crushed it', 'smash them', 'what a collapse', 'unlucky'). "
        "Block profanity, abusive insults directed at users/players, hate speech, slurs, "
        "threats, harassment, self-harm, sexual abuse, or betting/phishing spam. "
        'Respond with strict JSON only: {"allowed": true|false, "categories": [], "reason": "short reason"}'
    )
    raw = await llm.generate(system_prompt, f"Message: {text}", max_tokens=90, temperature=0.0)
    if not raw:
        return rule_result

    try:
        json_match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not json_match:
            return rule_result
        parsed = json.loads(json_match.group(0))
        allowed = bool(parsed.get("allowed", True))
        categories = [str(c) for c in (parsed.get("categories") or [])]
        reason = str(parsed.get("reason") or ("Blocked by AI moderation" if not allowed else "Allowed"))
        return {
            "allowed": allowed,
            "flagged": not allowed,
            "categories": categories,
            "reason": reason,
            "confidence": 0.92,
            "source": f"llm:{llm.active_provider}",
        }
    except Exception:
        return rule_result
