import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
export async function openInHerdr(config, environmentId, threadId, options) {
  const identity = createHash('sha256').update(`${environmentId}\0${threadId}`).digest('hex').slice(0, 24);
  const { stdout } = await exec('hc', ['ls', '--json', '--label', `t3.environment=${environmentId}`, '--label', `t3.thread=${threadId}`]);
  const existing = JSON.parse(stdout).terminals.find(t => t.state === 'live');
  const cli = fileURLToPath(new URL('../bin/t3-herdr.js', import.meta.url));
  if (existing) {
    const record = JSON.parse((await exec('hc', ['get', existing.address, '--json'])).stdout);
    if (record.argv?.[1] !== cli || record.argv?.[2] !== 'view' || record.argv?.[3] !== threadId) {
      throw new Error(`Core terminal ${existing.address} retains this mirror identity but is not a running viewer. Close that pane before reopening; no process was killed.`);
    }
    return { address: existing.address, reused: true };
  }
  const args = ['run', '--bg', '--json', '--no-parent', '--no-notify', '--outlive-parent',
    '--name', `t3-${identity}`, '--label', `t3.environment=${environmentId}`, '--label', `t3.thread=${threadId}`,
    '--label', `herdr.space=${options.space ?? 't3-bridge'}`, '--label', `herdr.tab=${options.tab ?? `t3-${identity}`}`,
    '--', process.execPath, cli, 'view', threadId, '--environment', environmentId];
  if (config.tokenFile) args.push('--url', config.origin, '--token-file', config.tokenFile);
  else args.push('--base-dir', config.baseDir, '--t3-bin', config.t3);
  const result = await exec('hc', args);
  return { ...JSON.parse(result.stdout), reused: false };
}
