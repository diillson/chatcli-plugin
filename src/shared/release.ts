// ChatCLI's releases: which file fits a machine, how its checksum is listed,
// and how two versions compare.

export const CHATCLI_RELEASES = 'https://github.com/diillson/chatcli/releases';

/** Name of the release binary for a platform, or null when none is published. */
export function releaseAsset(platform: string, arch: string): string | null {
  if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64')) {
    return `chatcli-darwin-${arch === 'arm64' ? 'arm64' : 'amd64'}`;
  }
  if (platform === 'linux' && arch === 'x64') {
    return 'chatcli-linux-amd64';
  }
  // Windows on ARM runs x64 programs.
  if (platform === 'win32' && (arch === 'x64' || arch === 'arm64')) {
    return 'chatcli-windows-amd64.exe';
  }
  return null;
}

/** The SHA-256 a checksums.txt lists for a file, lowercase, or null. */
export function checksumFor(checksums: string, asset: string): string | null {
  for (const line of checksums.split(/\r?\n/)) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(\S+)\s*$/.exec(line);
    if (match && match[2] === asset) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

/** "v1.248.0" out of the address the "latest release" link redirects to. */
export function tagFromLocation(location: string): string | null {
  return /\/releases\/tag\/(v?\d+\.\d+\.\d+)(?:[/?#]|$)/.exec(location)?.[1] ?? null;
}

function parts(version: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** True when `latest` is a later release than `current`; false when either is not a release version. */
export function isNewer(latest: string, current: string): boolean {
  const a = parts(latest);
  const b = parts(current);
  if (!a || !b) {
    return false;
  }
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) {
      return a[i] > b[i];
    }
  }
  return false;
}
