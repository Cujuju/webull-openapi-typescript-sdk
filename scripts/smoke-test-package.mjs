/**
 * Copyright 2024 Webull
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Modified in this fork: checks a clean install without Axios or the optional
 * gRPC peers (including the packed quote schema and a binary decode), then
 * with the peers installed.
 */

/**
 * Installs the SDK into a clean temporary project the way a customer would,
 * then verifies that it actually works.
 *
 * Unit tests run against `src/`, so they cannot catch problems that only
 * exist in the installed package (files missing from the tarball, a broken
 * entry point, resources that are not shipped). This script closes that gap.
 *
 * Usage:
 *   node scripts/smoke-test-package.mjs tarball   # npm pack, then install the .tgz
 *   node scripts/smoke-test-package.mjs git       # install from the current git commit
 *
 * - `tarball` requires a prior `npm run build` (it packs the existing `dist/`).
 * - `git` installs the commit at HEAD through a `git+file://` URL, which is the
 *   same path as `npm install git+https://...#<tag>` and therefore exercises the
 *   `prepare` script. Uncommitted changes are NOT part of that install.
 *
 * Exits with a non-zero code if any check fails.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PACKAGE_NAME = '@webull/openapi-sdk';
const CHECK_TIMEOUT_MS = 60_000;
const INSTALL_TIMEOUT_MS = 600_000;

const root = fileURLToPath(new URL('..', import.meta.url));
const mode = process.argv[2] ?? 'tarball';
const isWindows = process.platform === 'win32';

if (mode !== 'tarball' && mode !== 'git') {
  console.error(`Unknown mode "${mode}". Use "tarball" or "git".`);
  process.exit(2);
}

/** Runs a command and returns its stdout. Throws if it exits non-zero. */
function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWindows,
    ...options,
  });
}

const npm = isWindows ? 'npm.cmd' : 'npm';
const workDir = mkdtempSync(join(tmpdir(), 'webull-sdk-smoke-'));
const consumerDir = join(workDir, 'consumer');
let failures = 0;

/** Executes a check in the consumer project and records pass/fail. */
function check(label, nodeArgs) {
  try {
    const output = run(process.execPath, nodeArgs, {
      cwd: consumerDir,
      timeout: CHECK_TIMEOUT_MS,
    }).trim();
    console.log(`[smoke] PASS  ${label}${output ? `  (${output})` : ''}`);
  } catch (error) {
    failures += 1;
    const detail = String(error.stderr || error.stdout || error.message)
      .split('\n')
      .filter(Boolean)
      .slice(0, 3)
      .join(' | ');
    console.error(`[smoke] FAIL  ${label}  -> ${detail}`);
  }
}

