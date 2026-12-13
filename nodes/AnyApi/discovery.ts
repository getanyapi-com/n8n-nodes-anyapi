import type { IDataObject } from 'n8n-workflow';

import {
	browseResponse,
	detailResponse,
	pricingAt,
	searchResponse,
	type PricingOffer,
} from './discoveryReader';

type DiscoveryRequest = {
	method: 'GET';
	url: string;
	qs?: IDataObject;
	json: true;
};

type DiscoveryExchange<T> = {
	request: DiscoveryRequest;
	read: (value: unknown) => T;
};

/** The unit every catalog price the node shows a human is quoted in. */
const REQUEST_RATE_LABEL = '/1k req';

function fmtUsd(value: number): string {
	if (value >= 1) return `$${value.toFixed(2)}`;
	return `$${value.toFixed(8).replace(/0+$/, '').replace(/\.$/, '')}`;
}

/**
 * Catalog prices are quoted per 1,000 requests, the denomination AnyAPI shows
 * customers everywhere, because most of the catalog costs a fraction of a cent
 * per call and per-request figures cannot be compared by eye. The rate is the
 * offer's published `maxPer1kUsd`, never `maxUsd` scaled here. A per-unit rate
 * is charged per billable item rather than per request, so it keeps its own
 * denomination. A file price is an alternative charge, so it leads; an offer
 * with one or with rates by an input value then states its per-call cap as the
 * base plus the per-unit rate, rates listed cheapest first, and keeps the
 * published per-1k maximum as a separate overall ceiling. Other offers keep the
 * comparable rate alone, without a base quoted in a second denomination.
 */
function priceLabel(value: unknown): string {
	const pricing = pricingAt(value, 'catalog.pricing');
	const offer = pricing.from as unknown as PricingOffer;
	const ceiling = `${fmtUsd(offer.maxPer1kUsd)}${REQUEST_RATE_LABEL}`;
	const perUnit = offer.perUnitUsd ?? 0;
	if (!offer.filePrice && !offer.rates) {
		if (offer.model === 'flat' || perUnit <= 0) return ` (${ceiling})`;
		return ` (${fmtUsd(perUnit)}/${offer.unit}, max ${ceiling})`;
	}
	const cap = perCallCap(offer);
	if (!offer.filePrice) return ` (${cap}; overall at most ${ceiling})`;
	const { baseUsd, perGbUsd } = offer.filePrice;
	const lead = `${fmtUsd(baseUsd)} + ${fmtUsd(perGbUsd)} per GB of the file`;
	if (!cap) return ` (${lead}, at most ${ceiling})`;
	return ` (${lead}, at most ${cap}; overall at most ${ceiling})`;
}

function perCallCap(offer: PricingOffer): string | undefined {
	const base = fmtUsd(offer.baseUsd ?? 0);
	if (offer.rates) {
		const byValue = Object.entries(offer.rates.perUnitUsd)
			.sort(([keyA, a], [keyB, b]) => a - b || (keyA < keyB ? -1 : keyA > keyB ? 1 : 0))
			.map(([key, usd]) => `${key} ${fmtUsd(usd)}`)
			.join(', ');
		return `${base} + the chosen ${offer.rates.field}'s rate per ${offer.unit} (${byValue})`;
	}
	const perUnit = offer.perUnitUsd ?? 0;
	if (offer.model === 'flat' || perUnit <= 0) return undefined;
	return `${base} + ${fmtUsd(perUnit)}/${offer.unit}`;
}

function browseRequest(baseUrl: string, category: unknown): DiscoveryRequest {
	const qs: IDataObject = {};
	if (typeof category === 'string' && category !== '') qs.category = category;
	return { method: 'GET', url: `${baseUrl}/v1/apis`, qs, json: true };
}

/**
 * Ranked search accepts any non-empty combination of `q`, `category` and
 * `platform`, so a scope with no query is a legitimate request. An absent query
 * is omitted rather than sent empty, matching how `browseRequest` treats an
 * absent category; the gateway reads an empty `q` as absent, so a saved
 * workflow that never filled the Query field keeps the results it had.
 */
function searchRequest(baseUrl: string, query: unknown, filters: IDataObject): DiscoveryRequest {
	const qs: IDataObject = {};
	if (typeof query === 'string' && query !== '') qs.q = query;
	if (filters.category) qs.category = filters.category;
	if (filters.platform) qs.platform = filters.platform;
	if (filters.limit) qs.limit = filters.limit;
	return { method: 'GET', url: `${baseUrl}/catalog/search`, qs, json: true };
}

export const customerSafeDiscovery = {
	browse(baseUrl: string, category: unknown): DiscoveryExchange<IDataObject[]> {
		return { request: browseRequest(baseUrl, category), read: browseResponse };
	},
	catalog(baseUrl: string): DiscoveryExchange<IDataObject[]> {
		return { request: { method: 'GET', url: `${baseUrl}/catalog`, json: true }, read: browseResponse };
	},
	detail(baseUrl: string, slug: string): DiscoveryExchange<IDataObject> {
		return {
			request: {
				method: 'GET',
				url: `${baseUrl}/v1/apis/${encodeURIComponent(slug)}`,
				json: true,
			},
			read: detailResponse,
		};
	},
	priceLabel,
	search(baseUrl: string, query: unknown, filters: IDataObject): DiscoveryExchange<IDataObject> {
		return { request: searchRequest(baseUrl, query, filters), read: searchResponse };
	},
};
