// The small cron parser: valid and invalid expressions, a minute matching or not, the default schedule (every 2 minutes,
// Monday to Friday, 8:00 to 17:58 local time).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SYNC_SCHEDULE } from "../contract.ts";
import { cronDue, parseCron } from "../cron.ts";

describe("the cron parser", () => {
	it("parses steps, ranges and lists, and refuses what is not a 5-field cron", () => {
		for (const good of ["* * * * *", "*/2 8-17 * * 1-5", "0,30 9-17/2 1,15 1-12 0-7", "5/15 * * * *"]) {
			assert.notEqual(parseCron(good), undefined, good);
		}
		for (const bad of [
			"",
			"* * * *",
			"* * * * * *",
			"60 * * * *",
			"* 24 * * *",
			"* * 0 * *",
			"* * * 13 *",
			"* * * * 8",
			"*/0 * * * *",
			"a * * * *",
			"1-5-9 * * * *",
		]) {
			assert.equal(parseCron(bad), undefined, bad);
		}
	});

	it("matches a minute by minute, hour, month and day, and 7 is Sunday", () => {
		const spec = parseCron("*/2 8-17 * * 1-5")!;
		const monday = new Date(2026, 11, 21); // 2026-12-21 is a Monday
		assert.equal(monday.getDay(), 1);
		assert.equal(cronDue(spec, new Date(monday.getFullYear(), 11, 21, 8, 0)), true);
		assert.equal(cronDue(spec, new Date(2026, 11, 21, 8, 1)), false);
		assert.equal(cronDue(spec, new Date(2026, 11, 21, 17, 58)), true);
		assert.equal(cronDue(spec, new Date(2026, 11, 21, 18, 0)), false);
		assert.equal(cronDue(spec, new Date(2026, 11, 20, 10, 0)), false, "Sunday");
		assert.equal(cronDue(spec, new Date(2026, 11, 26, 10, 0)), false, "Saturday");
		const sunday7 = parseCron("0 12 * * 7")!;
		assert.equal(cronDue(sunday7, new Date(2026, 11, 20, 12, 0)), true);
		assert.equal(cronDue(sunday7, new Date(2026, 11, 21, 12, 0)), false);
	});

	it("keeps the default: every 2 minutes, Monday to Friday, 8:00 to 17:58", () => {
		const spec = parseCron(DEFAULT_SYNC_SCHEDULE)!;
		assert.notEqual(spec, undefined);
		assert.equal(cronDue(spec, new Date(2026, 11, 22, 9, 30)), true, "Tuesday 9:30");
		assert.equal(cronDue(spec, new Date(2026, 11, 22, 9, 31)), false);
		assert.equal(cronDue(spec, new Date(2026, 11, 22, 18, 0)), false);
		assert.equal(cronDue(spec, new Date(2026, 11, 19, 9, 30)), false, "Saturday");
	});
});