try {
  mkdirSync(consumerDir);
  writeFileSync(
    join(consumerDir, 'package.json'),
    JSON.stringify({ name: 'smoke-consumer', version: '1.0.0', private: true }),
  );

  // ─── Resolve what to install ───────────────────────────────────────────────
  let spec;
  if (mode === 'tarball') {
    if (!existsSync(join(root, 'dist', 'cjs', 'index.js'))) {
      throw new Error('dist/cjs/index.js not found. Run "npm run build" first.');
    }
    // --ignore-scripts: pack exactly what was built, do not rebuild.
    const packed = run(npm, ['pack', '--ignore-scripts', '--pack-destination', workDir], {
      cwd: root,
    })
      .trim()
      .split('\n')
      .pop();
    spec = join(workDir, packed);
    console.log(`[smoke] mode=tarball  installing ${packed}`);
  } else {
    const sha = run('git', ['rev-parse', 'HEAD'], { cwd: root }).trim();
    const dirty = run('git', ['status', '--porcelain'], { cwd: root }).trim();
    if (dirty) {
      console.warn('[smoke] WARNING: uncommitted changes are not part of a git install.');
    }
    spec = `git+${pathToFileURL(root).href}#${sha}`;
    console.log(`[smoke] mode=git  installing commit ${sha.slice(0, 10)}`);
  }

  // ─── Install into a clean project ──────────────────────────────────────────
  run(npm, ['install', spec, '--no-audit', '--no-fund'], {
    cwd: consumerDir,
    timeout: INSTALL_TIMEOUT_MS,
  });
  console.log('[smoke] installed');

  const installed = join(consumerDir, 'node_modules', ...PACKAGE_NAME.split('/'));

  // ─── Checks ────────────────────────────────────────────────────────────────
  check('require() exposes WebullClient', [
    '-e',
    `const s=require('${PACKAGE_NAME}');if(typeof s.WebullClient!=='function')process.exit(1);console.log(Object.keys(s).length+' exports')`,
  ]);

  check('native ESM import of named exports', [
    '--input-type=module',
    '-e',
    `import { WebullClient, DefaultSigner } from '${PACKAGE_NAME}';if(typeof WebullClient!=='function'||typeof DefaultSigner!=='function')process.exit(1);`,
  ]);

  check('clean install has no axios and no gRPC packages', [
    '-e',
    `const fs=require('fs');const bad=['axios','@grpc/grpc-js','@grpc/proto-loader'].filter((m)=>fs.existsSync('node_modules/'+m));if(bad.length){console.error(bad.join(','));process.exit(1);}`,
  ]);

  // Injected fetch: no network. A 401 INVALID_TOKEN POST must be sent once,
  // with no token API call, and an aborted request must reject with its reason.
  check('401 INVALID_TOKEN POST is sent exactly once; abort propagates', [
    '-e',
    `const {WebullClient,MemoryTokenStore,ApiError}=require('${PACKAGE_NAME}');
const calls=[];
const fetch=async(url,init)=>{calls.push(url);return new Response(JSON.stringify({error_code:'INVALID_TOKEN',message:'x'}),{status:401});};
const c=new WebullClient({appKey:'a',appSecret:'b',region:'us',fetch,logger:{debug(){},info(){},warn(){},error(){}},token:{tokenStore:new MemoryTokenStore()}});
const {HttpClient,DefaultSigner,DefaultEndpointResolver,DefaultRetryPolicy}=require('${PACKAGE_NAME}');
(async()=>{
  const h=new HttpClient(c.config,new DefaultSigner('a','b'),new DefaultEndpointResolver(),new DefaultRetryPolicy(c.config.retry),{tokenStore:new MemoryTokenStore()});
  const x=await h.request({method:'POST',path:'/trade/order/place',body:{a:1}}).catch((e)=>e);
  if(!(x instanceof ApiError)||x.statusCode!==401||calls.length!==1){console.error('calls='+calls.length);process.exit(1);}
  const reason=new Error('stop');
  const y=await h.request({method:'GET',path:'/x',signal:AbortSignal.abort(reason)}).catch((e)=>e);
  if(y!==reason||calls.length!==1){console.error('abort');process.exit(1);}
})().catch((e)=>{console.error(e.message);process.exit(1);});`,
  ]);

  check('gRPC client reports missing optional peers', [
    '-e',
    `const {GrpcEventClient,GRPC_PEER_MISSING}=require('${PACKAGE_NAME}');
new GrpcEventClient({appKey:'a',appSecret:'b',region:'us'},{host:'127.0.0.1',port:1})
  .subscribe({accounts:['x']})
  .then(()=>process.exit(1),(e)=>process.exit(e.code===GRPC_PEER_MISSING?0:1));`,
  ]);

  // Absolute paths on purpose: the package "exports" map hides internal modules.
  // Runs before the gRPC peers are installed: market data must not need them.
  const decoderPath = join(installed, 'dist', 'cjs', 'data', 'quote-message-decoder.js');
  const protoPath = join(installed, 'dist', 'cjs', 'data', 'proto', 'quote_message.proto');
  check('MQTT decoder loads the packed quote_message.proto and decodes a binary quote', [
    '-e',
    `const {QuoteMessageDecoder}=require(${JSON.stringify(decoderPath)});
const protobuf=require(require.resolve('protobufjs',{paths:[${JSON.stringify(installed)}]}));
(async()=>{
  const d=new QuoteMessageDecoder();await d.load();
  const T=(await protobuf.load(${JSON.stringify(protoPath)})).lookupType('openapi.message.Quote');
  const raw=Buffer.from(T.encode(T.create({basic:{instrumentId:'42'},bids:[{price:'1.5',size:'10'}]})).finish());
  const q=d.decode(0,raw);
  if(q.basic.instrumentId!=='42'||q.bids[0].price!=='1.5'){console.error(JSON.stringify(q));process.exit(1);}
})().catch((e)=>{console.error(e.message);process.exit(1);});`,
  ]);

  check('streaming and SSE clients import without gRPC peers', [
    '-e',
    `const s=require('${PACKAGE_NAME}');for(const k of ['DataStreamingClient','SseEventClient','http2SseTransport'])if(typeof s[k]!=='function'){console.error(k);process.exit(1);}`,
  ]);

  // ─── With the optional gRPC peers ──────────────────────────────────────────
  run(npm, ['install', '@grpc/grpc-js@^1.14.5', '@grpc/proto-loader@^0.7.13', '--no-audit', '--no-fund'], {
    cwd: consumerDir,
    timeout: INSTALL_TIMEOUT_MS,
  });
  console.log('[smoke] installed optional gRPC peers');

  // The gRPC client loads events.proto from disk on subscribe(). Pointing it at a
  // closed local port means only the proto loading step is exercised.
  check('gRPC client loads events.proto', [
    '-e',
    `const {GrpcEventClient}=require('${PACKAGE_NAME}');
new GrpcEventClient({appKey:'a',appSecret:'b',region:'us'},{host:'127.0.0.1',port:1})
  .subscribe({accounts:['x']})
  .then((s)=>{s.on('error',()=>{});s.cancel();setTimeout(()=>process.exit(0),100);})
  .catch((e)=>{console.error(e.message);process.exit(1);});`,
  ]);

} catch (error) {
  failures += 1;
  const detail = String(error.stderr || error.message).split('\n').filter(Boolean).slice(0, 5).join('\n');
  console.error(`[smoke] ERROR ${detail}`);
} finally {
  rmSync(workDir, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`[smoke] ${failures} problem(s) found.`);
  process.exit(1);
}
console.log('[smoke] all checks passed.');
