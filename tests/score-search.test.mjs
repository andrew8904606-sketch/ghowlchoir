import test from 'node:test';
import assert from 'node:assert/strict';
import {createScoreWebSearch,supportedLyricBlocks,scoreSourceUrl} from '../apps/workspace/lib/score-web-search.mjs';
import {createDocumentModel} from '../apps/workspace/lib/document-model.mjs';
import {generateScoreMetadata} from '../apps/workspace/lib/score-generator.mjs';
import {fixtureScoreIdentity,fixtureScoreLyrics} from './helpers/document-model.mjs';
const url='https://example.test/lyrics';

test('source retrieval sends the exact query and server credential, bounds retained page text',async()=>{
  let request;
  const web=createScoreWebSearch({env:{TAVILY_API_KEY:'private-test-key'},fetchImpl:async(target,options)=>{
    assert.equal(target,'https://api.tavily.com/search');request=options;
    return Response.json({results:[{url,title:'原文页面',raw_content:'原'.repeat(15000),content:'snippet'},{url:'javascript:alert(1)',content:'bad'}]});
  }});
  const pages=await web.search({query:'"원문" 작곡 가사'});
  assert.equal(JSON.parse(request.body).query,'"원문" 작곡 가사');
  assert.equal(request.headers.Authorization,'Bearer private-test-key');
  assert.equal(request.headers['X-Tavily-Access-Mode'],undefined);
  assert.equal(pages.length,1);assert.equal(pages[0].content.length,14000);assert.equal(pages[0].truncated,true);
});
test('keyless test mode is explicit in provider headers and quota errors are safe',async()=>{
  const web=createScoreWebSearch({env:{},fetchImpl:async(_,options)=>{
    assert.equal(options.headers['X-Tavily-Access-Mode'],'keyless');
    return new Response('private-provider-detail',{status:429});
  }});
  await assert.rejects(web.search({query:'曲名'}),{code:'SCORE_SEARCH_RATE_LIMIT'});
  assert.equal(scoreSourceUrl('https://user:secret@example.test'),null);
});
test('lyric grounding removes invented lines but retains valid surrounding text and punctuation variants',()=>{
  const result=supportedLyricBlocks([{text:'原文第一行！\n凭空补写的一行\n原文 第二行',source_urls:[url]},
    {text:'原文第一行',source_urls:['https://invented.test']}],[{url,content:'原文第一行。原文第二行。'}]);
  assert.equal(result.blocks.length,2);assert.equal(result.rejected,2);
  assert.equal(result.blocks.map(b=>b.text).join('\n'),'原文第一行！\n原文 第二行');
});
test('source-first adapter uses retrieved bodies, never provider web rewriting or remembered lyrics',async()=>{
  const model=createDocumentModel({env:{DASHSCOPE_API_KEY:'private',TAVILY_API_KEY:'private'},fetchImpl:async(target,options)=>{
    if(target==='https://api.tavily.com/search')return Response.json({results:[{url,title:'原文页面',raw_content:'可验证的一行'}]});
    assert(target.includes('/chat/completions'));
    const payload=JSON.parse(options.body);assert(payload.messages.some(m=>m.content.includes('可验证的一行')));
    return Response.json({choices:[{message:{content:JSON.stringify({composer:'',lyricist:'',lyrics_status:'found',lyric_blocks:[{text:'可验证的一行\n模型记忆补写',source_urls:[url]}],issues:[],missing:'',evidence_urls:[]})},finish_reason:'stop'}]});
  }});
  const response=await model.retrieve({query:'曲名',messages:[{role:'user',content:'原文'}],maxTokens:1000});
  const result=JSON.parse(response.message.content);
  assert.equal(result.lyric_blocks[0].text,'可验证的一行');assert.equal(result.lyrics_status,'partial');
  assert.equal(response.sources[0].url,url);assert(!JSON.stringify(response).includes('模型记忆补写'));
});
test('identity recovery changes query, verifies the candidate, then uses native title without Chinese filename',async()=>{
  const queries=[];
  const value=await generateScoreMetadata({filename:'你看【松下耕】.pdf',model:{
    planScoreQuery:async()=>['ほらね、 松下耕 合唱'],
    async retrieve({query,messages}){queries.push(query);
      if(queries.length===1)return fixtureScoreIdentity({matched:false,evidence_urls:[],candidates:[]});
      if(queries.length===2)return fixtureScoreIdentity();
      assert(!messages[1].content.includes('你看'));return fixtureScoreLyrics();
    }
  }});
  assert.equal(queries.length,3);assert.match(queries[0],/你看/);assert.match(queries[1],/ほらね/);
  assert.equal(value.scoreSearchResult.status,'lyrics');assert(value.scoreSearchResult.sources.some(s=>s.kind==='lyrics'));
});
test('a real evidence URL is required for lyric blocks and a second query may recover partial results',async()=>{
  let calls=0;
  const value=await generateScoreMetadata({filename:'中文译名.pdf',scoreSearch:{originalTitle:'원문',authorHint:'작곡',confirmed:true},model:{async retrieve(){
    calls++;return calls===1?fixtureScoreLyrics({lyrics_status:'partial',lyric_blocks:[{text:'已找到的一行',source_urls:['https://invented.test']}],missing:'第一轮尚缺正文'}):fixtureScoreLyrics();
  }}});
  assert.equal(calls,2);assert.equal(value.scoreSearchResult.status,'lyrics');assert(!value.reading_issues.includes('第一轮尚缺正文'));
  assert(!value.summary.includes('已找到的一行'));
});
test('partial searches pass known text into recovery and compact repeated lyric lines',async()=>{
  let calls=0;
  const value=await generateScoreMetadata({filename:'原曲.pdf',scoreSearch:{originalTitle:'原曲',authorHint:'',confirmed:true},model:{async retrieve({messages}){
    calls++;if(calls===2)assert(messages[1].content.includes('原文首段'));
    return fixtureScoreLyrics({lyrics_status:calls===1?'partial':'found',lyric_blocks:[{text:calls===1?'原文首段':'原文首段\n新的后半段',source_urls:['https://publisher.example.test/horane-lyrics']}]});
  }}});
  assert.equal(value.summary.match(/原文首段/g).length,1);assert(value.summary.includes('新的后半段'));
});
test('a total search outage is an error rather than a misleading unknown-song result',async()=>{
  let calls=0;
  await assert.rejects(generateScoreMetadata({filename:'曲名.pdf',model:{async retrieve(){calls++;throw Object.assign(new Error('private provider body'),{code:'SCORE_SEARCH_UNAVAILABLE'});}}}),{code:'SCORE_SEARCH_UNAVAILABLE'});
  assert.equal(calls,2);
});
test('an unsupported title can guide the next query but cannot become a confirmed fact or candidate',async()=>{
  const model=createDocumentModel({env:{DASHSCOPE_API_KEY:'private'},fetchImpl:async target=>{
    if(target==='https://api.tavily.com/search')return Response.json({results:[{url,title:'作曲家介绍',raw_content:'作曲家甲，作品介绍尚缺。'}]});
    return Response.json({choices:[{message:{content:JSON.stringify({matched:true,original_title:'未经证实的原名',language:'ko',composer:'原文作者',lyricist:'错误诗人',evidence_urls:[url],issues:[],candidates:[{original_title:'另一假设',evidence_urls:[url]}]})},finish_reason:'stop'}]});
  }});
  const response=await model.retrieve({query:'中文译名',messages:[],maxTokens:1000});
  const result=JSON.parse(response.message.content);
  assert.equal(result.matched,false);assert.equal(result.original_title,'');assert.equal(result.composer,'');assert.equal(result.lyricist,'');
  assert.equal(result.candidates.length,0);assert.deepEqual(result.evidence_urls,[]);assert.match(result.query_hint,/未经证实的原名/);
});

