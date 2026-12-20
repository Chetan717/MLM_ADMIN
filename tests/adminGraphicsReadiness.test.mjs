import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareGraphic,availableGraphics,publicImage} from '../src/Pages/Templates/Forms/graphicReadiness.js';
const https="https://cdn.example.com/design.webp";
const row={url:https,qualityId:"test",active:"true"};
const design={Active:true,Launched:true,MainType:"General",SelectType:"Good_Morning",Showcase_url:https,GraphicsLink:[row]};
test("General design can announce, skips hidden rows and retains graphic keys",()=>{
 const result=availableGraphics({...design,GraphicsLink:[{...row,active:"false"},{...row,active:false},row]});
 assert.equal(result.block,"");assert.deepEqual(result.choices,[row]);
});
test("Showcase only requires explicit background selection",()=>{
 const empty={url:"",active:"true",qualityId:"existing"};
 assert.equal(prepareGraphic(empty,https).url,"");
 assert.match(availableGraphics({...design,GraphicsLink:[empty]}).block,/background/);
 assert.equal(availableGraphics({...design,GraphicsLink:[{...empty,url:https}]}).block,"");
});
test("Video without a preview saves the public showcase as suggestion on the same row",()=>{
 const source={backgroundVideoUrl:"  https://cdn.example.com/video.mp4 ",qualityId:"fixed",url:"  "};
 const saved=prepareGraphic(source,https);
 assert.equal(source.suggestionImage,undefined);
 assert.equal(saved.suggestionImage,https);assert.equal(saved.qualityId,"fixed");
 assert.equal(saved.backgroundVideoUrl,source.backgroundVideoUrl.trim());
 assert.equal(availableGraphics({...design,GraphicsLink:[saved]}).block,"");
 assert.equal(prepareGraphic({...source,suggestionImage:https},'https://example.com/other').suggestionImage,https);
});
test("MLM company, visibility, and selected type are required",()=>{
 for(const patch of [{Active:false},{Launched:false},{SelectType:""},{MainType:"MLM"},{GraphicsLink:[]}]) assert.ok(availableGraphics({...design,...patch}).block);
 assert.equal(availableGraphics({...design,MainType:"MLM",Company:"abc"}).block,"");
});
test("Invalid previews never enable a channel by falling through to the unrelated showcase",()=>{
 for(const bad of ["http://cdn.example.com","https://127.0.0.1/img","data:image/png,abc","https://user@cdn.example.com/design","blob:a","https://internal.local/a"]){
  assert.equal(publicImage(bad),"");
  assert.ok(availableGraphics({...design,GraphicsLink:[{...row,suggestionImage:bad}]}).block);
 }
});
