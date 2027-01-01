import { test } from "node:test";
import assert from "node:assert/strict";
import { sourceQueue, correctionBody } from "../lib/source-review.ts";
import { sourceReply } from "../lib/reply-guide.ts";
const original = {topic:"passenger",revision:1,station:"Tanda"};
const current = {...original,revision:2};
const item = {id:1,state:"Shared",station:"Tanda",sourceRef:{topic:"passenger",revision:1}};
test("source reviews follow a stable topic once per shared item, not another route or a refresh", () => {
  const desk = {items:[item,{...item,id:2,state:"Draft"},{...item,id:3,comment_blocked:true}],
    log:[original,{...current,topic:"freight"}]};
  assert.equal(sourceQueue(desk).length,0);
  desk.log.push(current,current);
  assert.deepEqual(sourceQueue(desk),[{item,before:original,current}]);
  desk.sourceDecisions=[{item:1,topic:current.topic,revision:2,correction:5}];
  assert.equal(sourceQueue(desk).length,0);
  desk.log.push({...current,revision:3});
  assert.equal(sourceQueue(desk).length,1);
  desk.log.push({...current,revision:4,tracker:{operation:"Archive"}});
  assert.equal(sourceQueue(desk).length,0);
});
test("a survey cannot establish approval or a service start date", () => {
  const entry = {match:true,survey:true,checked:true,type:"RTI reply",date:"2026-12-21"};
  for(const body of [sourceReply(entry,"Passenger service","2027-01-01"),correctionBody("Survey")]) {
    assert.match(body,/सर्वे/);
    assert.match(body,/तारीख की पुष्टि नहीं होती/);
    assert.doesNotMatch(body,/2026|2027|https:/);
  }
});
