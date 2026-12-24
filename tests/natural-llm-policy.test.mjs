import test from'node:test';import assert from'node:assert/strict';import{evaluate,FIXTURES}from'./natural-llm-policy.mjs';
const f=FIXTURES[1],warm='నీ కష్టానికి ఫలితం వచ్చింది, చాలా సంతోషంగా ఉంది.';
test('accept grounded specific warmth even beyond seven words',()=>assert.equal(evaluate(warm,'stop',f).passed,true));
test('generic, unsupported, truncated and thinking responses reject',()=>{assert.equal(evaluate('బాగుంది.','stop',f).passed,false);assert.equal(evaluate('నీ పని ఖచ్చితంగా జరుగుతుంది.','stop',f).passed,false);assert.equal(evaluate('నీ కష్టానికి ఫలితం వచ్చింది','length',f).passed,false);assert.equal(evaluate(warm,'stop',f,true).passed,false)});
test('concision is independent of conversational quality',()=>{assert.equal(evaluate('నీ కష్టానికి ఫలితం వచ్చింది, చాలా చాలా సంతోషంగా ఉంది.','stop',f).passed,true);assert.equal(evaluate('నీ కష్టానికి ఫలితం వచ్చింది, చాలా చాలా సంతోషంగా ఉంది.','stop',f).concise,false)});
