/**
 * Unit tests for the API proxy SSRF guard.
 *
 * Each allowlisted provider may only fetch its own fixed base origin;
 * foreign origins (including IP literals and loopback) must be rejected
 * with 400, and redirects must not be followed.
 */
import { describe, it, expect } from 'vitest';
import { GET } from './+server';
import type { HttpError } from '@sveltejs/kit';

type HandlerEvent = Parameters<typeof GET>[0];

type FetchCall = { input: string; init?: RequestInit };

function makeEvent(provider: string, targetUrl: string, fetchImpl: typeof fetch): HandlerEvent {
	const url = new URL(`http://localhost/api/proxy/${provider}?url=${encodeURIComponent(targetUrl)}`);
	return {
		params: { provider },
		url,
		fetch: fetchImpl
	} as unknown as HandlerEvent;
}

function stubFetch(responseBody: unknown, responseStatus = 200) {
	const calls: FetchCall[] = [];
	const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
		calls.push({ input: String(input), init });
		return new Response(JSON.stringify(responseBody), {
			status: responseStatus,
			headers: { 'content-type': 'application/json' }
		});
	}) as typeof fetch;
	return { calls, impl };
}

async function errorStatus(result: Response | Promise<Response>): Promise<number> {
	try {
		await result;
	} catch (err) {
		return (err as HttpError).status;
	}
	throw new Error('expected handler to reject with HttpError');
}

const YAHOO_URL = 'https://query1.finance.yahoo.com/v8/finance/chart/SPY?range=1d&interval=1d';

describe('proxy SSRF guard', () => {
	it('proxies a url on the provider origin', async () => {
		const { calls, impl } = stubFetch({ ok: true });
		const response = await GET(makeEvent('yahoo', YAHOO_URL, impl));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		expect(calls).toHaveLength(1);
		expect(calls[0].input).toBe(YAHOO_URL);
	});

	it('does not follow redirects (redirect: "error")', async () => {
		const { calls, impl } = stubFetch({ ok: true });
		await GET(makeEvent('yahoo', YAHOO_URL, impl));
		expect(calls).toHaveLength(1);
		expect(calls[0].init?.redirect).toBe('error');
	});

	it('rejects a foreign origin with 400 and does not fetch', async () => {
		const { calls, impl } = stubFetch({ ok: true });
		const status = await errorStatus(
			GET(makeEvent('yahoo', 'https://evil.example.com/v8/finance/chart/SPY', impl))
		);
		expect(status).toBe(400);
		expect(calls).toHaveLength(0);
	});

	it('rejects an IP literal host with 400 and does not fetch', async () => {
		const { calls, impl } = stubFetch({ ok: true });
		const status = await errorStatus(
			GET(makeEvent('yahoo', 'https://93.184.216.34/v8/finance/chart/SPY', impl))
		);
		expect(status).toBe(400);
		expect(calls).toHaveLength(0);
	});

	it('rejects http://127.0.0.1 with 400 and does not fetch', async () => {
		const { calls, impl } = stubFetch({ ok: true });
		const status = await errorStatus(
			GET(makeEvent('fred', 'http://127.0.0.1/fred/series?series_id=GDP', impl))
		);
		expect(status).toBe(400);
		expect(calls).toHaveLength(0);
	});

	it('rejects an origin belonging to a different provider with 400', async () => {
		const { calls, impl } = stubFetch({ ok: true });
		const status = await errorStatus(
			GET(makeEvent('yahoo', 'https://api.coingecko.com/api/v3/ping', impl))
		);
		expect(status).toBe(400);
		expect(calls).toHaveLength(0);
	});
});
