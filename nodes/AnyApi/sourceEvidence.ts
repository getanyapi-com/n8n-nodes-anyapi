import type { IDataObject } from 'n8n-workflow';
import { UnexpectedError } from 'n8n-workflow';

// What discovery detail measured about one source over the trailing 30 days:
// `fills` (records returned, and per field how many filled it) and `observed`
// (measured capabilities). Both are optional; a capability name this node does
// not know is dropped, so a new measurement needs no node release.

const KNOWN_CAPABILITIES = new Set(['redirect_links', 'page_depth']);

function contractError(path: string, message: string): never {
	throw new UnexpectedError(`Customer-safe discovery contract violation at ${path}: ${message}`);
}

function recordAt(value: unknown, path: string): IDataObject {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) {
		return contractError(path, 'expected an object');
	}
	return value as IDataObject;
}

function stringAt(value: unknown, path: string): string {
	if (typeof value !== 'string') return contractError(path, 'expected a string');
	return value;
}

function countAt(value: unknown, path: string): number {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
		return contractError(path, 'expected a non-negative integer');
	}
	return value;
}

function arrayAt(value: unknown, path: string): unknown[] {
	if (!Array.isArray(value)) return contractError(path, 'expected an array');
	return value;
}

function fillsAt(value: unknown, path: string): IDataObject {
	const fills = recordAt(value, path);
	return {
		window: stringAt(fills.window, `${path}.window`),
		since: stringAt(fills.since, `${path}.since`),
		unit: stringAt(fills.unit, `${path}.unit`),
		records: countAt(fills.records, `${path}.records`),
		fields: arrayAt(fills.fields, `${path}.fields`).map((entry, index) => {
			const at = `${path}.fields[${index}]`;
			const field = recordAt(entry, at);
			return {
				field: stringAt(field.field, `${at}.field`),
				records: countAt(field.records, `${at}.records`),
				filled: countAt(field.filled, `${at}.filled`),
			};
		}),
	};
}

function capabilityAt(value: unknown, path: string): IDataObject[] {
	const entry = recordAt(value, path);
	const capability = stringAt(entry.capability, `${path}.capability`);
	if (!KNOWN_CAPABILITIES.has(capability)) return [];
	const projected: IDataObject = { capability };
	if (entry.condition !== undefined) projected.condition = stringAt(entry.condition, `${path}.condition`);
	if (entry.bucket !== undefined) projected.bucket = stringAt(entry.bucket, `${path}.bucket`);
	projected.attempts = countAt(entry.attempts, `${path}.attempts`);
	projected.matched = countAt(entry.matched, `${path}.matched`);
	return [projected];
}

function observedAt(value: unknown, path: string): IDataObject {
	const observed = recordAt(value, path);
	return {
		window: stringAt(observed.window, `${path}.window`),
		since: stringAt(observed.since, `${path}.since`),
		capabilities: arrayAt(observed.capabilities, `${path}.capabilities`).flatMap((entry, index) =>
			capabilityAt(entry, `${path}.capabilities[${index}]`),
		),
	};
}

/** Adds a lane's measured `fills` and `observed` when present and not null. */
export function withSourceEvidence(projected: IDataObject, lane: IDataObject, path: string): IDataObject {
	if (lane.fills !== undefined && lane.fills !== null) {
		projected.fills = fillsAt(lane.fills, `${path}.fills`);
	}
	if (lane.observed !== undefined && lane.observed !== null) {
		projected.observed = observedAt(lane.observed, `${path}.observed`);
	}
	return projected;
}
