"""Translate a modeled exposure into an account-level discovery plan."""

PLAYS = {
    "Demand surge": (
        "Qualify a capacity expansion", "Demand planning", "orders, backlog, or capacity guidance",
        "Model one bottleneck and compare the cost of added capacity with the cost of delayed fulfillment.",
        "Confirm a capacity constraint, its business cost, and the decision date.",
    ),
    "Technology disruption": (
        "Protect delivery or qualify alternative capacity", "Technology strategy", "delivery delays, vendor availability, or migration plans",
        "Compare a mitigation pilot with the current plan on time to deploy, switching cost, and service risk.",
        "Confirm a workload at risk, a viable alternative, and the owner of the migration window.",
    ),
    "Funding round": (
        "Qualify an investment tied to the funding milestone", "Finance", "the announced use of proceeds and hiring or expansion plans",
        "Propose a phased implementation tied to one funded milestone and a measurable time-to-value target.",
        "Confirm a funded initiative, its budget owner, and a milestone the team can influence.",
    ),
    "Acquisition": (
        "Map the integration and consolidation decision", "Integration management", "the deal timeline and publicly stated integration priorities",
        "Scope a short discovery workshop to inventory overlapping systems and identify one migration or rationalization pilot.",
        "Confirm the integration owner, the first decision deadline, and the systems in scope.",
    ),
    "Workforce reduction": (
        "Validate a workflow continuity opportunity", "Business operations", "confirmed changes in staffing, service levels, or operating priorities",
        "Assess one workflow for cycle time and error rate, then test whether process redesign or automation improves both.",
        "Confirm a service bottleneck, an accountable owner, and a baseline the team can measure.",
    ),
    "Geographic expansion": (
        "Qualify a regional rollout", "Regional operations", "announced markets, rollout dates, or local compliance requirements",
        "Propose a one-market pilot with explicit localization, compliance, and launch-readiness criteria.",
        "Confirm the target market, local requirements, and a sponsor with authority over the launch.",
    ),
    "Product launch": (
        "Qualify a launch or integration opportunity", "Product partnerships", "the launch date, supported integrations, or rollout limits",
        "Compare a launch-readiness assessment with one partner integration and define a success metric for the better fit.",
        "Confirm a launch dependency, an owner, and a testable integration or adoption target.",
    ),
    "Competitive entry": (
        "Test retention or displacement potential", "Commercial strategy", "positioning changes, contract timing, or customer migration evidence",
        "Compare the incumbent and alternative against agreed evaluation criteria and the cost of switching.",
        "Confirm an evaluation window, a decision maker, and a measurable gap in the current solution.",
    ),
}

SECTOR_STAKEHOLDERS = {
    "Semiconductors": "Supply chain or manufacturing operations",
    "Cloud platforms": "Infrastructure capacity or platform engineering",
    "Enterprise software": "Product operations or enterprise architecture",
    "Automotive": "Supplier quality or production planning",
    "Healthcare": "Operational leadership or interoperability",
    "Financial services": "Risk operations or transaction infrastructure",
}


def build_action_plan(company, origin, event, result, *, title=None, shortlist=False):
    objective, sponsor, evidence, proposal, gate = PLAYS[event]
    impact = result["impact"]
    confidence = result["confidence"]
    if shortlist:
        priority, timing = "Validate this week", ("Within 2 business days", "This week", "Within 2 weeks")
    elif abs(impact) >= 0.12 and confidence >= 0.45:
        priority, timing = "Research this cycle", ("This week", "Within 2 weeks", "Within 30 days")
    else:
        priority, timing = "Monitor for evidence", ("At the next public update", "After corroboration", "After qualification")
    signal = "operating pressure" if impact < 0 else "potential upside" if impact > 0 else "no directional effect"
    if impact < 0:
        outcome = "Lead with risk reduction and quantify the cost of delay."
    elif impact > 0:
        outcome = "Lead with measurable upside and test the account's ability to capture it."
    else:
        outcome = "Revisit this proposal only if new evidence establishes a directional effect."
    name = company["name"]
    stakeholder = SECTOR_STAKEHOLDERS.get(company.get("industry"), "Operations")
    peer = result["pathNames"][-2]
    link = result["evidence"][-1].lower()
    documented_scope = result["pathDetails"][-1]["source"]["summary"]
    trigger = f"«{title}», starting at {origin}" if title else f"{event.lower()} at {origin}"
    scope = (
        "If confirmed, coordinate discovery across the operating team and budget owner."
        if (company.get("employees") or 0) >= 10_000 else
        "If confirmed, keep discovery focused on one workflow and one accountable owner."
    )
    hold = f"Keep {name} on watch if you cannot confirm an operational dependency on {peer}."
    if event == "Technology disruption" and company.get("industry") == "Cloud platforms" and impact < 0:
        objective = "Verify the rollout at risk and qualify alternative capacity"
        sponsor = "Owner of the affected cloud or AI rollout"
        proposal = ("Compare reallocating existing capacity, qualifying an alternate supplier, and delaying "
                    "one workload. Record the earliest viable date, migration effort, and service trade-off.")
        gate = ("Confirm an affected workload, its capacity shortfall and rollout date, and the person "
                "who can approve a mitigation pilot.")
        hold = "Keep the account on watch if committed capacity or qualified accelerator alternatives cover the rollout."
    elif event == "Technology disruption" and impact > 0:
        objective = "Qualify a rollout that could move forward"
        proposal = "Compare an accelerated rollout with the current schedule and scope one milestone that could move."
        gate = "Confirm the additional capacity, a measurable benefit, and the owner who can approve the new timeline."
    return {
        "priority": priority,
        "objective": objective,
        "whyNow": f"The model projects {signal} for {name} under {trigger}, through its documented {link} connection with {peer}.",
        "stakeholders": [stakeholder, sponsor, "Procurement or the budget owner"],
        "steps": [
            {"title": "Verify the trigger", "timing": timing[0], "owner": "Account research",
             "action": f"{documented_scope} Check {name} for {evidence} and confirm whether the exposure is material."},
            {"title": "Qualify with the account", "timing": timing[1], "owner": "Account owner",
             "action": f"{scope} Ask: {result['discoveryQuestion']}"},
            {"title": "Propose a next step", "timing": timing[2], "owner": "Account owner + solutions team",
             "action": f"{proposal} {outcome}"},
        ],
        "decisionGate": gate,
        "holdIf": hold,
    }
