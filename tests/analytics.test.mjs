// node --experimental-strip-types --test tests/analytics.test.mjs
// Only synthetic events. No external scripts load and no enquiry is transmitted.
import test from "node:test";
import assert from "node:assert/strict";
import { initAnalytics } from "../src/scripts/analytics.ts";

const host = "hancockplasteringpainting.co.uk";
const measurement = "G-HPJS02Y2KJ";
const choice = "hp.analytics.v1";
const pending = "hp.enquiry.pending";

class Target {
  listeners = {};
  dataset = {};
  attrs = {};
  focus() {}
  setAttribute(k,v) { this.attrs[k] = v; }
  getBoundingClientRect() { return { top: 1000 }; }
  addEventListener(k,fn) { this.listeners[k] = fn; }
  dispatch(k,data = {}) { this.listeners[k]?.(data); }
}
class Form {
  constructor(id = "contact-form", origin = "https://formsubmit.co") {
    this.id = id;
    this.method = "post";
    this.action = origin + "/never-send@example.com";
    this.next = { value: "https://" + host + "/thank-you/" };
  }
  querySelector(selector) {
    if (selector.includes("_honey")) return this.honey;
    assert.equal(selector, 'input[type="hidden"][name="_next"]');
    return this.next;
  }
}
class Link {
  constructor(href, place) { this.url = new URL(href); this.place = place; }
  get origin() { return this.url.origin; }
  get protocol() { return this.url.protocol; }
  get hostname() { return this.url.hostname; }
  closest(selector) { return selector === "a[href]" || selector === this.place ? this : null; }
}
function storage() {
  const entries = new Map();
  return { getItem: k=>entries.get(k) ?? null, setItem:(k,v)=>entries.set(k,v), removeItem:k=>entries.delete(k) };
}

function browser() {
  const local = storage(), session = storage();
  return function visit(path = "/", hostname = host) {
    const panel = new Target(), settings = new Target(), window = new Target(), document = new Target();
    const no = new Target(), yes = new Target(), scripts = [], deleted = [];
    no.dataset.choice = "no";
    yes.dataset.choice = "yes";
    panel.querySelectorAll = () => [no,yes];
    panel.querySelector = () => no;
    document.head = {appendChild: script=>scripts.push(script.src)};
    document.createElement = () => ({});
    document.referrer = "https://example.org/customer/?email=never-send";
    document.querySelector = s => ({
      "#analytics-choice":panel, "#cookie-settings":settings,
      'link[rel="canonical"]': {href:"https://" + host + path}
    }[s]);
    Object.defineProperty(document,"cookie",{
      get:()=>"_ga=old; _ga_HPJS02Y2KJ=old; unrelated=keep",
      set:v=>deleted.push(v)
    });
    const address = new URL("https://" + hostname + path);
    address.search = "?personal=never-send";
    Object.assign(globalThis, {window, document, innerHeight:800, Element:Link,
      HTMLFormElement:Form, location:address,
      localStorage:local, sessionStorage:session});
    initAnalytics();
    const calls = ()=> (window.dataLayer || []).map(args=>Array.from(args));
  // Count the automatic page view on configuration as well as explicitly queued events.
  const events = ()=>calls().flatMap(c=>c[0]==="config" ? ["page_view"] : c[0]==="event" ? [c[1]] : []);
    return {window, panel, settings, scripts, deleted, local, session, calls, events,
      accept:()=>yes.dispatch("click"), reject:()=>no.dispatch("click"),
      click:(href,place="main")=>document.dispatch("click",{target:new Link(href,place)}),
      submit:(cancel=false, target=new Form())=>{
        document.dispatch("submit",{target,defaultPrevented:cancel});
        return target.next.value;
      }};
  };
}

