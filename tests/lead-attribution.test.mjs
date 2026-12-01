import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const source = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const site = source("../src/assets/site.js");
const sheets = source("../integrations/attribution/LeadAttribution.gs");
const admin = source("../integrations/admin/Code.gs");
test("GA4 funnel visualization resolves named steps, accepts reported zero, and preserves missing counts", () => {
  const scope = vm.createContext({});
  vm.runInContext(admin, scope);
  const step = (label, value) => ({dimensionValues:[{value:label}],metricValues:[{value}]});
  function read(rows, metricHeaders = [{name:"activeUsers",type:"TYPE_INTEGER"}]) {
    return JSON.parse(JSON.stringify(scope.funnelCounts_({funnelVisualization:{
      dimensionHeaders:[{name:"funnelStepName"}], metricHeaders, rows,
    }})));
  }
  assert.deepEqual(read([step("2. Receipt","0"),step("1. Headline","31")]), {exposed:31,converted:0});
  assert.deepEqual(read([step("1. Headline","31")], [{name:"funnelStepActiveUsers",type:"TYPE_INTEGER"}]), {exposed:31,converted:null});
  assert.deepEqual(read([]), {exposed:null,converted:null});
  assert.deepEqual(read([step("1. Headline",""),step("2. Receipt","NaN")]), {exposed:null,converted:null});
  assert.deepEqual(read([step("1. Headline","5"),step("1. Headline","7")]), {exposed:null,converted:null});
  assert.deepEqual(read([], []), {unavailable:true});
  assert.deepEqual(read([step("1. Headline","8")],[{name:"sessions",type:"TYPE_INTEGER"}]), {unavailable:true});
});

test("GA4's duplicate headers and absent Receipt row preserve the observed closed-funnel counts", () => {
  const scope = vm.createContext({});
  vm.runInContext(admin, scope);
  function subreport(headers, rows) {
    return {
      dimensionHeaders:[{name:"funnelStepName"}],
      metricHeaders:[...headers, ...headers].map(name => ({name,type:"TYPE_INTEGER"})),
      rows: rows.map(([label, ...values]) => ({
        dimensionValues:[{value:label}], metricValues:values.map(value => ({value:String(value)})),
      })),
    };
  }
  const tableHeaders = ["activeUsers","funnelStepCompletionRate","funnelStepAbandonments","funnelStepAbandonmentRate"];
  function read(visualRows, tableRows) {
    const report = {funnelVisualization:subreport(["activeUsers"],visualRows),funnelTable:subreport(tableHeaders,tableRows)};
    return JSON.parse(JSON.stringify(scope.funnelCounts_(report)));
  }
  assert.deepEqual(read([["1. Headline",1]],[["1. Headline",1,0,1,1]]), {exposed:1,converted:0});
  assert.deepEqual(read([["1. Headline",5]],[["1. Headline",5,.4,3,.6]]), {exposed:5,converted:2});
  assert.deepEqual(read([],[]), {exposed:null,converted:null});
  assert.deepEqual(read([["1. Headline",5]],[["1. Headline",5,0]]), {exposed:5,converted:null});
  assert.deepEqual(read([["1. Headline",5]],[["1. Headline",9,0,3,0]]), {exposed:5,converted:null});
  assert.deepEqual(read([["1. Headline",5]],[["1. Headline",5,0,6,0]]), {exposed:5,converted:null});
});
function navigate(path, storage, referrer = "", type = "navigate") {
  const location = new URL(path, "https://hanjibung.kr");
  const window = { sessionStorage: { getItem:key=>storage.get(key), setItem:(key,val)=>storage.set(key,val), removeItem:key=>storage.delete(key) },
    performance: { getEntriesByType:()=>[{type}] } };
  vm.runInNewContext(site,{window,location,URL,document:{referrer,querySelectorAll:()=>[]}});
  return window.hanjibungLeadVisit;
}
test("a confirmed lead carries the first campaign, real exposure and safe public paths across the form",()=>{
  const store = new Map();
  const home = navigate("/?utm_source=naver&utm_medium=cpc&utm_campaign=겨울&email=private@example.com",store,"https://search.naver.com/search?private=1");
  home.expose("B");
  const guide = navigate("/how-it-works/",store,"https://hanjibung.kr/");
  assert.equal(guide.snapshot().variant, "B");
  const form = navigate("/reservation/",store,"https://hanjibung.kr/how-it-works/");
  const data = JSON.parse(JSON.stringify(form.snapshot()));
  assert.equal(data.landing,"/"); assert.equal(data.variant,"B");assert.equal(data.referrer,"search.naver.com");
  assert.equal(data.source,"naver");assert.equal(data.medium,"cpc");assert.equal(data.campaign,"겨울");
  assert.doesNotMatch(JSON.stringify(data),/private|@|requestId|gclid/);
  const ctx = vm.createContext({data});
  vm.runInContext(sheets,ctx);
  for (const kind of ["diagnosis","callback"]) {
    const cells = vm.runInContext("leadCells_(data,'"+kind+"')",ctx);
    assert.equal(cells.length,10);assert.equal(cells[2],"B");
    assert.equal(cells[1],kind==="callback"?"/reservation/?consultation=quick":"/reservation/");
  }
  const fresh = navigate("/reservation/?utm_source=message",store,"https://kakao.com/");
  assert.equal(fresh.snapshot().variant,"");assert.equal(fresh.snapshot().landing,"/reservation/");
  assert.equal(navigate("/?headline_preview=B",store),undefined);
  const key = Array.from(store.keys())[0], old=JSON.parse(store.get(key));
  old.touched=Date.now()-31*60000;old.variant="A";store.set(key,JSON.stringify(old));
  const direct=navigate("/reservation/",store).snapshot();assert.equal(direct.variant,"");assert.equal(direct.source,"(direct)");
});
test("registration steps count once per visit without entering the lead payload", () => {
  const store = new Map();
  const form = navigate("/rooms/register/?utm_source=host", store);
  assert.equal(form.markRegistrationStage("phone"), true);
  assert.equal(form.markRegistrationStage("010-0000-0000"), false);
  const resumed = navigate("/rooms/register/", store, "", "reload");
  assert.equal(resumed.markRegistrationStage("phone"), false);
  assert.equal(resumed.markRegistrationStage("review"), true);
  assert.equal(Object.hasOwn(resumed.snapshot(), "registrationStages"), false);
  assert.ok(![...store.values()].some(value => value.includes("010-0000")));
  const fresh = navigate("/rooms/register/?utm_source=new", store);
  assert.equal(fresh.markRegistrationStage("phone"), true);
  assert.equal(navigate("/about/", store).markRegistrationStage("phone"), false);
});
test("campaign formulae and contact strings stay out of saved attribution",()=>{
  const scope=vm.createContext({});vm.runInContext(sheets,scope);
  const cells=vm.runInContext("leadCells_({landing:'/',variant:'other',source:'=SUM(5)',campaign:'a@a.kr',term:'010-1234-5678',referrer:'https://bad.test/private'},'callback')",scope);
  assert.equal(cells.length,10);assert.ok(cells.slice(2).every(x=>x===""));
});

