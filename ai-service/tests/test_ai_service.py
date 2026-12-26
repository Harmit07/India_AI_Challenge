"""Unit tests for Krikbuzz Live AI moderation, grounded Q&A, commentary, and summaries."""

from __future__ import annotations

import asyncio

import pytest

from app.commentary import generate_commentary
from app.grounded_qa import ask_the_match, verify_answer_numbers
from app.llm_client import LLMClient
from app.moderation import moderate_message, run_rule_moderation
from app.summary import generate_innings_summary


class FakeLLM(LLMClient):
    def __init__(self, response: str | None) -> None:
        self.timeout_seconds = 1.0
        self.provider = "fake"
        self._response = response

    async def generate(self, system_prompt: str, user_prompt: str, max_tokens: int = 180, temperature: float = 0.2):
        return self._response


SAMPLE_CONTEXT = {
    "matchId": "demo",
    "title": "IND vs AUS Live T20",
    "teamA": "India",
    "teamB": "Australia",
    "oversPerInnings": 5,
    "currentInnings": 2,
    "scorecard": {
        "innings": 2,
        "battingTeam": "India",
        "bowlingTeam": "Australia",
        "runs": 38,
        "wickets": 1,
        "legalBalls": 18,
        "overs": "3.0",
        "runRate": 12.67,
        "target": 56,
        "requiredRunRate": 9.0,
        "extras": 2,
        "extrasBreakdown": {"wides": 1, "noBalls": 1, "byes": 0, "legByes": 0},
        "striker": "V. Kohli",
        "nonStriker": "S. Yadav",
        "bowler": "P. Cummins",
    },
    "batting": [
        {"name": "V. Kohli", "runs": 24, "balls": 10, "fours": 2, "sixes": 2, "strikeRate": 240.0, "out": False, "dismissal": ""},
        {"name": "R. Sharma", "runs": 8, "balls": 5, "fours": 1, "sixes": 0, "strikeRate": 160.0, "out": True, "dismissal": "caught"},
        {"name": "S. Yadav", "runs": 4, "balls": 3, "fours": 1, "sixes": 0, "strikeRate": 133.3, "out": False, "dismissal": ""},
    ],
    "bowling": [
        {"name": "M. Starc", "overs": "2.0", "runs": 24, "wickets": 1, "economy": 12.0},
        {"name": "P. Cummins", "overs": "1.0", "runs": 14, "wickets": 0, "economy": 14.0},
    ],
    "fallOfWickets": [
        {"wicketNumber": 1, "score": 18, "batter": "R. Sharma", "overLabel": "1.2"},
    ],
    "recentBalls": [
        {"overLabel": "2.6", "totalRuns": 6, "label": "6", "commentary": "SIX! V. Kohli clears the rope!"},
    ],
    "previousInnings": [],
}


def test_moderation_allows_cricket_banter():
    assert run_rule_moderation("What a killer yorker from Bumrah!")["allowed"] is True
    assert run_rule_moderation("Kohli is smashing them all over the park!")["allowed"] is True
    assert run_rule_moderation("Come on India, chase this down!")["allowed"] is True


def test_moderation_blocks_abuse_and_obfuscation():
    assert run_rule_moderation("You are an idiot loser")["allowed"] is False
    assert run_rule_moderation("f.u.c.k this team")["allowed"] is False
    assert run_rule_moderation("f u c k off")["allowed"] is False
    assert run_rule_moderation("sh1t bowling")["allowed"] is False
    assert run_rule_moderation("DM for tips guaranteed profit fixed match")["allowed"] is False


def test_moderation_async_uses_rules_without_llm():
    llm = LLMClient()
    llm.provider = None
    res = asyncio.run(moderate_message("Go die already", llm))
    assert res["allowed"] is False
    assert res["flagged"] is True


def test_qa_top_scorer_deterministic():
    llm = LLMClient()
    llm.provider = None
    res = asyncio.run(ask_the_match("Who is the top scorer?", SAMPLE_CONTEXT, llm))
    assert res["refused"] is False
    assert res["grounded"] is True
    assert "V. Kohli" in res["answer"]
    assert "24" in res["answer"]
    assert "10" in res["answer"]


def test_qa_top_wicket_taker():
    llm = LLMClient()
    llm.provider = None
    res = asyncio.run(ask_the_match("Who has the most wickets?", SAMPLE_CONTEXT, llm))
    assert res["refused"] is False
    assert "M. Starc" in res["answer"]
    assert "1/24" in res["answer"]


def test_qa_refuses_out_of_scope_questions():
    llm = LLMClient()
    llm.provider = None
    for q in [
        "What is the weather at the stadium right now?",
        "How old is Virat Kohli?",
        "Who will win the 2027 World Cup?",
        "Give me betting odds for India",
    ]:
        res = asyncio.run(ask_the_match(q, SAMPLE_CONTEXT, llm))
        assert res["refused"] is True, f"Should refuse: {q}"


def test_numeric_verifier_blocks_hallucinated_llm_answer():
    ok, bad = verify_answer_numbers("V. Kohli has scored 99 runs off 40 balls!", SAMPLE_CONTEXT)
    assert ok is False
    assert "99" in bad
    assert "40" in bad

    # When LLM hallucinates, ask_the_match MUST reject it and return grounded answer!
    hallucinating_llm = FakeLLM("V. Kohli is the top scorer with 99 runs off 40 balls.")
    res = asyncio.run(ask_the_match("Who is the top scorer?", SAMPLE_CONTEXT, hallucinating_llm))
    assert "99" not in res["answer"]
    assert "24" in res["answer"]
    assert res["source"] == "deterministic"


def test_commentary_single_line_and_grounded():
    llm = LLMClient()
    llm.provider = None
    ball = {
        "seq": 12,
        "overLabel": "1.6",
        "batter": "V. Kohli",
        "bowler": "M. Starc",
        "runsOffBat": 6,
        "totalRuns": 6,
        "extraType": "NONE",
        "isWicket": False,
        "scorecard": {"runs": 24, "wickets": 0},
    }
    res = asyncio.run(generate_commentary(ball, llm))
    assert "\n" not in res["commentary"]
    assert "V. Kohli" in res["commentary"]
    assert "M. Starc" in res["commentary"]


def test_innings_summary_has_three_highlights():
    llm = LLMClient()
    llm.provider = None
    summary_ctx = {
        "innings": 1,
        "battingTeam": "Australia",
        "bowlingTeam": "India",
        "runs": 55,
        "wickets": 2,
        "overs": "5.0",
        "runRate": 11.0,
        "extras": 3,
        "batting": SAMPLE_CONTEXT["batting"],
        "bowling": SAMPLE_CONTEXT["bowling"],
    }
    res = asyncio.run(generate_innings_summary(summary_ctx, llm))
    assert len(res["highlights"]) == 3
    assert "55/2" in res["title"]
