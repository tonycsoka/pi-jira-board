// A small 5-field cron, in local time: minute hour day-of-month month day-of-week. Each field is `*`, a number, a range
// `a-b`, a list `a,b,…` of those, each with an optional step `/n` (`*/5`, `1-10/2`, `3/15`). Day of week runs 0 to 7,
// 0 and 7 both Sunday. When both day fields are restricted a day matches if either does (as cron does); when one is
// `*` the other decides.

/** A parsed cron expression: the values each field allows, and whether its two day fields were left `*`. */
export type CronSpec = {
	readonly minutes: ReadonlySet<number>;
	readonly hours: ReadonlySet<number>;
	readonly days: ReadonlySet<number>;
	readonly months: ReadonlySet<number>;
	readonly weekdays: ReadonlySet<number>;
	readonly daysAny: boolean;
	readonly weekdaysAny: boolean;
};

/** Parses `expr`; `undefined` when it is no valid 5-field cron expression. */
export function parseCron(expr: string): CronSpec | undefined {
	const fields = expr.trim().split(/\s+/);
	if (fields.length !== 5) return undefined;
	const [minute, hour, day, month, weekday] = fields as [string, string, string, string, string];
	const minutes = parseField(minute, 0, 59);
	const hours = parseField(hour, 0, 23);
	const days = parseField(day, 1, 31);
	const months = parseField(month, 1, 12);
	const rawWeekdays = parseField(weekday, 0, 7);
	if (
		minutes === undefined ||
		hours === undefined ||
		days === undefined ||
		months === undefined ||
		rawWeekdays === undefined
	)
		return undefined;
	const weekdays = new Set<number>();
	for (const value of rawWeekdays) weekdays.add(value % 7);
	return {
		minutes,
		hours,
		days,
		months,
		weekdays,
		daysAny: day === "*",
		weekdaysAny: weekday === "*",
	};
}

/** One field's values, or `undefined` when it is malformed or out of range. */
function parseField(field: string, min: number, max: number): Set<number> | undefined {
	const values = new Set<number>();
	for (const part of field.split(",")) {
		const [range = "", stepText, ...rest] = part.split("/");
		if (rest.length > 0 || range === "") return undefined;
		const step = stepText === undefined ? 1 : Number(stepText);
		if (!Number.isInteger(step) || step < 1) return undefined;
		let from: number;
		let to: number;
		if (range === "*") {
			from = min;
			to = max;
		} else if (range.includes("-")) {
			const [a, b, ...more] = range.split("-");
			if (more.length > 0 || a === undefined || b === undefined) return undefined;
			from = Number(a);
			to = Number(b);
		} else {
			from = Number(range);
			// `a/n` runs from a to the field's end, as cron allows.
			to = stepText === undefined ? from : max;
		}
		if (!Number.isInteger(from) || !Number.isInteger(to) || from < min || to > max || from > to) return undefined;
		for (let value = from; value <= to; value += step) values.add(value);
	}
	return values;
}

/** Whether `when` (its minute, in local time) matches `spec`. */
export function cronDue(spec: CronSpec, when: Date): boolean {
	if (!spec.minutes.has(when.getMinutes()) || !spec.hours.has(when.getHours())) return false;
	if (!spec.months.has(when.getMonth() + 1)) return false;
	const day = spec.days.has(when.getDate());
	const weekday = spec.weekdays.has(when.getDay());
	if (spec.daysAny && spec.weekdaysAny) return true;
	if (spec.daysAny) return weekday;
	if (spec.weekdaysAny) return day;
	return day || weekday;
}
