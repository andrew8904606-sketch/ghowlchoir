// Deterministic protocol peer, never calls a provider. The production tools still run.
export function fixtureDocumentModel({onFinal=async()=>{},keywords=["CHANNEL-731"],summary="用于接入验证的文字文件，标记 CHANNEL-731。"}={}) {
  let requests=0;
  return {model:"isolated-fixture",get requests(){return requests;},async complete({messages}) {
    requests++;
    const observations=messages.filter(m=>m.role==="tool");
    if(!observations.length)return action("inspect_document",{},requests);
    const last=JSON.parse(observations.at(-1).content);
    if(last.sections || (last.total!==undefined&&last.end<last.total))return action("read_document",{section:"all",offset:last.end||0,limit:12000},requests);
    await onFinal();
    return {message:{content:JSON.stringify({summary,keywords,reading_issues:[]})},usage:{prompt_tokens:100,completion_tokens:30}};
  }};
}
function action(name,args,id) {return {message:{tool_calls:[{id:"call_"+id,type:"function",function:{name,arguments:JSON.stringify(args)}}]},usage:{prompt_tokens:100,completion_tokens:10}};}

export function fixtureScoreIdentity(overrides={}) {
  const url='https://publisher.example.test/horane';
  return {message:{content:JSON.stringify({matched:true,original_title:'ほらね、',language:'日本語',composer:'まつしたこう',lyricist:'いとうけいし',evidence_urls:[url],issues:[],...overrides})},sources:[{url,title:'作品介绍'}]};
}

export function fixtureScoreLyrics(overrides={}) {
  const url='https://publisher.example.test/horane-lyrics';
  return {message:{content:JSON.stringify({composer:'松下耕',lyricist:'伊東恵司',lyrics_status:'found',lyric_blocks:[{text:'联网测试歌词',source_urls:[url]}],evidence_urls:[],issues:[],missing:'',...overrides})},sources:[{url,title:'原文歌词出处'}]};
}
