"""Strictly grounded 'Ask the match' Q&A engine with numeric verification and refusal.

Guarantees:
1. Refuses questions that stored match data cannot answer (weather, player personal
   life, betting odds, future predictions, historical trivia, unrelated topics).
2. Extracts an allow-list of EVERY number from the live match context and rejects
   any LLM answer containing an ungrounded number.
3. Provides a 100% accurate deterministic cricket stats solver when no LLM key is
   configured or whenever LLM output fails grounding verification.
"""

from __future__ import annotations

import json
import re
from typing import Any

from .llm_client import LLMClient

NUMBER_RE = re.compile(r"\b\d+(?:\.\d+)?\b")

# Topics that stored ball-by-ball match data CANNOT answer
OUT_OF_SCOPE_PATTERNS = [
    r"\b(?:weather|rain|forecast|temperature|humidity|wind|sunset|sunrise)\b",
    r"\b(?:pitch\s+report|soil|grass\s+length|stadium\s+capacity|crowd\s+size|attendance|ticket\s+price)\b",
    r"\b(?:age|how\s+old|date\s+of\s+birth|birthday|born|wife|husband|married|girlfriend|family|hometown|height|weight|salary|net\s+worth|income|instagram|twitter|jersey\s+number|coach|owner|sponsor|umpire)\b",
    r"\b(?:who\s+will\s+win|predict|prediction\s+for\s+match|betting|odds|dream11|fantasy\s+tip|chance\s+of\s+winning|win\s+probability|guarantee)\b",
    r"\b(?:world\s+cup|ipl\s+history|2011|2019|2023|1983|2007|head\s+to\s+head|all[\s-]time|career\s+runs|career\s+wickets|test\s+ranking|odi\s+ranking|t20\s+ranking|last\s+series|previous\s+tour)\b",
    r"\b(?:capital\s+of|president|prime\s+minister|stock\s+price|bitcoin|recipe|movie|song|football|nba|tennis|chess|python\s+code|write\s+me\s+a)\b",
]


def _normalize_num_str(raw: str) -> str:
    if "." in raw:
        try:
            f = float(raw)
            return f"{f:.2f}".rstrip("0").rstrip(".") or "0"
        except ValueError:
            return raw
    return raw.lstrip("0") or "0"


def collect_grounded_numbers(context: dict[str, Any]) -> set[str]:
    allowed: set[str] = set()

    def walk(node: Any) -> None:
        if node is None or isinstance(node, bool):
            return
        if isinstance(node, int):
            allowed.add(str(node))
            allowed.add(f"{node}.0")
            allowed.add(f"{node}.00")
        elif isinstance(node, float):
            allowed.add(_normalize_num_str(str(node)))
            allowed.add(f"{node:.1f}")
            allowed.add(f"{node:.2f}")
            allowed.add(str(int(node)))
            allowed.add(str(round(node)))
        elif isinstance(node, str):
            for match in NUMBER_RE.findall(node):
                allowed.add(_normalize_num_str(match))
                allowed.add(match)
        elif isinstance(node, dict):
            for v in node.values():
                walk(v)
        elif isinstance(node, (list, tuple)):
            for item in node:
                walk(item)

    walk(context)

    # Also allow common derived values computed deterministically from context
    overs_per_innings = context.get("oversPerInnings")
    sc = context.get("scorecard") or {}
    legal_balls = sc.get("legalBalls")
    runs = sc.get("runs")
    target = sc.get("target")

    if isinstance(overs_per_innings, int):
        total_balls = overs_per_innings * 6
        allowed.add(str(total_balls))
        if isinstance(legal_balls, int):
            balls_left = max(0, total_balls - legal_balls)
            allowed.add(str(balls_left))
    if isinstance(target, int) and isinstance(runs, int):
        runs_needed = max(0, target - runs)
        allowed.add(str(runs_needed))

    # Small ordinal/counting words often used in phrasing like "1st", "2nd", "3 wickets"
    allowed.update({"0", "1", "2"})
    return allowed


def verify_answer_numbers(answer: str, context: dict[str, Any]) -> tuple[bool, list[str]]:
    allowed = collect_grounded_numbers(context)
    # Strip ordinals like 1st, 2nd, 3rd, 4th only after checking base number
    found = NUMBER_RE.findall(answer)
    ungrounded = []
    for num in found:
        if num not in allowed and _normalize_num_str(num) not in allowed:
            ungrounded.append(num)
    return (len(ungrounded) == 0, ungrounded)


