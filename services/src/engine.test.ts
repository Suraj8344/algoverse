import assert from "node:assert/strict";
import test from "node:test";
import { decide, localAgents, qualityCheck } from "./engine.ts";

const idea = { title: "Evidence Router", problem: "Builders invest before validating important assumptions.", solution: "Route due diligence to specialist services before development.", targetUsers: "Early-stage teams", constraints: "TestNet" };

test("agent results pass the evidence gate", () => {
  for (const finding of localAgents(idea)) assert.equal(qualityCheck(finding).valid, true);
});

test("decision is deterministic", () => {
  const first = decide(localAgents(idea));
  const second = decide(localAgents(idea));
  assert.deepEqual(first, second);
  assert.match(first.verdict, /PROCEED|REFINE|ABORT/);
});
