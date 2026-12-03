/**
 * API Proxy
 * Forwards requests to external data providers (Yahoo Finance, CoinGecko, FRED)
 * to avoid CORS issues in browser
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Allowed data providers, mapped to their fixed base origin.
 * Only these providers can be accessed through the proxy, and a proxied
 * url is only ever fetched if its origin matches the provider's origin
 * (prevents server-side request forgery via the url parameter).
 */
const PROVIDER_ORIGINS: Record<string, string> = {
	yahoo: 'https://query1.finance.yahoo.com',
	coingecko: 'https://api.coingecko.com',
	fred: 'https://api.stlouisfed.org'
};

/**
 * GET handler - forwards request to external provider
 */
export const GET: RequestHandler = async ({ params, url, fetch }) => {
	const { provider } = params;
	const targetUrl = url.searchParams.get('url');

	// Validate inputs
	if (!targetUrl) {
		throw error(400, 'Missing url parameter');
	}

	const allowedOrigin = PROVIDER_ORIGINS[provider];
	if (!allowedOrigin) {
		throw error(403, `Provider '${provider}' not allowed`);
	}

	// Validate URL format
	let parsedTarget: URL;
	try {
		parsedTarget = new URL(targetUrl);
	} catch {
		throw error(400, 'Invalid URL format');
	}

	// SSRF guard: the url must point at this provider's fixed base origin
	if (parsedTarget.origin !== allowedOrigin) {
		throw error(400, `URL origin not allowed for provider '${provider}'`);
	}

	// Fetch from provider
	try {
		const response = await fetch(targetUrl, {
			redirect: 'error',
			headers: {
				'User-Agent': 'one-love-wealth/backtesting-ui',
			},
		});

		if (!response.ok) {
			throw error(response.status, `Provider returned ${response.status}`);
		}

		const data = await response.json();
		return json(data);
	} catch (err) {
		console.error('Proxy error:', err);
		throw error(502, 'Failed to fetch from provider');
	}
};
