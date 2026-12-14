#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { Command, InvalidArgumentError } from 'commander';
import { setGlobalConfig, getGlobalConfig, getConfigPath } from '../config';
import { validateBaseUrl } from '../utils/http';
import DropCowboy from '..';

function packageVersion(): string {
    let dir = __dirname;
    for (let i = 0; i < 4; i++) {
        const file = path.join(dir, 'package.json');
        if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8')).version;
        dir = path.dirname(dir);
    }
    return 'unknown';
}

const program = new Command();

program.name('dropcowboy').description('CLI for DropCowboy API').version(packageVersion());

// The API treats any non-empty opt_in as consent, so the string "false" would count as true.
function parseBoolean(value: string): boolean {
    if (value === 'true') return true;
    if (value === 'false') return false;
    throw new InvalidArgumentError('Expected true or false.');
}

function toSnakeCasePayload(opts: Record<string, any>) {
    const payload: Record<string, any> = {};
    Object.entries(opts).forEach(([key, value]) => {
        if (typeof value !== 'function' && key !== 'parent') {
            const snakeKey = key.replace(/([A-Z])/g, '_$1').toLowerCase();
            payload[snakeKey] = value;
        }
    });
    return payload;
}

function promptHidden(question: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const stdin = process.stdin;
        let value = '';

        const cleanup = () => {
            stdin.setRawMode(false);
            stdin.pause();
            stdin.removeListener('data', onData);
            process.stderr.write('\n');
        };
        const onData = (chunk: string) => {
            for (const ch of chunk) {
                if (ch === '\r' || ch === '\n' || ch === '\u0004') {
                    cleanup();
                    resolve(value);
                    return;
                }
                if (ch === '\u0003') {
                    cleanup();
                    reject(new Error('Cancelled'));
                    return;
                }
                if (ch === '\u007f' || ch === '\b') {
                    value = value.slice(0, -1);
                } else {
                    value += ch;
                }
            }
        };

        process.stderr.write(question);
        stdin.setEncoding('utf-8');
        stdin.setRawMode(true);
        stdin.resume();
        stdin.on('data', onData);
    });
}

async function readStdin(): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString('utf-8').trim();
}

async function resolveSecret(flagValue: string | undefined): Promise<string> {
    if (flagValue) {
        console.error('Warning: --secret is visible to other users in the process list and is kept in shell history. Omit it to be prompted, pipe the secret on stdin, or set DROPCOWBOY_SECRET.');
        return flagValue;
    }
    if (process.env.DROPCOWBOY_SECRET) return process.env.DROPCOWBOY_SECRET;
    if (process.stdin.isTTY) return promptHidden('Secret: ');
    return readStdin();
}

program
    .command('config')
    .description('Set global credentials. The secret is read from DROPCOWBOY_SECRET, stdin, or a hidden prompt.')
    .requiredOption('--team-id <teamId>')
    .option('--secret <secret>', 'Deprecated: exposes the secret to other local users')
    .option('--base-url <baseUrl>')
    .action(async (opts: { teamId: string; secret: string | undefined; baseUrl: string | undefined; }) => {
        const secret = await resolveSecret(opts.secret);
        if (!secret) throw new Error('No secret provided.');
        if (opts.baseUrl) validateBaseUrl(opts.baseUrl);

        setGlobalConfig(opts.teamId, secret, opts.baseUrl);
        console.log(`✅ Saved credentials to ${getConfigPath()}`);
    });

program
    .command('send-rvm')
    .description('Send ringless voicemail (rvm)')
    .requiredOption('--brand-id <brandId>')
    .requiredOption('--phone-number <phoneNumber>')
    .option('--audio-url <audioUrl>')
    .option('--audio-type <audioType>')
    .option('--recording-id <recordingId>')
    .option('--voice-id <voiceId>')
    .option('--tts-body <ttsBody>')
    .option('--forwarding-number <forwardingNumber>')
    .option('--status-format <statusFormat>')
    .option('--byoc <byoc>')
    .option('--foreign-id <foreignId>')
    .option('--privacy <privacy>')
    .option('--phone-ivr-id <phoneIvrId>')
    .option('--pool-id <poolId>')
    .option('--postal-code <postalCode>')
    .option('--callback-url <callbackUrl>')
    .action(async (opts: any) => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);
        const payload = toSnakeCasePayload(opts);
        console.log(await client.sendRvm(payload));
    });

program
    .command('send-sms')
    .description('Send SMS')
    .requiredOption('--caller-id <callerId>')
    .requiredOption('--phone-number <phoneNumber>')
    .requiredOption('--pool-id <poolId>')
    .requiredOption('--sms-body <smsBody>')
    .requiredOption('--opt-in <optIn>', 'true or false', parseBoolean)
    .option('--foreign-id <foreignId>')
    .option('--callback-url <callbackUrl>')
    .action(async (opts: any) => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);
        const payload = toSnakeCasePayload(opts);
        console.log(await client.sendSms(payload));
    });


program
    .command('contact-list-create')
    .description('Create a contact list')
    .requiredOption('--name <name>')
    .action(async (opts: { name: any; }) => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);
        console.log(await client.createContactList({ list_name: opts.name }));
    });

program
    .command('contact-list-get')
    .description('Get contact list details')
    .requiredOption('--id <id>')
    .action(async (opts: { id: string; }) => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);
        console.log(await client.getContactList(opts.id));
    });

program
    .command('contact-list-rename')
    .description('Rename contact list')
    .requiredOption('--id <id>')
    .requiredOption('--name <name>')
    .action(async (opts: { id: string; name: any; }) => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);
        console.log(await client.renameContactList(opts.id, { list_name: opts.name }));
    });

program
    .command('contact-list-delete')
    .description('Delete contact list')
    .requiredOption('--id <id>')
    .action(async (opts: { id: string; }) => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);
        console.log(await client.deleteContactList(opts.id));
    });

program
    .command('contact-list-append')
    .description('Append contacts to a list')
    .requiredOption('--id <id>')
    .requiredOption('--fields <fields>', 'Comma-separated list of field names')
    .requiredOption('--values <values>', 'JSON array of arrays for contact values')
    .option('--region <region>', 'Optional JSON array of field types')
    .action(async (opts: any) => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);

        const payload: { fields: any; values: any; region?: any } = {
            fields: opts.fields.split(','),
            values: JSON.parse(opts.values)
        };

        if (opts.region) payload.region = JSON.parse(opts.region);

        console.log(await client.appendContactsToList(opts.id, payload));
    });

program
    .command('brands')
    .description('List brands')
    .action(async () => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);
        const payload: Record<string, any> = {};
        console.log(await client.listBrands(payload));
    });

program
    .command('recordings')
    .description('List recordings')
    .option('--api-allowed <apiAllowed>')
    .action(async (opts: { apiAllowed: string; }) => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);

        const payload: Record<string, any> = {};
        if (opts.apiAllowed !== undefined) payload['api_allowed'] = opts.apiAllowed === 'true';

        console.log(await client.listRecordings(payload));
    });

program
    .command('pools')
    .description('List number pools')
    .action(async () => {
        const cfg = getGlobalConfig();
        const client = new DropCowboy(cfg);
        console.log(await client.listPools());
    });

program.parseAsync().catch((err: Error) => {
    console.error(`Error: ${err.message}`);
    process.exitCode = 1;
});