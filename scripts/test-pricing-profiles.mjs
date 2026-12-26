import assert from 'node:assert/strict';
import {buildPricingRows, estimatePricing, pricingUsage} from '../web/src/presentation/pricing-quotes.mjs';
const base = {unitVerified:true, currency:'USD', unit:'百万 Token', input:2, output:8, cache:.2};
const tiers = [{minInputTokens:0,maxInputTokens:200000,input:2,output:8,cache:.2},{minInputTokens:200001,maxInputTokens:null,input:4,output:12,cache:.4}];
const normalize = price => buildPricingRows([{id:'s',slug:'s'}],{source:[{station:'s',rows:[{cells:['exact-model','group'],pricing:price}]}]})[0];
for (const mode of ['sub2api-token','rightcode-effective','auralink-route']) {
  const r=normalize({...base,billingMode:mode});assert.equal(r.verified,true);assert.equal(r.input,2);
  assert.equal(normalize({...base,billingMode:mode,dynamic:true}).verified,false);
}
for (const mode of ['tiered_expr','sub2api-token','rightcode-effective']) {
  const r=normalize({...base,billingMode:mode,tiers});assert.equal(r.verified,true);
  const usage=contextTokens=>pricingUsage({scenario:'custom',inputTokens:1000000,outputTokens:0,cacheHit:0,calls:1,contextTokens});
  assert.equal(estimatePricing(r,usage(200000)),2);assert.equal(estimatePricing(r,usage(200001)),4);
  for (const change of [{minInputTokens:200000},{minInputTokens:200002},{maxInputTokens:300000},{input:null},{cache:-1}]) {
    assert.equal(normalize({...base,billingMode:mode,tiers:[tiers[0],{...tiers[1],...change}]}).verified,false);
  }
  assert.equal(normalize({...base,billingMode:mode,tiers:[{...tiers[0],maxInputTokens:null}]}).verified,true);
}
for (const mode of ['catalog','credit-reference','official-reference','sub2api-variable','unknown']) assert.equal(normalize({...base,billingMode:mode}).verified,false);
console.log('Effective prices, exact context boundaries and excluded reference/dynamic prices passed.');