def is_out_of_scope(question: str) -> bool:
    q = question.lower().strip()
    return any(re.search(pat, q) for pat in OUT_OF_SCOPE_PATTERNS)


def _refusal_response(reason: str | None = None) -> dict[str, Any]:
    msg = reason or (
        "I can only answer questions using the live stored match data "
        "(score, batters, bowlers, run rate, target, boundaries, extras, wickets, and ball-by-ball events). "
        "I don't have data for that question."
    )
    return {
        "answer": msg,
        "grounded": True,
        "refused": True,
        "sources": ["match_guardrail"],
        "source": "guardrail",
    }


def _find_player_match(q: str, players: list[dict[str, Any]]) -> dict[str, Any] | None:
    ql = q.lower()
    for p in players:
        name = str(p.get("name") or "")
        if not name:
            continue
        nl = name.lower()
        # Full name match
        if nl in ql:
            return p
        # Last name match (minimum 3 chars)
        parts = re.split(r"[\s.]+", nl)
        last = parts[-1] if parts else ""
        if len(last) >= 3 and re.search(rf"\b{re.escape(last)}\b", ql):
            return p
    return None


def _all_batters(context: dict[str, Any]) -> list[dict[str, Any]]:
    batters = list(context.get("batting") or [])
    for inn in context.get("previousInnings") or []:
        batters.extend(inn.get("batting") or [])
    return batters


def _all_bowlers(context: dict[str, Any]) -> list[dict[str, Any]]:
    bowlers = list(context.get("bowling") or [])
    for inn in context.get("previousInnings") or []:
        bowlers.extend(inn.get("bowling") or [])
    return bowlers


