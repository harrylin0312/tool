import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzePixels,defaults,palette,readAppearance,ranges,solidSample} from '../appearance.mjs';

test('production defaults match the approved settings',()=>{
  assert.deepEqual(readAppearance(defaults),{
    schemaVersion:1,rules:'background-palette-v1',adaptive:true,tone:'dark',protectContrast:false,
    blend:90,saturation:70,toolbar:90,bubble:90,reaction:70,thread:80,notice:50,floating:50,
    panel:99,shade:0,blur:0,wallpaperBlur:0,
  });
});

test('validates complete versioned settings, rejects private fields and invalid values',()=>{
  const configured={...defaults,tone:'light',blend:78,notice:30,protectContrast:false};
  assert.deepEqual(readAppearance(JSON.parse(JSON.stringify(configured))),configured);
  for(const invalid of [{...configured,secret:'secret'},{...configured,shade:81},
    {...configured,panel:'25'},{...configured,schemaVersion:2},{...configured,rules:'unknown'},
    {...configured,tone:'purple'},{...configured,adaptive:1}]){
    assert.throws(()=>readAppearance(invalid));
  }
  const {blur,...incomplete}=configured;
  assert.throws(()=>readAppearance(incomplete));
  for(const [key,[,min,max]] of Object.entries(ranges)){
    assert.equal(readAppearance({...configured,[key]:min})[key],min);
    assert.equal(readAppearance({...configured,[key]:max})[key],max);
  }
});

test('background sampling distinguishes tones and ignores fully transparent RGB pixels',()=>{
  const image=Uint8ClampedArray.from([220,60,40,255,220,60,40,255,0,200,255,0]);
  assert.deepEqual(analyzePixels(image,[22,22,22]).accent.map(Math.round),[220,60,40]);
  const samples=['#e7bf92','#9dc9e8','#c496dc','#9bcc97'].map(solidSample);
  const settings={...defaults,tone:'light'};
  assert.equal(new Set(samples.map(sample=>palette(sample,settings,false).tokens.toolbar)).size,4);
  assert.equal(new Set(samples.map(sample=>palette(sample,{...settings,adaptive:false},false).tokens.toolbar)).size,1);
  assert.equal(palette(solidSample('#eeeeee'),{...defaults,tone:'auto'},true).tone,'light');
  assert.equal(palette(solidSample('#222222'),defaults,false).tone,'dark');
  assert.equal(palette(solidSample('#eeeeee'),{...defaults,shade:70},false).tone,'dark');
});

test('opacity changes surface color only and contrast raises low alpha',()=>{
  const sample=solidSample('#b07080');
  for(const tone of ['light','dark']){
    const base=palette(sample,{...defaults,tone,bubble:0,reaction:0,protectContrast:false},false);
    const protectedPalette=palette(sample,{...defaults,tone,bubble:0,reaction:0,protectContrast:true},false);
    assert.match(base.tokens.bubble,/,0\)$/);
    assert.equal(protectedPalette.tokens.text,base.tokens.text);
    assert.equal(protectedPalette.tokens.secondary,base.tokens.secondary);
    assert.ok(protectedPalette.effective.bubble>0);
    assert.ok(protectedPalette.effective.reaction>0);
    assert.notEqual(protectedPalette.tokens.metadata,'transparent');
  }
});
