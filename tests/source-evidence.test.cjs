const assert = require('node:assert/strict');
const test = require('node:test');

const { clone, detailFixture, execute } = require('./helpers.cjs');

const fills = {
	window: '30d',
	since: '2026-12-09',
	unit: 'record',
	records: 4834519,
	fields: [
		{ field: 'link', records: 4834519, filled: 4834519 },
		{ field: 'currency', records: 4834519, filled: 0 },
	],
};

const observed = {
	window: '30d',
	since: '2026-12-19',
	capabilities: [
		{ capability: 'page_depth', bucket: '1', attempts: 128, matched: 116 },
		{ capability: 'page_depth', condition: 'has_site_operator', bucket: '1', attempts: 255, matched: 60 },
		{ capability: 'redirect_links', attempts: 177, matched: 50 },
		{ capability: 'future_measure', attempts: 9, matched: 9 },
	],
};

async function getSchemaWith(lane0, options) {
	const detail = detailFixture();
	detail.lanes = clone(detail.lanes);
	detail.lanes[0] = { ...detail.lanes[0], ...lane0 };
	const { output } = await execute({ operation: 'getSchema', sku: detail.slug }, detail, options);
	return output[0][0].json;
}

test('Get API Schema shows each source with its measured fills and observed capabilities', async () => {
	const projected = await getSchemaWith({ fills, observed });
	const lane = projected.lanes[0];
	assert.equal(typeof lane.source.id, 'string');
	assert.deepEqual(lane.fills, fills);
	assert.deepEqual(lane.observed, { ...observed, capabilities: observed.capabilities.slice(0, 3) });
	assert.ok(!Object.hasOwn(projected.lanes[1], 'observed'));
});

test('Get API Schema leaves absent or null measurements out', async () => {
	const lane = (await getSchemaWith({ fills: null })).lanes[0];
	assert.ok(!Object.hasOwn(lane, 'fills'));
	assert.ok(!Object.hasOwn(lane, 'observed'));
});

test('Get API Schema rejects a malformed known measurement shape', async () => {
	for (const [lane0, message] of [
		[{ fills: { ...fills, records: -1 } }, /lanes\[0\]\.fills\.records/],
		[
			{ observed: { ...observed, capabilities: [{ capability: 'page_depth', attempts: 'x', matched: 0 }] } },
			/lanes\[0\]\.observed\.capabilities\[0\]\.attempts/,
		],
	]) {
		const projected = await getSchemaWith(lane0, { continueOnFail: true });
		assert.match(projected.error, message);
	}
});