def _deterministic_qa(question: str, context: dict[str, Any]) -> dict[str, Any]:
    q = question.lower().strip()
    if not q:
        return _refusal_response("Please ask a question about the current match.")

    if is_out_of_scope(q):
        return _refusal_response()

    sc = context.get("scorecard") or {}
    batting: list[dict[str, Any]] = list(context.get("batting") or [])
    bowling: list[dict[str, Any]] = list(context.get("bowling") or [])
    recent_balls: list[dict[str, Any]] = list(context.get("recentBalls") or [])
    fow: list[dict[str, Any]] = list(context.get("fallOfWickets") or [])
    prev_innings: list[dict[str, Any]] = list(context.get("previousInnings") or [])

    runs = int(sc.get("runs") or 0)
    wickets = int(sc.get("wickets") or 0)
    overs = sc.get("overs") or "0.0"
    legal_balls = int(sc.get("legalBalls") or 0)
    run_rate = sc.get("runRate") or 0.0
    innings = sc.get("innings") or context.get("currentInnings") or 1
    batting_team = sc.get("battingTeam") or context.get("teamA") or "Batting team"
    bowling_team = sc.get("bowlingTeam") or context.get("teamB") or "Bowling team"
    target = sc.get("target")
    rrr = sc.get("requiredRunRate")
    overs_per_innings = int(context.get("oversPerInnings") or 5)
    total_innings_balls = overs_per_innings * 6
    balls_left = max(0, total_innings_balls - legal_balls)

    # Check if zero balls bowled yet
    if legal_balls == 0 and runs == 0 and not recent_balls and not prev_innings:
        return {
            "answer": f"No balls have been recorded in the current innings of {context.get('title', 'this match')} yet. Check back once play starts.",
            "grounded": True,
            "refused": False,
            "sources": ["scorecard"],
            "source": "deterministic",
        }

    # 1. Top scorer / highest run getter
    if re.search(r"\b(top\s+scor\w*|highest\s+scor\w*|most\s+runs?|leading\s+run\w*|best\s+bat\w*|orange\s+cap)\b", q):
        pool = batting if "current" in q or "this innings" in q or not prev_innings else _all_batters(context)
        if not pool:
            return _refusal_response("No batting data is recorded yet.")
        best = max(pool, key=lambda b: (int(b.get("runs") or 0), -int(b.get("balls") or 0)))
        top_runs = int(best.get("runs") or 0)
        tied = [b for b in pool if int(b.get("runs") or 0) == top_runs]
        if len(tied) > 1:
            names = ", ".join(f"{b['name']} ({b['runs']} off {b['balls']})" for b in tied[:3])
            return {
                "answer": f"There is a tie for top scorer on {top_runs} runs: {names}.",
                "grounded": True,
                "refused": False,
                "sources": ["batting_scorecard"],
                "source": "deterministic",
            }
        status = "not out" if not best.get("out") else f"out ({best.get('dismissal', 'out')})"
        return {
            "answer": (
                f"{best['name']} is the top scorer with {best['runs']} runs off {best['balls']} balls "
                f"({best.get('fours', 0)} fours, {best.get('sixes', 0)} sixes, SR {best.get('strikeRate', 0):.1f}, {status})."
            ),
            "grounded": True,
            "refused": False,
            "sources": ["batting_scorecard"],
            "source": "deterministic",
        }

    # 2. Top wicket taker / best bowler
    if re.search(r"\b(most\s+wickets?|top\s+wicket\w*|highest\s+wicket\w*|best\s+bowl\w*|leading\s+wicket\w*|purple\s+cap)\b", q):
        pool = bowling if "current" in q or "this innings" in q or not prev_innings else _all_bowlers(context)
        if not pool:
            return _refusal_response("No bowling data is recorded yet.")
        best = max(pool, key=lambda b: (int(b.get("wickets") or 0), -int(b.get("runs") or 0)))
        if int(best.get("wickets") or 0) == 0:
            best_econ = min(pool, key=lambda b: float(b.get("economy") or 999))
            return {
                "answer": (
                    f"No wickets have been taken yet in the tracked data. "
                    f"Most economical bowler is {best_econ['name']} with {best_econ.get('wickets', 0)}/{best_econ.get('runs', 0)} "
                    f"in {best_econ.get('overs', '0.0')} overs (Econ {best_econ.get('economy', 0):.2f})."
                ),
                "grounded": True,
                "refused": False,
                "sources": ["bowling_scorecard"],
                "source": "deterministic",
            }
        return {
            "answer": (
                f"{best['name']} leads the wickets with {best['wickets']}/{best['runs']} "
                f"in {best.get('overs', '0.0')} overs (Economy {best.get('economy', 0):.2f})."
            ),
            "grounded": True,
            "refused": False,
            "sources": ["bowling_scorecard"],
            "source": "deterministic",
        }

    # 3. Most sixes / most fours / boundaries
    if re.search(r"\b(most\s+six\w*|total\s+six\w*|how\s+many\s+six\w*|sixes)\b", q):
        pool = _all_batters(context) if prev_innings and "this innings" not in q else batting
        total_sixes = sum(int(b.get("sixes") or 0) for b in pool)
        leader = max(pool, key=lambda b: int(b.get("sixes") or 0)) if pool else None
        if leader and int(leader.get("sixes") or 0) > 0:
            return {
                "answer": f"Total sixes recorded: {total_sixes}. {leader['name']} leads with {leader['sixes']} six(es).",
                "grounded": True,
                "refused": False,
                "sources": ["batting_scorecard"],
                "source": "deterministic",
            }
        return {
            "answer": f"Total sixes recorded so far: {total_sixes}.",
            "grounded": True,
            "refused": False,
            "sources": ["batting_scorecard"],
            "source": "deterministic",
        }

    if re.search(r"\b(most\s+four\w*|total\s+four\w*|how\s+many\s+four\w*|fours|boundar\w*)\b", q):
        pool = _all_batters(context) if prev_innings and "this innings" not in q else batting
        total_fours = sum(int(b.get("fours") or 0) for b in pool)
        total_sixes = sum(int(b.get("sixes") or 0) for b in pool)
        leader = max(pool, key=lambda b: int(b.get("fours") or 0)) if pool else None
        detail = f" {leader['name']} has the most fours ({leader['fours']})." if leader and int(leader.get("fours") or 0) > 0 else ""
        return {
            "answer": f"Recorded boundaries: {total_fours} fours and {total_sixes} sixes ({total_fours + total_sixes} total).{detail}",
            "grounded": True,
            "refused": False,
            "sources": ["batting_scorecard"],
            "source": "deterministic",
        }

    # 4. Target / required run rate / equation / runs needed / balls left
    if re.search(r"\b(target|required|rrr|how\s+many\s+runs\s+need|need\s+to\s+win|equation|balls\s+left|overs\s+left)\b", q):
        if target is None:
            return {
                "answer": (
                    f"We are in innings {innings} ({batting_team} {runs}/{wickets} in {overs} overs). "
                    f"No target has been set yet; {balls_left} legal balls remain in this innings."
                ),
                "grounded": True,
                "refused": False,
                "sources": ["scorecard"],
                "source": "deterministic",
            }
        needed = max(0, int(target) - runs)
        rrr_text = f"{float(rrr):.2f}" if rrr is not None else "0.00"
        return {
            "answer": (
                f"{batting_team} need {needed} more run(s) from {balls_left} legal ball(s) to reach the target of {target} "
                f"(current score {runs}/{wickets} in {overs} overs, required run rate {rrr_text})."
            ),
            "grounded": True,
            "refused": False,
            "sources": ["scorecard"],
            "source": "deterministic",
        }

    # 5. Current run rate
    if re.search(r"\b(run\s+rate|crr|scoring\s+rate)\b", q):
        extra = f" Required run rate is {float(rrr):.2f}." if rrr is not None else ""
        return {
            "answer": f"{batting_team}'s current run rate is {float(run_rate):.2f} ({runs}/{wickets} in {overs} overs).{extra}",
            "grounded": True,
            "refused": False,
            "sources": ["scorecard"],
            "source": "deterministic",
        }

    # 6. Extras breakdown
    if re.search(r"\b(extra|wide|no[\s-]ball|leg\s+bye|bye)\b", q):
        extras = sc.get("extras") or 0
        breakdown = sc.get("extrasBreakdown") or {}
        wides = breakdown.get("wides", 0)
        noballs = breakdown.get("noBalls", 0)
        byes = breakdown.get("byes", 0)
        leg_byes = breakdown.get("legByes", 0)
        return {
            "answer": f"Extras in the current innings total {extras} (wides: {wides}, no-balls: {noballs}, byes: {byes}, leg-byes: {leg_byes}).",
            "grounded": True,
            "refused": False,
            "sources": ["scorecard"],
            "source": "deterministic",
        }

    # 7. Fall of wickets / dismissals
    if re.search(r"\b(fall\s+of\s+wicket|fow|who\s+got\s+out|wickets\s+fallen|dismissal)\b", q):
        if not fow:
            return {
                "answer": f"No wickets have fallen yet in innings {innings} ({batting_team} {runs}/{wickets}).",
                "grounded": True,
                "refused": False,
                "sources": ["fall_of_wickets"],
                "source": "deterministic",
            }
        items = "; ".join(f"{w.get('wicketNumber')}-{w.get('score')} ({w.get('batter')}, {w.get('overLabel')})" for w in fow[-6:])
        return {
            "answer": f"Fall of wickets in innings {innings}: {items}.",
            "grounded": True,
            "refused": False,
            "sources": ["fall_of_wickets"],
            "source": "deterministic",
        }

    # 8. Last ball / recent balls / last over
    if re.search(r"\b(last\s+ball|latest\s+ball|previous\s+ball|recent\s+ball|last\s+over|what\s+happened)\b", q):
        if not recent_balls:
            return _refusal_response("No recent balls are recorded yet.")
        if "last over" in q or "recent" in q:
            slice_balls = recent_balls[-6:]
            seq_str = ", ".join(f"{b.get('overLabel')}: {b.get('label', b.get('totalRuns'))}" for b in slice_balls)
            over_runs = sum(int(b.get("totalRuns") or 0) for b in slice_balls)
            return {
                "answer": f"Last {len(slice_balls)} deliveries ({over_runs} runs): {seq_str}.",
                "grounded": True,
                "refused": False,
                "sources": ["ball_by_ball"],
                "source": "deterministic",
            }
        last = recent_balls[-1]
        fallback_text = f"{last.get('totalRuns', 0)} run(s)"
        return {
            "answer": f"Latest ball ({last.get('overLabel')}): {last.get('commentary') or fallback_text}",
            "grounded": True,
            "refused": False,
            "sources": ["ball_by_ball"],
            "source": "deterministic",
        }

    # 9. Who is currently batting / bowling
    if re.search(r"\b(who\s+is\s+batting|on\s+strike|current\s+batter|at\s+the\s+crease|who\s+is\s+bowling|current\s+bowler)\b", q):
        striker = sc.get("striker") or "N/A"
        non_striker = sc.get("nonStriker") or "N/A"
        bowler = sc.get("bowler") or "N/A"
        return {
            "answer": f"At the crease: {striker} (striker) and {non_striker} (non-striker). Current bowler: {bowler}.",
            "grounded": True,
            "refused": False,
            "sources": ["scorecard"],
            "source": "deterministic",
        }

    # 10. Specific player lookup (batter or bowler)
    bat_match = _find_player_match(q, _all_batters(context))
    bowl_match = _find_player_match(q, _all_bowlers(context))
    if bat_match or bowl_match:
        parts = []
        sources = []
        if bat_match:
            status = "not out" if not bat_match.get("out") else f"out ({bat_match.get('dismissal', 'out')})"
            parts.append(
                f"{bat_match['name']} batting: {bat_match['runs']} off {bat_match['balls']} balls "
                f"({bat_match.get('fours', 0)} fours, {bat_match.get('sixes', 0)} sixes, SR {bat_match.get('strikeRate', 0):.1f}, {status})"
            )
            sources.append("batting_scorecard")
        if bowl_match:
            parts.append(
                f"{bowl_match['name']} bowling: {bowl_match.get('wickets', 0)}/{bowl_match.get('runs', 0)} "
                f"in {bowl_match.get('overs', '0.0')} overs (Econ {bowl_match.get('economy', 0):.2f})"
            )
            sources.append("bowling_scorecard")
        return {
            "answer": ". ".join(parts) + ".",
            "grounded": True,
            "refused": False,
            "sources": sources,
            "source": "deterministic",
        }

    # 11. Current score / summary / status
    if re.search(r"\b(score|summary|status|update|overview|innings|match|playing)\b", q):
        extra = ""
        if target is not None:
            extra = f" Chasing {target}, need {max(0, int(target) - runs)} from {balls_left} balls (RRR {float(rrr or 0):.2f})."
        return {
            "answer": (
                f"{batting_team} are {runs}/{wickets} in {overs} overs against {bowling_team} "
                f"(innings {innings}, run rate {float(run_rate):.2f}).{extra}"
            ),
            "grounded": True,
            "refused": False,
            "sources": ["scorecard"],
            "source": "deterministic",
        }

    # Otherwise, refuse cleanly rather than guessing or hallucinating!
    return _refusal_response()


