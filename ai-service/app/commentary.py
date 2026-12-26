"""Grounded one-line ball commentary generator.

Strictly derives every detail from the structured ball data and never invents
shots, crowd sizes, speeds, or unprovided statistics.
"""

from __future__ import annotations

import hashlib
import re
from typing import Any

from .llm_client import LLMClient

NUMBER_RE = re.compile(r"\b\d+(?:\.\d+)?\b")


def _extract_allowed_numbers(obj: Any, out: set[str]) -> None:
    if obj is None:
        return
    if isinstance(obj, bool):
        return
    if isinstance(obj, (int, float)):
        out.add(str(int(obj)) if float(obj).is_integer() else f"{obj:.2f}".rstrip("0").rstrip("."))
        if isinstance(obj, float):
            out.add(f"{obj:.1f}")
            out.add(f"{obj:.2f}")
            out.add(str(int(obj)))
        return
    if isinstance(obj, str):
        for m in NUMBER_RE.findall(obj):
            out.add(m)
        return
    if isinstance(obj, dict):
        for v in obj.values():
            _extract_allowed_numbers(v, out)
        return
    if isinstance(obj, (list, tuple)):
        for item in obj:
            _extract_allowed_numbers(item, out)


def _deterministic_commentary(ball: dict[str, Any]) -> str:
    batter = ball.get("batter") or "Batter"
    bowler = ball.get("bowler") or "Bowler"
    over_label = ball.get("overLabel") or "0.0"
    runs_off_bat = int(ball.get("runsOffBat") or 0)
    total_runs = int(ball.get("totalRuns") or 0)
    extra_type = str(ball.get("extraType") or "NONE").upper()
    is_wicket = bool(ball.get("isWicket"))
    wicket_type = str(ball.get("wicketType") or "out").lower()
    dismissed = ball.get("dismissedBatter") or batter
    sc = ball.get("scorecard") or {}
    score_str = f"{sc.get('runs', 0)}/{sc.get('wickets', 0)}"
    seq = int(ball.get("seq") or 0)

    def pick(options: list[str]) -> str:
        digest = hashlib.md5(f"{seq}:{over_label}:{batter}:{bowler}".encode()).hexdigest()
        return options[int(digest[:8], 16) % len(options)]

    if is_wicket:
        return pick([
            f"OUT! {bowler} removes {dismissed} ({wicket_type}) on {over_label} — score now {score_str}.",
            f"WICKET! {dismissed} departs {wicket_type} off {bowler} at {over_label}; scoreboard reads {score_str}.",
            f"Big breakthrough for {bowler}! {dismissed} is {wicket_type}, leaving the side at {score_str}.",
        ])

    if extra_type == "WIDE":
        return pick([
            f"Wide from {bowler}! {total_runs} extra added, moving the total to {score_str}.",
            f"{bowler} drifts wide; {total_runs} added to the score ({score_str}) and the ball must be rebowled.",
        ])

    if extra_type == "NO_BALL":
        if runs_off_bat >= 4:
            return f"No-ball from {bowler} and {batter} scores {runs_off_bat} off the bat — {total_runs} added ({score_str})!"
        return f"No-ball called against {bowler}! {total_runs} run(s) added, score {score_str}."

    if extra_type in {"BYE", "LEG_BYE"}:
        label = "bye" if extra_type == "BYE" else "leg bye"
        return f"{total_runs} {label}(s) off {bowler}'s delivery on {over_label} — {score_str}."

    if runs_off_bat == 6:
        return pick([
            f"SIX! {batter} clears the rope off {bowler} on {over_label} — {score_str}!",
            f"Maximum! {batter} launches {bowler} for 6, lifting the total to {score_str}.",
            f"Huge hit from {batter}! 6 runs off {bowler} to make it {score_str}.",
        ])

    if runs_off_bat == 4:
        return pick([
            f"FOUR! {batter} finds the boundary off {bowler} on {over_label} — {score_str}.",
            f"Crisp boundary! {batter} takes 4 off {bowler}, pushing the score to {score_str}.",
            f"Racing away for 4! {batter} punishes {bowler} to reach {score_str}.",
        ])

    if runs_off_bat == 0:
        return pick([
            f"Dot ball. {bowler} keeps {batter} quiet on {over_label} ({score_str}).",
            f"No run off {over_label}; tight bowling from {bowler} to {batter} ({score_str}).",
            f"Pressure ball from {bowler} — {batter} scores 0, total stays {score_str}.",
        ])

    if runs_off_bat == 1:
        return pick([
            f"{batter} takes 1 off {bowler} on {over_label}, rotating the strike ({score_str}).",
            f"Single to {batter} off {bowler} — scoreboard moves to {score_str}.",
        ])

    if runs_off_bat == 2:
        return pick([
            f"Good running! {batter} collects 2 off {bowler} on {over_label} ({score_str}).",
            f"{batter} pushes {bowler} for 2 runs, taking the total to {score_str}.",
        ])

    return f"{batter} picks up {runs_off_bat} runs off {bowler} on {over_label} — {score_str}."


def _numbers_are_grounded(text: str, ball: dict[str, Any]) -> bool:
    allowed: set[str] = {"0", "1", "2", "3", "4", "6"}
    _extract_allowed_numbers(ball, allowed)
    found = NUMBER_RE.findall(text)
    return all(num in allowed for num in found)


async def generate_commentary(ball: dict[str, Any], llm: LLMClient) -> dict[str, Any]:
    fallback = _deterministic_commentary(ball)
    if llm.provider is None:
        return {"commentary": fallback, "source": "deterministic"}

    facts = {
        "over": ball.get("overLabel"),
        "batter": ball.get("batter"),
        "bowler": ball.get("bowler"),
        "runsOffBat": ball.get("runsOffBat", 0),
        "extras": ball.get("extras", 0),
        "extraType": ball.get("extraType", "NONE"),
        "totalRuns": ball.get("totalRuns", 0),
        "isWicket": ball.get("isWicket", False),
        "wicketType": ball.get("wicketType"),
        "dismissedBatter": ball.get("dismissedBatter"),
        "score": f"{(ball.get('scorecard') or {}).get('runs', 0)}/{(ball.get('scorecard') or {}).get('wickets', 0)}",
    }
    system_prompt = (
        "You are a crisp live cricket commentator. Write EXACTLY ONE energetic sentence "
        "(max 22 words) describing ONLY the provided ball JSON facts. "
        "NEVER invent shot types (unless obvious from 4/6/dot/wicket), speeds, weather, "
        "crowd reactions, player history, or ANY number not present in the facts."
    )
    raw = await llm.generate(system_prompt, f"Ball facts: {facts}", max_tokens=60, temperature=0.35)
    if not raw:
        return {"commentary": fallback, "source": "deterministic"}

    one_line = " ".join(raw.replace('"', "").splitlines()).strip()
    if len(one_line) < 10 or len(one_line) > 220 or not _numbers_are_grounded(one_line, ball):
        return {"commentary": fallback, "source": "deterministic_guard"}

    return {"commentary": one_line, "source": f"llm:{llm.active_provider}"}