test('song keywords retain authors and add compact source-backed language, country and style tags',async()=>{
  const url='https://publisher.example.test/horane-lyrics';
  const value=await generateScoreMetadata({filename:'曲谱.pdf',scoreSearch:{originalTitle:'ほらね、',authorHint:'松下耕',confirmed:true},model:{async retrieve(){return fixtureScoreLyrics({search_tags:[
    {category:'language',value:'日语',source_urls:[url]},
    {category:'country',value:'作曲家国籍：日本',source_urls:[url]},
    {category:'style',value:'现代合唱',source_urls:[url]},
    {category:'composer',value:'松下耕',source_urls:[url]},
    {category:'style',value:'无依据标签',source_urls:['https://invented.test']}
  ]});}}});
  assert.deepEqual(value.keywords,['ほらね、','松下耕','伊東恵司','日语','作曲家国籍：日本','现代合唱']);
});
test('tag evidence must appear on the cited page, not merely accompany a real URL',async()=>{
  const model=createDocumentModel({env:{DASHSCOPE_API_KEY:'private'},fetchImpl:async target=>{
    if(target==='https://api.tavily.com/search')return Response.json({results:[{url,title:'作品资料',raw_content:'The composer is Japanese. Modern choral music.'}]});
    return Response.json({choices:[{message:{content:JSON.stringify({search_tags:[
      {category:'country',value:'作曲家国籍：日本',quote:'The composer is Japanese.',source_urls:[url]},
      {category:'style',value:'爵士',quote:'Jazz arrangement',source_urls:[url]}
    ]})},finish_reason:'stop'}]});
  }});
  const response=await model.retrieve({query:'作品',messages:[],maxTokens:1000});
  assert.equal(JSON.parse(response.message.content).search_tags.length,1);
});
