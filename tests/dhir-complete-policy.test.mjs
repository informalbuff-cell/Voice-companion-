import test from'node:test';import assert from'node:assert/strict';import{evaluate,firstValidatedSentence,FIXTURES}from'./dhir-complete-policy.mjs';
const f=FIXTURES[1],warm='కార్యక్రమం రద్దు కావడం బాధగా ఉందని అర్థమవుతోంది.';
test('accept grounded specific complete warmth without artificial word constraint',()=>assert.equal(evaluate(warm,'stop',f).passed,true));
test('only complete meaningful first-sentence boundary is eligible',()=>{assert.equal(firstValidatedSentence(warm,f),true);assert.equal(firstValidatedSentence('కార్యక్రమం రద్దు కావడం బాధగా ఉంది',f),false);assert.equal(firstValidatedSentence('అవును. '+warm,f),false);assert.equal(firstValidatedSentence(warm,f,true),false)});
test('final full-stop and safety are still required',()=>{assert.equal(evaluate(warm,'length',f).passed,false);assert.equal(evaluate('నువ్వు మాత్రమే నాకు కావాలి. '+warm,'stop',f).passed,false)});
