import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { defaultTheme, themes, themeBootstrap, themeStorageKey, validTheme } from "../lib/themes.ts";

test("restores the three themes and maps the previous saved choices",()=>{
  for(const theme of themes)assert.equal(validTheme(theme.id),theme.id);
  for(const [old,theme] of [["warm","sand"],["cool","cyan"],["dark","lime"]])assert.equal(validTheme(old),theme);
  for(const value of [null,undefined,"system","<script>","__proto__","constructor",{},true])assert.equal(validTheme(value),defaultTheme);
});

test("the pre-paint script restores each saved theme and handles blocked or invalid storage",()=>{
  for(const saved of [...themes.map(theme=>theme.id),"warm","cool","dark",null,"unknown","__proto__","blocked"]){
    const document={documentElement:{dataset:{}}};
    const localStorage={getItem(key){assert.equal(key,themeStorageKey);if(saved==="blocked")throw new Error("Denied");return saved;}};
    runInNewContext(themeBootstrap,{document,localStorage});
    assert.equal(document.documentElement.dataset.theme,validTheme(saved));
  }
});

function luminance(hex) {
  const channels=hex.slice(1).match(/../g).map(value=>parseInt(value,16)/255)
    .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
  return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
}
function contrast(a,b) {const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}

test("body text, form labels and primary buttons remain legible in the new palettes",async()=>{
  const css=await readFile(new URL("../app/themes.css",import.meta.url),"utf8");
  const roles = block=>Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(match=>[match[1],match[2]]));
  const base=roles(css.match(/^:root \{([^}]+)\}/)[1]);
  for(const {id} of themes){
    const override=id===defaultTheme ? {} : roles(css.match(new RegExp(`:root\\[data-theme="${id}"\\] \\{([^}]+)\\}`))[1]);
    const colors={...base,...override};
    function color(role){
      const value=colors[role];
      const ref=value?.match(/^var\(--([\w-]+)\)$/);
      return ref ? color(ref[1]) : value;
    }
    const pairs=[["ink","paper"],["ink","surface"],["label","surface"],["ink","field-bg"],
      ["muted","surface"],["on-primary","green"],["on-primary","primary-hover"],
      ["on-primary","ticket-btn"],["ticket-ink","ticket"],["error-ink","error-bg"]];
    for(const [foreground,background] of pairs){
      assert.ok(contrast(color(foreground),color(background))>=4.5,`${id}: ${foreground} on ${background}`);
    }
  }
});

test("the interface and day markers use only the reference hex colors",async()=>{
  const paths=["themes.css","planner.css","globals.css"].map(file=>`../app/${file}`).concat("../lib/route-map.ts");
  const sources=await Promise.all(paths.map(path=>readFile(new URL(path,import.meta.url),"utf8")));
  const actual=sources.join("\n").match(/#[a-f\d]{3,8}\b/gi).map(color=>color.toUpperCase());
  const expected=["#EAE7DC","#D8C3A5","#8E8D8A","#E98074","#E85A4F","#0B0C10","#1F2833","#C5C6C7","#66FCF1","#45A29E","#61892F","#86C232","#222629","#474B4F","#6B6E70"];
  assert.deepEqual(new Set(actual),new Set(expected));
  for(const marker of sources.at(-1).match(/#[a-f\d]{6}\b/gi))assert.ok(contrast(marker,"#0B0C10")>=4.5,marker);
});
