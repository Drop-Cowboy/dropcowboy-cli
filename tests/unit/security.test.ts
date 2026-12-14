import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('node-fetch', () => jest.fn());

const posixOnly = process.platform === 'win32' ? test.skip : test;

let home: string;
let originalUmask: number;

// os.homedir() reads the real environment, which Jest's process.env copy does not reach.
function loadConfig() {
    return require('../../src/config') as typeof import('../../src/config');
}

function modeOf(file: string) {
    return fs.statSync(file).mode & 0o777;
}

beforeEach(() => {
    originalUmask = process.umask(0o022);
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'dropcowboy-home-'));
    jest.spyOn(os, 'homedir').mockReturnValue(home);
});

afterEach(() => {
    jest.restoreAllMocks();
    process.umask(originalUmask);
    fs.rmSync(home, { recursive: true, force: true });
});

describe('config file permissions', () => {
    beforeEach(() => {
        if (!loadConfig().getConfigPath().startsWith(home + path.sep)) {
            throw new Error('Refusing to run: config path is outside the temp home');
        }
    });

    posixOnly('creates ~/.dropcowboyrc readable by the owner only', () => {
        const config = loadConfig();
        config.setGlobalConfig('11111111-2222-3333-4444-555555555555', 'not-a-real-secret');

        const file = path.join(home, '.dropcowboyrc');
        expect(modeOf(file)).toBe(0o600);
        expect(JSON.parse(fs.readFileSync(file, 'utf-8')).secret).toBe('not-a-real-secret');
    });

    posixOnly('stays 0600 under a permissive umask', () => {
        process.umask(0);
        const config = loadConfig();
        config.setGlobalConfig('11111111-2222-3333-4444-555555555555', 'not-a-real-secret');

        expect(modeOf(path.join(home, '.dropcowboyrc'))).toBe(0o600);
    });

    posixOnly('replaces an existing world-readable file with a private one', () => {
        const file = path.join(home, '.dropcowboyrc');
        fs.writeFileSync(file, '{}', { mode: 0o644 });
        fs.chmodSync(file, 0o644);

        const config = loadConfig();
        config.setGlobalConfig('11111111-2222-3333-4444-555555555555', 'not-a-real-secret');

        expect(modeOf(file)).toBe(0o600);
    });

    posixOnly('leaves no temp files behind', () => {
        const config = loadConfig();
        config.setGlobalConfig('11111111-2222-3333-4444-555555555555', 'not-a-real-secret');

        expect(fs.readdirSync(home)).toEqual(['.dropcowboyrc']);
    });

    posixOnly('tightens a world-readable file written by an older version when it is read', () => {
        const file = path.join(home, '.dropcowboyrc');
        fs.writeFileSync(file, JSON.stringify({ teamId: 'a', secret: 'b' }));
        fs.chmodSync(file, 0o644);

        const config = loadConfig();
        expect(config.getGlobalConfig()).toEqual({ teamId: 'a', secret: 'b' });
        expect(modeOf(file)).toBe(0o600);
    });

    posixOnly('updates and tightens the target of a symlinked config instead of replacing the link', () => {
        const target = path.join(home, 'dotfiles-dropcowboyrc');
        const link = path.join(home, '.dropcowboyrc');
        fs.writeFileSync(target, JSON.stringify({ teamId: 'a', secret: 'b' }));
        fs.chmodSync(target, 0o644);
        fs.symlinkSync(target, link);

        const config = loadConfig();
        expect(config.getGlobalConfig()).toEqual({ teamId: 'a', secret: 'b' });
        expect(modeOf(target)).toBe(0o600);

        fs.chmodSync(target, 0o644);
        config.setGlobalConfig('11111111-2222-3333-4444-555555555555', 'not-a-real-secret');

        expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
        expect(modeOf(target)).toBe(0o600);
        expect(JSON.parse(fs.readFileSync(target, 'utf-8')).secret).toBe('not-a-real-secret');
    });
});

