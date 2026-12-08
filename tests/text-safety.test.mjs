import test from "node:test";
import assert from "node:assert/strict";
import { validateRequestMessage } from "../lib/text-safety/validator.ts";

test("blocks numeric and spelled-out phone numbers before acceptance", () => {
  assert.equal(validateRequestMessage("Call me at 647 555 1234", false).ok, false);
  assert.equal(validateRequestMessage("Call me at six four seven five five five one two three four", false).ok, false);
});

test("blocks spoken email and disguised social contact details before acceptance", () => {
  assert.equal(validateRequestMessage("Email me at nick at example dot com", false).ok, false);
  assert.equal(validateRequestMessage("Find me on insta at nick123", false).ok, false);
});

test("allows ordinary request language and contact sharing after acceptance", () => {
  assert.equal(validateRequestMessage("We can arrange a handover after practice. Thanks!", false).ok, true);
  assert.equal(validateRequestMessage("You can reach me at nick@example.com", true).ok, true);
});