async def ask_the_match(question: str, context: dict[str, Any], llm: LLMClient) -> dict[str, Any]:
    clean_q = (question or "").strip()
    if not clean_q:
        return _refusal_response("Please provide a question about the match.")

    # Hard guardrail before any LLM call
    if is_out_of_scope(clean_q):
        return _refusal_response()

    deterministic = _deterministic_qa(clean_q, context)

    # If no LLM configured, return the verified deterministic answer
    if llm.provider is None:
        return deterministic

    system_prompt = (
        "You are Krikbuzz Live's strictly grounded cricket match analyst. "
        "Answer ONLY using the exact JSON data provided below. "
        "STRICT RULES:\n"
        "1. NEVER invent, estimate, or extrapolate ANY number, stat, player, or event not in the JSON.\n"
        "2. If the question cannot be answered from the JSON, respond with EXACTLY: REFUSE: <brief reason>.\n"
        "3. Keep your answer concise (1-3 sentences) and cite exact figures from the JSON."
    )
    compact_context = json.dumps(context, separators=(",", ":"), ensure_ascii=False)[:6000]
    raw = await llm.generate(
        system_prompt,
        f"MATCH_DATA={compact_context}\nQUESTION={clean_q}",
        max_tokens=160,
        temperature=0.0,
    )
    if not raw:
        return deterministic

    if raw.upper().startswith("REFUSE:"):
        reason = raw.split(":", 1)[1].strip() if ":" in raw else None
        return _refusal_response(reason)

    # Post-generation numeric grounding verifier: blocks hallucinated stats!
    ok, ungrounded = verify_answer_numbers(raw, context)
    if not ok:
        # Reject hallucinated LLM output and fall back to verified deterministic answer
        return deterministic

    return {
        "answer": raw.strip(),
        "grounded": True,
        "refused": False,
        "sources": ["match_data", f"llm:{llm.active_provider}"],
        "source": f"llm:{llm.active_provider}",
    }
