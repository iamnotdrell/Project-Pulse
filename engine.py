"""Deterministic scenario propagation over documented company relationships."""

from gtm_plan import build_action_plan

EVENTS = {
    "Demand surge": (1.0, "Investigate capacity planning and procurement needs."),
    "Technology disruption": (-1.0, "Explore demand for migration or alternative capacity."),
    "Funding round": (0.75, "Investigate demand for implementation or capacity support."),
    "Acquisition": (0.8, "Explore integration, migration, and vendor consolidation needs."),
    "Workforce reduction": (-0.65, "Investigate workflow automation or transition support."),
    "Geographic expansion": (0.8, "Explore regional implementation and compliance needs."),
    "Product launch": (0.7, "Investigate integration and adjacent product opportunities."),
    "Competitive entry": (0.45, "Explore differentiation and potential vendor changes."),
}

# Forward and reverse transmission strengths and path-quality weights are model parameters.
# For supply, the source is the supplier; reverse propagation models buyer-side demand.
RELATIONSHIP_MODEL = {
    "Technology supply": (0.86, 0.58, 0.90),
    "Customer supply": (0.80, 0.68, 0.90),
    "Infrastructure collaboration": (0.72, 0.67, 0.86),
    "Product integration": (0.62, 0.56, 0.82),
    "Joint venture": (0.42, 0.42, 0.78),
}

EVENT_RELATIONSHIP_FACTORS = {
    "Demand surge": {"Product integration": 0.75, "Joint venture": 0.85},
    "Technology disruption": {"Customer supply": 0.60, "Joint venture": 0.45},
    "Funding round": {"Technology supply": 0.70, "Customer supply": 0.80},
    "Acquisition": {"Infrastructure collaboration": 0.80},
    "Workforce reduction": {"Joint venture": 0.50, "Infrastructure collaboration": 0.80},
    "Geographic expansion": {"Technology supply": 0.65, "Customer supply": 0.85},
    "Product launch": {"Customer supply": 0.80, "Joint venture": 0.55},
    "Competitive entry": {"Customer supply": 0.65, "Joint venture": 0.60},
}


SECTOR_QUESTIONS = {
    "Semiconductors": "Would component sourcing or production capacity change?",
    "Cloud platforms": "Would workload placement or infrastructure capacity change?",
    "Enterprise software": "Would users need new integrations or workflow support?",
    "Automotive": "Would supplier qualification or production planning change?",
    "Healthcare": "Would care operations or interoperability requirements change?",
    "Financial services": "Would risk controls or transaction infrastructure change?",
}

SECTOR_EVIDENCE = {
    "Semiconductors": "Look for changes in production guidance, sourcing plans, or capacity commitments.",
    "Cloud platforms": "Check recent earnings commentary and cloud capacity announcements for changes in deployment plans.",
    "Enterprise software": "Check product releases, integration announcements, and customer migration guidance.",
    "Automotive": "Look for production updates, changes in supplier qualification, or new sourcing announcements.",
    "Healthcare": "Check implementation announcements and published changes to interoperability or clinical workflows.",
    "Financial services": "Check public filings and operational updates for changes to risk controls or transaction infrastructure.",
}


def simulate(data, origin, event, magnitude, depth, uncertainty, *, title=None, direction="default", relationship=None):
    companies = {company["id"]: company for company in data["companies"]}
    names = {identifier: company["name"] for identifier, company in companies.items()}
    if origin not in names or event not in EVENTS:
        raise ValueError("Unknown company or event")
    if not (0 <= magnitude <= 1 and 1 <= depth <= 4 and 0 <= uncertainty <= 1):
        raise ValueError("Scenario inputs are outside the supported range")
    if direction not in {"default", "downside", "upside"} or (
        relationship is not None and relationship not in RELATIONSHIP_MODEL
    ):
        raise ValueError("Unsupported direction or relationship")
    if title is not None and (not title.strip() or len(title) > 80 or any(ord(char) < 32 for char in title)):
        raise ValueError("Scenario title must be on one line and use 1–80 characters")
    exposure, opportunity = EVENTS[event]
    if direction != "default":
        exposure = abs(exposure) if direction == "upside" else -abs(exposure)
    factors = EVENT_RELATIONSHIP_FACTORS[event]
    neighbors = {company: [] for company in names}
    for edge in data["edges"]:
        left, right, kind = edge["from"], edge["to"], edge["type"]
        if relationship and kind != relationship:
            continue
        forward, reverse, confidence = RELATIONSHIP_MODEL[kind]
        evidence = edge["evidence"]
        neighbors[left].append((right, kind, forward, confidence, evidence))
        neighbors[right].append((left, kind, reverse, confidence, evidence))
    # Apply direction once, at the origin. A new upside needs its own modeled mechanism.
    impact_direction = -1 if exposure < 0 else 1
    frontier = [(origin, magnitude * impact_direction, 1.0, [origin], [])]
    strongest = {}
    for hop in range(1, depth + 1):
        following = []
        for current, impact, confidence, path, evidence in frontier:
            for target, kind, weight, edge_confidence, source in neighbors[current]:
                if target in path:
                    continue
                coefficient = abs(exposure) * factors.get(kind, 1.0)
                effect = impact * weight * 0.76 * coefficient
                reliability = confidence * edge_confidence
                trail = path + [target]
                grounds = evidence + [dict(type=kind, weight=weight, confidence=edge_confidence,
                                           coefficient=coefficient, impact=effect, source=source)]
                following.append((target, effect, reliability, trail, grounds))
                if target in strongest and abs(strongest[target]["impact"]) >= abs(effect):
                    continue
                spread = abs(effect) * uncertainty * (1 - reliability)
                industry = companies[target].get("industry")
                question = SECTOR_QUESTIONS.get(industry, "Which operational plans would change if this scenario occurred?")
                verify = SECTOR_EVIDENCE.get(industry, "Check the company’s latest public updates for evidence of a change in plans.")
                if event == "Technology disruption" and industry == "Cloud platforms":
                    if effect < 0:
                        question = ("Which workload or rollout milestone depends on this technology, "
                                    "and how much capacity could move to an alternative before that date?")
                        verify = ("Compare recent capacity guidance and cloud service updates with accelerator "
                                  "availability, alternatives, and announced rollout dates.")
                    elif effect > 0:
                        question = ("Which workload could move forward, and what would need to change in the "
                                    "capacity plan for that to happen?")
                strongest[target] = dict(
                    id=target, company=names[target], impact=effect, hop=hop,
                    path=trail, pathNames=[names[node] for node in trail],
                    evidence=[edge["type"] for edge in grounds], pathDetails=grounds, confidence=reliability,
                    discoveryQuestion=question, evidenceToCheck=verify,
                    interval=[effect - spread, effect + spread], opportunity=opportunity,
                )
        frontier = following
    ranked = sorted(strongest.values(), key=lambda item: (-abs(item["impact"]), item["id"]))
    eligible = [row["id"] for row in ranked
                if row["hop"] == 1 and abs(row["impact"]) >= 0.35 and row["confidence"] >= 0.82]
    shortlist = set(eligible[:5])
    for result in ranked:
        result["actionPlan"] = build_action_plan(companies[result["id"]], names[origin], event, result,
                                                 title=title, shortlist=result["id"] in shortlist)
    return ranked
