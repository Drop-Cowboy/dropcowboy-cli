import fetch from 'node-fetch';

const REQUEST_TIMEOUT_MS = 30000;
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

// The credentials travel in headers, so plain http is allowed only to this machine.
export function validateBaseUrl(baseUrl: string): string {
    let url: URL;
    try {
        url = new URL(baseUrl);
    } catch (err) {
        throw new Error(`Invalid DropCowboy baseUrl: ${baseUrl}`);
    }

    const isLoopback = LOOPBACK_HOSTS.includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
        throw new Error(`DropCowboy baseUrl must use https: ${baseUrl}`);
    }
    if (url.username || url.password || url.search || url.hash) {
        throw new Error(`DropCowboy baseUrl must not contain credentials, a query or a fragment: ${baseUrl}`);
    }

    return (url.origin + url.pathname).replace(/\/+$/, '');
}

// An id such as "../sms" would otherwise resolve to a different endpoint.
export function pathSegment(value: string, name: string): string {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
        throw new Error(`Invalid ${name}: ${value}`);
    }
    return value;
}

export async function request(baseUrl: string, endpoint: string, method: string, teamId: string, secret: string, body?: any) {
    const url = baseUrl.replace(/\/$/, '') + endpoint;

    const opts: any = {
        method,
        headers: {
            'Content-Type': 'application/json',
            'x-team-id': teamId,
            'x-secret': secret,
        },
        // node-fetch resends custom headers, x-secret included, to a redirect target on any host.
        redirect: 'error',
        timeout: REQUEST_TIMEOUT_MS,
    };

    if (body !== undefined) opts.body = JSON.stringify(body);

    const res = await fetch(url, opts);
    const text = await res.text();

    try {
        const json = JSON.parse(text);
        if (!res.ok) throw new Error(`API error ${res.status}: ${text}`);
        return json;
    } catch (e) {
        if (!res.ok) throw new Error(`API error ${res.status}: ${text}`);
        return text;
    }
}
