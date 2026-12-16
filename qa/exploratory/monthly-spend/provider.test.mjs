import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {createOpenAI} from '@ai-sdk/openai';
import {createOpenAICompatible} from '@ai-sdk/openai-compatible';
import {generateText, streamText, jsonSchema, Output} from 'ai';
import {modelStep, localGateway} from './model-step.mjs';

test('local budget fixture meters model steps independently of the setup probe', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'monthly-provider-'));
  const port = join(cwd, 'port');
  const child = spawn('node', [fileURLToPath(new URL('./provider.mjs', import.meta.url)), port], {cwd});
  try {
    for (let i=0; i<100 && !existsSync(port) && child.exitCode === null; i++) await sleep(50);
    const gateway = localGateway(readFileSync(port, 'utf8'));
    const baseURL = gateway.base_url;
    assert.equal(new URL(baseURL).hostname, '127.0.0.1');
    for (const bad of ['0','65536','80/path','80@remote.example.test']) assert.throws(() => localGateway(bad));
    const calls = () => readFileSync(join(cwd, 'model-calls'), 'utf8');
    const provider = createOpenAI({baseURL, apiKey: 'synthetic-offline'});
    const compatible = createOpenAICompatible({name: 'qa', baseURL, apiKey: gateway.api_key,
      includeUsage: true, supportsStructuredOutputs: true}).languageModel(gateway.verify_model);
    const streamed = streamText({model: compatible, prompt: 'Reply with OK.', maxOutputTokens: 16, maxRetries: 0});
    assert.equal(await streamed.text, 'OK');
    assert.equal((await streamed.totalUsage).outputTokens, 0);
    assert.equal(calls(), '');
    let n=0;
    for (const model of [provider.responses('gpt-4.1-mini'), compatible]) {
      const before = calls();
      const probe = await generateText({model, prompt:'Reply with OK.', maxOutputTokens:16, maxRetries:0});
      assert.equal(probe.text, 'OK');
      assert.equal(calls(), before);
      const measured = await generateText({
        model, messages: [{role: 'user', content: modelStep.prompt}],
        output: Output.object({schema: jsonSchema(modelStep.output_schema)}),
        maxRetries: 0,
      });
      assert.equal(measured.usage.outputTokens, 1000000);
      assert.equal(measured.output.summary, 'synthetic priced result');
      assert.equal(calls(), before + (++n) + '\n');
    }
    const model = provider.responses('gpt-4.1-mini');
    await assert.rejects(generateText({model, prompt: 'unexpected', maxRetries:0}));
    assert.equal(calls(), '1\n2\n');
    assert.equal(readFileSync(join(cwd, 'provider-events'), 'utf8'),
      'stream\nprobe\nresponses\nprobe\nchat\nmissing_marker\ninvalid\n');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    rmSync(cwd, {recursive:true, force:true});
  }
});

test('timeout summary keeps only known observations', async () => {
  const {timeoutSummary} = await import('./observation.mjs');
  const message = timeoutSummary({status:'failed',error:{code:'private diagnostic'}},
    [{key:'ask',status:'failed',code:'model_provider_error'}, {key:'private name',status:'private value'}],
    ['probe','different_model','private message']);
  assert.equal(message, 'execution=failed error=other\nstep=ask status=failed error=model_provider_error\nstep=other status=other error=none\nprovider=probe,different_model,other');
});