test("a bookmarked form records its real landing and external source through the redirect",()=>{
  const redirect = source("../src/assets/room-check.js");
  const origin = "https://hanjibung.kr";
  for (const [alias, path] of [["/?diagnosis=1", "/reservation/"], ["/reservation/?consultation=quick", "/consultation/"], ["/?diagnosis=1&consultation=quick", "/consultation/"]]) {
    const store = new Map();
    const referrer = "https://search.naver.com/search?query=private";
    let target;
    const window = {location:{href:origin + alias, replace:url=>{target=url;}}, sessionStorage:{setItem:(key,val)=>store.set(key,val)}};
    vm.runInNewContext(redirect,{window,URL,document:{referrer}});
    assert.equal(target, origin + path);
    assert.equal(window.hanjibungRedirecting, true);
    assert.doesNotMatch([...store.values()].join(""), /query=|private/);
    const visit = navigate(target, store, origin + alias).snapshot();
    assert.deepEqual([visit.landing, visit.referrer, visit.source, visit.variant], [path, "search.naver.com", "search.naver.com", ""]);
    assert.equal(store.has("hanjibung.redirect-referrer.v1"), false);
  }
  for (const [path, elapsed] of [["/about/", 0], ["/reservation/", 90000]]) {
    const store = new Map([["hanjibung.redirect-referrer.v1", JSON.stringify({path,at:Date.now()-elapsed,origin:"https://search.naver.com"})]]);
    assert.equal(navigate("/reservation/",store).snapshot().source, "(direct)");
  }
});
test("all web and data entry points deny missing or different Google identities before reading data",()=>{
  for(const email of ["","another@example.org"]){
    const ctx=vm.createContext({DEPLOYMENT:{admin:"authorized@example.org"},Session:{getActiveUser:()=>({getEmail:()=>email})}});
    vm.runInContext(admin,ctx);
    for(const call of ["doGet()","getTraffic(28)","listLeads('diagnosis',null)","getContact('callback',2,'bad')","getInquiryDetail(2,'bad')"])
      assert.throws(()=>vm.runInContext(call,ctx),/관리자 로그인/);
  }
});

test("new entry pages retain the original campaign and distinguish each conversion destination",()=>{
  for(const landing of ["/about/","/how-it-works/","/consultation/","/rooms/register/"]){
    for(const [kind,conversion] of [["diagnosis","/reservation/"],["callback","/consultation/"],["registration","/rooms/register/"]]){
      const store=new Map();
      navigate(landing+"?utm_source=naver&utm_medium=referral",store);
      const data=navigate(conversion,store).snapshot();
      const ctx=vm.createContext({data});vm.runInContext(sheets,ctx);
      const cells=ctx.leadCells_(data,kind);
      assert.equal(cells[0],landing);
      assert.equal(cells[1],conversion);
      assert.equal(cells[3],"naver");
    }
  }
});
