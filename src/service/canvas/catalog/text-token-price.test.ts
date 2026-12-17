import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canvasFlowRunStateSchema } from '@/model/canvas';
import { mulUsd } from '@/service/billing/usd';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { TEXT_STATIC_MODELS } from '@/service/canvas/catalog/text-models';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import {
  CANVAS_TEXT_PRICE_MARKUP, canvasTextProviderRates, canvasTextUserRates,
  formatTextTokenRate, textTokenCostUsd,
} from '@/service/canvas/catalog/text-token-price';

const intro = new Date('2026-11-27T09:00:00Z');
const argonCutover = new Date('2026-12-01T00:00:00Z');
const flashCutover = new Date('2027-01-01T00:00:00Z');

// Independent supplier fixtures protect against accidental edits to the catalog.
const supplier: Record<string, [number, number]> = {
  'gemini-4-carbon': [2, 10], 'gemini-4-argon': [2, 10],
  'gemini-4-neon': [3, 15], 'gemini-4-hydrogen': [1.5, 7.5],
  'gemini-3.6-flash': [0.75, 3.75], 'gemini-3.8-flash': [0.75, 3.75],
  'gemini-3.5-flash-lite': [0.3, 2.5], 'gemini-3.1-flash-lite': [0.25, 1.5],
  'gemini-3-flash-preview': [0.5, 3],
  'claude-opus-5': [1.75, 8.75], 'claude-opus-5-5': [1.4, 7], 'claude-opus-4-8': [1.75, 8.75],
  'claude-fable-5': [3.5, 17.5], 'claude-fable-5-1': [3.5, 17.5], 'claude-fable-5-2': [2.8, 14],
  'claude-sonnet-5': [0.7, 3.5], 'claude-sonnet-5-5': [0.7, 3.5], 'claude-haiku-5-5': [0.035, 0.175],
  'gpt-6-astra': [2.3, 11.5], 'gpt-6.2-astra': [2, 10], 'gpt-6.3-astra': [2, 10],
  'gpt-6.2-sol': [0.5, 2.5], 'gpt-6-sol': [0.46, 2.3], 'gpt-6.1-sol': [0.46, 2.3],
  'gpt-6.1-terra': [0.23, 1.15], 'gpt-5.5': [1.15, 6.9], 'gpt-5.6-terra': [0.46, 2.76],
  'gpt-5.6-sol': [0.92, 4.6],
};

describe('canvas text token prices', () => {
  it('marks up both tiers exactly once for every listed text model', () => {
    assert.equal(CANVAS_TEXT_PRICE_MARKUP, 1.8);
    assert.equal(TEXT_STATIC_MODELS.length, Object.keys(supplier).length);
    for (const spec of TEXT_STATIC_MODELS) {
      const [input, output] = supplier[spec.providerModelId]!;
      const gpt = spec.providerModelId.startsWith('gpt-6');
      const haiku = spec.providerModelId === 'claude-haiku-5-5';
      for (const markup of [1, 1.8]) {
        const rates = markup === 1 ? canvasTextProviderRates(spec.providerModelId, intro) : canvasTextUserRates(spec.id, intro);
        assert.equal(rates.inputUsdPerMillion, mulUsd(input, markup), spec.id);
        assert.equal(rates.outputUsdPerMillion, mulUsd(output, markup), spec.id);
        assert.deepEqual(rates.longContext, gpt || haiku ? {
          aboveInputTokens: gpt ? 272_000 : 100_000,
          inputUsdPerMillion: mulUsd(input * (gpt ? 2 : 5), markup),
          outputUsdPerMillion: mulUsd(output * (gpt ? 1.5 : 5), markup),
        } : undefined, spec.id);
      }
      assert.equal(estimateCanvasModelCostUsd(spec), 0);
    }
    assert.throws(() => canvasTextUserRates('gemini-2.5-pro', intro), /token 價錢/);
  });

  it('preserves the exact Gemini UTC cutovers', () => {
    for (const id of ['gemini-4-argon', 'gemini-4-carbon']) {
      assert.deepEqual(canvasTextUserRates(id, new Date(+argonCutover - 1)), { inputUsdPerMillion: 3.6, outputUsdPerMillion: 18 });
      assert.deepEqual(canvasTextUserRates(id, argonCutover), { inputUsdPerMillion: 7.2, outputUsdPerMillion: 36 });
    }
    for (const id of ['gemini-3.6-flash', 'gemini-3.8-flash']) {
      assert.deepEqual(canvasTextUserRates(id, new Date(+flashCutover - 1)), { inputUsdPerMillion: 1.35, outputUsdPerMillion: 6.75 });
      assert.deepEqual(canvasTextUserRates(id, flashCutover), { inputUsdPerMillion: 2.7, outputUsdPerMillion: 13.5 });
    }
  });

  it('rounds each side to $0.0001 and ignores invalid counts', () => {
    const flash = canvasTextUserRates('gemini-3.8-flash', intro);
    assert.equal(textTokenCostUsd(flash, { inputTokens: 100_000, outputTokens: 8_000 }), 0.189);
    assert.equal(textTokenCostUsd(flash, { inputTokens: 37, outputTokens: 7 }), 0);
    assert.equal(textTokenCostUsd(flash, { inputTokens: 38, outputTokens: 0 }), 0.0001);
    assert.equal(textTokenCostUsd(flash, { inputTokens: -5, outputTokens: Number.NaN }), 0);
    assert.equal(formatTextTokenRate(flash, true), '$1.35/百萬輸入 · $6.75/百萬輸出');
  });

  it('uses measured input alone to reprice the entire request above the threshold', () => {
    const spec = findCanvasModel('argolink:gpt-6.3-astra')!;
    assert.equal(estimateCanvasModelCostUsd(spec, { inputTokens: 272_000, outputTokens: 1_000 }), 0.9972);
    assert.equal(estimateCanvasModelCostUsd(spec, { inputTokens: 272_001, outputTokens: 1_000 }), 1.9854);
    const haiku = canvasTextUserRates('argolink:claude-haiku-5-5');
    assert.equal(textTokenCostUsd(haiku, { inputTokens: 100_000, outputTokens: 10_000 }), 0.0095);
    assert.equal(textTokenCostUsd(haiku, { inputTokens: 100_001, outputTokens: 10_000 }), 0.0473);
    assert.match(formatTextTokenRate(haiku, true), /輸入超過 100K tokens 時整筆按 \$0.315\/百萬輸入 · \$1.575\/百萬輸出/);
  });

  it('preserves both tiers through approval serialization and respects old flat approvals', () => {
    const rates = canvasTextUserRates('gpt-6.3-astra');
    const run = canvasFlowRunStateSchema.parse({
      flowRunId: 'flow', status: 'running', currentWave: 1, totalWaves: 1, waveIndex: 0,
      waves: [['writer']], activeWaveJobIds: [], failedNodeIds: [], startedAt: intro, updatedAt: intro,
      assistantApproval: { settings: 's', costs: { writer: null }, tokenRates: { writer: rates } },
    });
    assert.equal(JSON.stringify(run.assistantApproval?.tokenRates?.writer), JSON.stringify(rates));
    assert.equal(textTokenCostUsd({ inputUsdPerMillion: 3, outputUsdPerMillion: 15 }, { inputTokens: 300_000, outputTokens: 1_000 }), 0.915);
  });
});
