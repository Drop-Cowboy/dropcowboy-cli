import fs from 'fs';
import os from 'os';
import path from 'path';

const CONFIG_MODE = 0o600;
const IS_POSIX = process.platform !== 'win32';

export function getConfigPath(): string {
    return path.join(os.homedir(), '.dropcowboyrc');
}

// A symlinked config (e.g. from a dotfile manager) is updated at its target, not replaced.
function resolveConfigTarget(configPath: string): string {
    try {
        return fs.realpathSync(configPath);
    } catch (err) {
        return configPath;
    }
}

export function setGlobalConfig(teamId: string, secret: string, baseUrl?: string) {
    const configPath = resolveConfigTarget(getConfigPath());
    const payload: any = { teamId, secret };

    if (baseUrl) payload.baseUrl = baseUrl;

    // The secret must never sit in a file with looser permissions, whatever the
    // old file's mode or the umask, so write a private temp file and rename it.
    // 'wx' refuses to follow a symlink planted at the temp path.
    const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
    try {
        fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf-8', mode: CONFIG_MODE, flag: 'wx' });
        // The mode passed at creation is still filtered by the umask and a default ACL.
        if (IS_POSIX) fs.chmodSync(tmpPath, CONFIG_MODE);
        fs.renameSync(tmpPath, configPath);
    } catch (err) {
        try { fs.unlinkSync(tmpPath); } catch (ignored) { /* already gone */ }
        throw err;
    }
}

export function getGlobalConfig(): { teamId?: string; secret?: string; baseUrl?: string } {
    const configPath = getConfigPath();
    try {
        if (!fs.existsSync(configPath)) return {};

        restrictConfigMode(configPath);

        return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch (err) {
        return {};
    }
}

// A config readable by group or others exposes the team secret; tighten it.
function restrictConfigMode(configPath: string) {
    if (!IS_POSIX) return;
    try {
        const stat = fs.statSync(configPath);
        if (!stat.isFile() || stat.uid !== process.getuid?.()) return;
        if ((stat.mode & 0o077) !== 0) fs.chmodSync(configPath, CONFIG_MODE);
    } catch (err) {
        // Reading the config must not fail because its mode could not be changed.
    }
}