test("no tag or contact tracking until opt-in, including after refusal",()=>{
  const visit=browser(), p=visit();
  assert.equal(p.panel.hidden,false);
  p.click("tel:123");p.submit();p.reject();
  assert.deepEqual(p.scripts,[]); assert.deepEqual(p.calls(),[]);
  const next=visit("/contact");
  assert.equal(next.panel.hidden,true);assert.deepEqual(next.scripts,[]);
  next.settings.dispatch("click"); assert.equal(next.panel.hidden,false);
});
test("one page view, correct property, ad features off, no preview traffic",()=>{
  const visit=browser(), p=visit("/contact");
  p.accept();p.accept();
  assert.deepEqual(p.scripts,["https://www.googletagmanager.com/gtag/js?id="+measurement]);
  assert.deepEqual(p.events(),["page_view"]);
  const [consent,,settings,config]=p.calls();
  assert.equal(consent[2].ad_storage,"denied");
  assert.equal(config[1],measurement);
  assert.equal(settings[0],"set");
  assert.equal(settings[1].allow_google_signals,false);
  assert.equal(settings[1].allow_ad_personalization_signals,false);
  assert.equal(settings[1].page_location,"https://"+host+"/contact");
  assert.equal(settings[1].page_referrer,"https://example.org/");
  assert.deepEqual(config,["config",measurement]);
  assert.equal(p.calls().filter(c=>c[0]==="event" && c[1]==="page_view").length,0);
  p.reject();p.accept();
  assert.equal(p.calls().filter(c=>c[0]==="config").length,1);
  assert.deepEqual(p.events(),["page_view"]);
  assert.deepEqual(visit("/contact","client-preview.vercel.app").scripts,[]);
  assert.deepEqual(visit("/services").events(),["page_view"]);
});
test("logs only the contact type and position, no query strings or contact details",()=>{
  const p=browser()("/contact");p.accept();
  p.click("tel:never-send","#main-nav"); p.click("mailto:never-send@example.com","footer");
  p.click("https://wa.me/never-send?text=private"); p.click("https://example.org/ignore");
  assert.deepEqual(p.events(),["page_view","call_click","email_click","whatsapp_click"]);
  assert.equal(p.calls().find(c=>c[1]==="call_click")[2].link_position,"header");
  assert.doesNotMatch(JSON.stringify(p.calls()),/never-send|private|customer|personal=/);
});
for (const [id,method] of [["hq-form","quote_form"],["contact-form","contact_form"]]) {
  test(id+" counts only its first successful same-tab confirmation",()=>{
    const visit=browser(), p=visit("/contact");p.accept();
    const target = new URL(p.submit(false, new Form(id)));
    assert.equal(target.href,"https://"+host+"/thank-you/#submitted");
    assert.deepEqual(p.events(),["page_view","form_submit_attempt"]);
    assert.deepEqual(Object.keys(JSON.parse(p.session.getItem(pending))).sort(),["at","method"]);
    const confirm = visit(target.pathname + target.hash);
    assert.deepEqual(confirm.events(),["page_view","generate_lead"]);
    assert.equal(confirm.calls().find(c=>c[1]==="generate_lead")[2].method,method);
    assert.doesNotMatch(JSON.stringify(confirm.calls()), /#submitted|personal=|never-send/);
    assert.deepEqual(visit("/thank-you#submitted").events(),["page_view"]);
    assert.deepEqual(visit("/thank-you").events(),["page_view"]);
  });
}
test("cancelled, unrelated, expired or unconsented requests produce no leads",()=>{
  const visit=browser(), p=visit("/contact");p.accept();p.submit(true);
  assert.deepEqual(visit("/thank-you#submitted").events(),["page_view"]);
  visit("/contact").submit();visit("/services");
  assert.deepEqual(visit("/thank-you#submitted").events(),["page_view"]);
  p.session.setItem(pending,JSON.stringify({at: Date.now()-16*60*1000,method:"contact_form"}));
  assert.deepEqual(visit("/thank-you#submitted").events(),["page_view"]);
  visit("/contact").submit();
  assert.deepEqual(visit("/thank-you").events(),["page_view"]);
  const other=visit("/contact"); other.reject();other.submit();
  const end=visit("/thank-you#submitted");end.accept();assert.deepEqual(end.events(),["page_view"]);
});
test("unrelated forms, other destinations and browser back do not generate leads",()=>{
  const visit=browser(), p=visit(); p.accept();
  p.submit(false,new Form("search"));p.submit(false,new Form("hq-form","https://example.org"));
  assert.equal(p.session.getItem(pending),null);
  p.submit(); p.window.dispatch("pageshow",{persisted:true});
  assert.deepEqual(visit("/thank-you#submitted").events(),["page_view"]);
  visit("/contact").session.setItem(pending,JSON.stringify({at:Date.now(),method:"never-send"}));
  assert.deepEqual(visit("/thank-you#submitted").events(),["page_view"]);
});
test("mobile, floating and footer contact links have distinct labels",()=>{
  const p=browser()();p.accept();
  p.click("tel:123","#mobile-menu");p.click("https://wa.me/123?text=never-send",".wa-fab");p.click("mailto:no@example.com","footer");
  assert.deepEqual(p.calls().filter(c=>c[0]==="event").map(c=>c[2].link_position),["mobile_menu","floating_button","footer"]);
  assert.doesNotMatch(JSON.stringify(p.calls()),/never-send|no@example/);
});
test("withdrawal stops collection, removes only GA cookies and cancels pending leads",()=>{
  const visit=browser(), p=visit("/contact");p.accept();p.submit();p.reject();
  p.click("tel:123");
  assert.equal(p.window["ga-disable-"+measurement],true);
  assert.deepEqual(p.events(),["page_view","form_submit_attempt"]);
  assert.equal(p.deleted.length,4);
  assert.ok(p.deleted.every(c=>c.startsWith("_ga") && c.includes("Max-Age=0")));
  assert.equal(p.session.getItem(pending),null);
  assert.deepEqual(visit("/services").scripts,[]);
});
test("expiry, malformed choice and cross-tab revocation fail closed",()=>{
  const visit=browser(), p=visit();p.accept();
  p.local.setItem(choice,JSON.stringify({value:"yes",until:1}));
  p.window.dispatch("storage",{key:choice});p.click("tel:123");
  assert.deepEqual(p.events(),["page_view"]);
  p.local.setItem(choice,"broken");assert.deepEqual(visit().scripts,[]);
});
test("blocked browser storage does not break the consent controls",()=>{
  const p=browser()();
  globalThis.localStorage={getItem(){throw new Error()},setItem(){throw new Error()}};
  globalThis.sessionStorage={removeItem(){throw new Error()},setItem(){throw new Error()}};
  p.accept();p.submit();p.reject();p.click("tel:555");
  assert.deepEqual(p.events(),["page_view","form_submit_attempt"]);
});

test("direct visits, copied return URLs and honeypot posts are not enquiries",()=>{
  const visit=browser(), a=visit("/thank-you#submitted"); a.accept();
  const fake=new Form(); fake.honey={value:"blocked"};a.submit(false,fake);
  const unrelated=new Form(); unrelated.next.value="https://example.com/thank-you";a.submit(false,unrelated);
  assert.equal(a.session.getItem(pending),null);
  assert.deepEqual(a.events(),["page_view"]);
  assert.deepEqual(visit("/thank-you?form=hero").events(),["page_view"]);
});
test("one sticky WhatsApp click never creates a form lead",()=>{
  const p=browser()(); p.accept();
  p.click("https://wa.me/123?text=never-send",".wa-btn");
  assert.deepEqual(p.events(),["page_view","whatsapp_click"]);
  assert.doesNotMatch(JSON.stringify(p.calls()),/never-send|wa\.me|GBP/);
});
