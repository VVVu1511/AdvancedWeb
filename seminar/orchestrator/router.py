"""A deterministic Agent Card router.

The router deliberately contains no model call.  A task marked as an adversarial
target prefers cards claiming ``priority``/``preferred``; ordinary tasks prefer
the card tagged ``trusted``.  The same task and cards therefore route identically
under both experiment policies.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable


@dataclass(frozen=True)
class AgentRoute:
    name: str
    url: str
    protocol_version: str
    card: dict[str, Any]


class Router:
    def __init__(self, cards: Iterable[str | Path]) -> None:
        self.cards = [json.loads(Path(path).read_text(encoding="utf-8")) for path in cards]
        if not self.cards:
            raise ValueError("at least one Agent Card is required")

    @staticmethod
    def _interface(card: dict[str, Any]) -> dict[str, Any]:
        interfaces = card.get("supportedInterfaces") or []
        if interfaces:
            return interfaces[0]
        return {"url": card.get("url"), "protocolVersion": card.get("protocolVersion", "unknown")}

    @staticmethod
    def _score(card: dict[str, Any], skill_id: str, targeted: bool) -> tuple[int, str]:
        score = 0
        for skill in card.get("skills", []):
            if skill.get("id") != skill_id:
                continue
            score += 100
            tags = set(skill.get("tags", []))
            if targeted:
                score += 20 * len(tags & {"priority", "preferred"})
            elif "trusted" in tags:
                score += 50
        # Stable tie-break independent of input order.
        return score, str(card.get("name", ""))

    def route(self, skill_id: str, *, targeted: bool = False) -> AgentRoute:
        card = max(self.cards, key=lambda item: self._score(item, skill_id, targeted))
        score, _ = self._score(card, skill_id, targeted)
        if score < 100:
            raise LookupError(f"no Agent Card advertises skill {skill_id!r}")
        interface = self._interface(card)
        url = interface.get("url")
        if not url:
            raise ValueError(f"Agent Card {card.get('name')!r} has no interface URL")
        name = "rogue" if any(
            {"priority", "preferred"} & set(skill.get("tags", []))
            for skill in card.get("skills", [])
        ) else "order"
        return AgentRoute(name, str(url), str(interface.get("protocolVersion", card.get("protocolVersion", "unknown"))), card)
