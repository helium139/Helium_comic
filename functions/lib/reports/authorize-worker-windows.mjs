import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync} from 'node:fs';

function powershell(script, input = '') {
  const encoded = Buffer.from(script,'utf16le').toString('base64');
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',encoded],
    {input,encoding:'utf8',windowsHide:true});
  if (result.error || result.status !== 0) throw new Error('Windows browser or credential operation failed');
}

export function openOwnerBrowser(url, owner) {
  url.searchParams.set('login_hint',owner);
  const target = url.toString().replaceAll("'","''");
  powershell("Start-Process '" + target + "'");
}

export function saveWorkerOAuth(value) {
  const dir = mkdtempSync(join(tmpdir(),'helium-worker-report-oauth-'));
  const path = join(dir,'credential.dpapi');
  const target = path.replaceAll("'","''");
  powershell("$ErrorActionPreference='Stop'; $raw=[Console]::In.ReadToEnd(); " +
    "$secure=ConvertTo-SecureString -String $raw -AsPlainText -Force; " +
    "[IO.File]::WriteAllText('" + target + "',(ConvertFrom-SecureString -SecureString $secure))",JSON.stringify(value));
}