describe('baseUrl validation', () => {
    const { validateBaseUrl } = require('../../src/utils/http');

    test('accepts https and strips trailing slashes', () => {
        expect(validateBaseUrl('https://api.dropcowboy.com/v1/')).toBe('https://api.dropcowboy.com/v1');
    });

    test('accepts plain http only to loopback', () => {
        expect(validateBaseUrl('http://localhost:3000')).toBe('http://localhost:3000');
        expect(validateBaseUrl('http://127.0.0.1:3000/v1')).toBe('http://127.0.0.1:3000/v1');
        expect(() => validateBaseUrl('http://api.dropcowboy.com/v1')).toThrow(/https/);
    });

    test('rejects other schemes, embedded credentials and junk', () => {
        expect(() => validateBaseUrl('ftp://api.dropcowboy.com')).toThrow();
        expect(() => validateBaseUrl('https://user:pass@api.dropcowboy.com')).toThrow();
        expect(() => validateBaseUrl('https://api.dropcowboy.com/v1?x=1')).toThrow();
        expect(() => validateBaseUrl('not a url')).toThrow(/Invalid/);
    });

    test('drops an empty query or fragment instead of folding the endpoint into it', () => {
        expect(validateBaseUrl('https://api.dropcowboy.com/v1?')).toBe('https://api.dropcowboy.com/v1');
        expect(validateBaseUrl('https://api.dropcowboy.com/v1#')).toBe('https://api.dropcowboy.com/v1');
    });

    test('the client refuses an insecure baseUrl before sending anything', () => {
        const fetch = require('node-fetch') as jest.Mock;
        fetch.mockClear();
        const DropCowboy = require('../../src/index').default;
        expect(() => new DropCowboy({ teamId: 't', secret: 's', baseUrl: 'http://evil.example.com' })).toThrow(/https/);
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('request', () => {
    const fetch = require('node-fetch') as jest.Mock;
    const DropCowboy = require('../../src/index').default;

    beforeEach(() => {
        fetch.mockReset();
        fetch.mockResolvedValue({ ok: true, status: 200, text: async () => '{"ok":true}' });
    });

    test('refuses to follow redirects so x-secret is never resent to another host', async () => {
        const client = new DropCowboy({ teamId: 't', secret: 's' });
        await client.listPools();

        const [url, opts] = fetch.mock.calls[0];
        expect(url).toBe('https://api.dropcowboy.com/v1/pool');
        expect(opts.redirect).toBe('error');
        expect(opts.timeout).toBeGreaterThan(0);
        expect(opts.headers['x-secret']).toBe('s');
    });

    test.each(['../sms', '..', '.', '', 'a/b', 'a?b', 'a#b', '%2e%2e'])('rejects list id %p before sending anything', async (listId) => {
        const client = new DropCowboy({ teamId: 't', secret: 's' });
        await expect(client.getContactList(listId)).rejects.toThrow(/Invalid listId/);
        await expect(client.deleteContactList(listId)).rejects.toThrow(/Invalid listId/);
        await expect(client.renameContactList(listId, { list_name: 'x' })).rejects.toThrow(/Invalid listId/);
        await expect(client.appendContactsToList(listId, { fields: [], values: [] })).rejects.toThrow(/Invalid listId/);
        expect(fetch).not.toHaveBeenCalled();
    });

    test.each(['sendRvm', 'sendSms'])('%s puts team_id and secret in the body, where the send routes read them', async (method) => {
        const client = new DropCowboy({ teamId: 't', secret: 's' });
        await client[method]({ phone_number: '+15555550123' });

        expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ phone_number: '+15555550123', team_id: 't', secret: 's' });
    });

    test('keeps body credentials the caller already supplied', async () => {
        const client = new DropCowboy({ teamId: 't', secret: 's' });
        const payload = { team_id: 'other', secret: 'other-secret' };
        await client.sendRvm(payload);

        expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ team_id: 'other', secret: 'other-secret' });
        expect(payload).toEqual({ team_id: 'other', secret: 'other-secret' });
    });

    test('accepts a uuid list id', async () => {
        const client = new DropCowboy({ teamId: 't', secret: 's' });
        await client.getContactList('5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d');
        expect(fetch.mock.calls[0][0]).toBe('https://api.dropcowboy.com/v1/list/5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d');
    });
});
