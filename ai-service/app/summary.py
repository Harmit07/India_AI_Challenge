"""G2: AI Innings Summary generator producing a title and exactly 3 grounded highlights."""

from __future__ import annotations

import json
import re
from typing import Any

from .grounded_qa import verify_answer_numbers
from .llm_client import LLMClient


def _deterministic_summary(context: dict[str, Any]) -> dict[str, Any]:
    innings = int(context.get("innings") or 1)
    batting_team = context.get("battingTeam") or "Batting side"
    bowling_team = context.get("bowlingTeam") or "Bowling side"
    runs = int(context.get("runs") or 0)
    wickets = int(context.get("wickets") or 0)
    overs = context.get("overs") or "0.0"
    run_rate = float(context.get("runRate") or 0.0)
    batting = list(context.get("batting") or [])
    bowling = list(context.get("bowling") or [])
    extras = int(context.get("extras") or 0)
    target = context.get("target")

    title = f"Innings {innings} Wrap: {batting_team} {runs}/{wickets} ({overs} ov)"
    highlights: list[str] = []

    if batting:
        top = max(batting, key=lambda b: (int(b.get("runs") or 0), -int(b.get("balls") or 0)))
        highlights.append(
            f"Top bat: {top['name']} scored {top['runs']} off {top['balls']} balls "
            f"({top.get('fours', 0)} fours, {top.get('sixes', 0)} sixes, SR {float(top.get('strikeRate') or 0):.1f})."
        )
    else:
        highlights.append(f"{batting_team} finished on {runs}/{wickets} at a run rate of {run_rate:.2f}.")

    if bowling:
        best_bowl = max(bowling, key=lambda b: (int(b.get("wickets") or 0), -int(b.get("runs") or 0)))
        highlights.append(
            f"Pick of the bowlers: {best_bowl['name']} returned {best_bowl.get('wickets', 0)}/{best_bowl.get('runs', 0)} "
            f"in {best_bowl.get('overs', '0.0')} overs (Econ {float(best_bowl.get('economy') or 0):.2f}) for {bowling_team}."
        )
    else:
        highlights.append(f"{bowling_team} conceded {extras} extras across {overs} overs.")

    total_fours = sum(int(b.get("fours") or 0) for b in batting)
    total_sixes = sum(int(b.get("sixes") or 0) for b in batting)
    if target is not None:
        result_note = "Target chased!" if runs >= int(target) else f"Fell {int(target) - runs} run(s) short of {target}."
        highlights.append(f"{result_note} Boundaries hit: {total_fours} fours & {total_sixes} sixes (RR {run_rate:.2f}).")
    else:
        highlights.append(
            f"Run rate closed at {run_rate:.2f} with {total_fours} fours, {total_sixes} sixes, and {extras} extras; "
            f"target set is {runs + 1}."
        )

    return {
        "title": title,
        "highlights": highlights[:3],
        "source": "deterministic",
    }


async def generate_innings_summary(context: dict[str, Any], llm: LLMClient) -> dict[str, Any]:
    fallback = _deterministic_summary(context)
    if llm.provider is None:
        return fallback

    system_prompt = (
        "You summarize a completed cricket innings using ONLY the provided JSON data. "
        "NEVER invent numbers or facts. Respond with strict JSON only: "
        '{"title": "short headline", "highlights": ["bullet 1", "bullet 2", "bullet 3"]}'
    )
    raw = await llm.generate(
        system_prompt,
        f"Innings data: {json.dumps(context, separators=(',', ':'))[:4500]}",
        max_tokens=220,
        temperature=0.2,
    )
    if not raw:
        return fallback

    try:
        m = re.search(r"\{.*\}", raw, re.DOTALL)
        if not m:
            return fallback
        parsed = json.loads(m.group(0))
        title = str(parsed.get("title") or "").strip()
        highlights = [str(h).strip() for h in (parsed.get("highlights") or []) if str(h).strip()]
        if not title or len(highlights) != 3:
            return fallback
        joined = title + " " + " ".join(highlights)
        ok, _ = verify_answer_numbers(joined, context)
        if not ok:
            return fallback
        return {"title": title, "highlights": highlights, "source": f"llm:{llm.active_provider}"}
    except Exception:
        return fallback
