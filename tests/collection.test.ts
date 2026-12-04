import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, defaultOptions } from '../src/lib/analysis.ts';
import { collectionRpc, databaseConfig, parseCollection, recordCheck, tokenDigest } from '../src/server/collection.ts';
import { POST as check } from '../src/app/api/check/route.ts';
import { POST as withdraw } from '../src/app/api/collection/delete/route.ts';

const config = { WRITE_CHECK_COLLECTION_ENABLED: 'true', SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example', WRITE_CHECK_DATABASE_TOKEN: 'local-fake-' + 'a'.repeat(32) };
const input = { requestId: '67a6012a-aac9-42d8-9e7c-8ddd08894cf5', field: '교육', purpose: '제출 전 퇴고', inputMethod: 'docx', retainContent: false };
const report = analyze('개인적인 문장을 적었다. 학생 중 12%가 동의했다.', defaultOptions());
const expires = '2027-02-01T00:00:00Z';
function request(body: unknown) { return new Request('https://demo.example/api/', {method:'POST',headers:{'content-type':'application/json',origin:'https://demo.example'},body:JSON.stringify(body)}); }

test('older requests default to metadata only; labels are bounded and skip overrides consent', () => {
  assert.equal(parseCollection(undefined).retainContent,false);
  assert.equal(parseCollection({...input,purpose:undefined}).purpose,'미선택');
  assert.equal(parseCollection({skip:true,retainContent:true}).retainContent,false);
  for (const v of [{...input,retainContent:'true'},{...input,purpose:'원문을 담은 값'},{...input,inputMethod:'private.pdf'},{...input,requestId:'fake'},null]) assert.throws(()=>parseCollection(v));
});

test('RPCs receive server-created counts; only a fresh explicit consent yields a deletion key',async t => {
  const previous = process.env.WRITE_CHECK_COLLECTION_ENABLED;
  t.after(()=> { if(previous===undefined) delete process.env.WRITE_CHECK_COLLECTION_ENABLED; else process.env.WRITE_CHECK_COLLECTION_ENABLED=previous; });
  process.env.WRITE_CHECK_COLLECTION_ENABLED='true';
  const recorded = {recorded:true,saved:false,created:true,expires_at:null};
  const plain = await recordCheck(parseCollection(input),report,undefined,async (name,args)=>{
    assert.equal(name,'write_check_record_outcome');
    assert.equal(args.p_outcome,'basic');
    assert.equal(args.p_report,null); assert.equal(args.p_delete_hash,null);
    assert.equal(args.p_sentences,2); assert.equal(args.p_review,1);
    assert.equal((args.p_signals as {source:number}).source,1);
    assert.doesNotMatch(JSON.stringify(args),/개인적인|동의했다/);
    return recorded;
  });
  assert.deepEqual(plain,{statistics:'recorded',retention:'not_requested'});
  const meta = parseCollection({...input,retainContent:true});
  let hash:string|undefined;
  const result = await recordCheck(meta,report,undefined,async (_name,args)=>{
    assert.deepEqual(args.p_report,{basic:report});
    hash=String(args.p_delete_hash); return {...recorded,saved:true,expires_at:expires};
  });
  assert.equal(result.retention,'saved'); assert.equal(result.expiresAt,expires);
  assert.equal(typeof result.deletionToken,'string'); assert.equal(tokenDigest(result.deletionToken!),hash);
  const retry = await recordCheck(meta,report,undefined,async()=>({...recorded,created:false,saved:true,expires_at:expires}));
  assert.deepEqual(retry,{statistics:'recorded',retention:'saved',expiresAt:expires});
  const failure = await recordCheck(meta,report,undefined,async()=>{throw Error('contains confidential details');});
  assert.deepEqual(failure,{statistics:'unavailable',retention:'unavailable'});
  const skipped=await recordCheck(parseCollection({skip:true}),report,undefined,async()=>assert.fail());
  assert.deepEqual(skipped,{statistics:'skipped',retention:'not_requested'});
  const advanced={model:'gpt-test',notes:[],reviewedIds:['s1'],eligible:2};
  await recordCheck(meta,report,advanced,async (_name,args)=>{
    assert.equal(args.p_mode,'gpt'); assert.equal(args.p_sentences,1); assert.equal(args.p_review,0);
    assert.deepEqual(args.p_report,{basic:report,advanced});
    return recorded;
  });
});

test('HTTP handlers use a project-scoped token and public key, reject forged reports, and withdraw by digest',async t => {
  const saved=new Map(Object.keys(config).map(k=>[k,process.env[k]]));
  t.after(()=>{for(const [k,v] of saved) if(v===undefined) delete process.env[k]; else process.env[k]=v;});
  Object.assign(process.env,config);
  const calls: {url:string;body:Record<string,unknown>}[]=[];
  t.mock.method(globalThis,'fetch',async (url: string,init: RequestInit)=>{
    const headers=new Headers(init.headers);
    assert.equal(headers.get('apikey'),config.SUPABASE_PUBLISHABLE_KEY);
    assert.equal(headers.has('authorization'),false);
    assert.equal(init.cache,'no-store'); assert.equal(init.redirect,'error');
    const body=JSON.parse(String(init.body));
    assert.equal(body.p_token,config.WRITE_CHECK_DATABASE_TOKEN);
    calls.push({url,body});
    return Response.json(url.endsWith('write_check_withdraw')?{deleted:true}:{recorded:true,saved:false,created:true});
  });
  const res=await check(request({text:report.text, options:defaultOptions(), collection:input, report:{fake:'forged-private'}}));
  assert.equal(res.status,200);assert.equal((await res.json()).collection.statistics,'recorded');
  assert.equal(calls.length,1);assert.doesNotMatch(JSON.stringify(calls),/forged-private|개인적인/);
  const deleted=await withdraw(request({token:'b'.repeat(43)}));
  assert.deepEqual(await deleted.json(),{deleted:true});
  assert.equal(calls[1].body.p_delete_hash,tokenDigest('b'.repeat(43)));
  assert.doesNotMatch(JSON.stringify(calls[1]),/b{43}/);
  assert.equal((await withdraw(request({token:'invalid'}))).status,422);
  process.env.SUPABASE_PUBLISHABLE_KEY='sb_secret_example';
  assert.equal(databaseConfig(),null);
  assert.equal((await withdraw(request({token:'b'.repeat(43)}))).status,503);
  assert.equal((await check(request({text:report.text,options:defaultOptions(),collection:{...input,retainContent:true}}))).status,200);
  await assert.rejects(()=>collectionRpc('write_check_record',{}));
});
