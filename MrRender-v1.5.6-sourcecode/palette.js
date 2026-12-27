'use strict';
// Anchor colors from https://morandicolour.com/zh/colour/.
// Six tones per family, including hand-tuned tints and shadows for molecular graphics.
const families = [
  ['Rose',       'f0e0d8 e0ccc8 cfaeb0 b09090 956c72 704952'],
  ['Clay',       'f0d9ce dfb5a6 c88b73 ab7262 885e54 67443b'],
  ['Apricot',    'fbebdb eac9b0 e5bc94 c08a6a ac7f65 805740'],
  ['Sienna',     'e9d4ba d3b08c ce9f6b ab7e53 91693c 6e4d2f'],
  ['Ochre',      'f2ecd2 e0c88c c8a860 a28e56 817044 594e35'],
  ['Olive',      'e3e4be c5c3a2 a7a57e 939173 7a7a5a 575842'],
  ['Sage',       'e2e9db c7d1bc abb9a3 889e82 647865 435847'],
  ['Eucalyptus', 'dce9e1 c1d2c6 9eb2a8 799888 607068 2f4735'],
  ['Lagoon',     'd6e7e3 b1d0ca 8ab3ab 699890 4a7a72 305951'],
  ['Petrol',     'd5e6ec aad5e7 83acb7 648f9c 4f7985 2b4345'],
  ['Slate',      'e0e6e6 bdcacc 9eaaab 7f8a90 596369 3a3e44'],
  ['Denim',      'e1e6ef bbc9de 92a8c5 6d89ac 4b6485 354760'],
  ['Iris',       'e4e5ef c1c5da 9da5bf 818ca4 5a6a9a 444d71'],
  ['Heather',    'e0dcdf cbc4d5 aca3bb 90839f 73687f 5c525a'],
  ['Fig',        'e8e3e2 c7bbb9 b69da4 966f80 7b5969 605058'],
  ['Umber',      'e8e0d0 d0bfb1 b29f8c 958473 706050 463027'],
].map(([name, tones]) => ({name, tones: tones.split(' ').map(c => '#' + c)}));
// Compare unrounded sRGB colors in OKLab, keeping the six swatches in each
// family together so the last swatch is always the annotation ink.
function colorLab(hex){
  const [r,g,b]=[1,3,5].map(i=>{
    const v=parseInt(hex.slice(i,i+2),16)/255;
    return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
  });
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
  const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
  const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  return [.2104542553*l+.793617785*m-.0040720468*s,
    1.9779984951*l-2.428592205*m+.4505937099*s,
    .0259040371*l+.7827717662*m-.808675766*s];
}
const paletteLab=families.flatMap(f=>f.tones.map(hex=>({lab:colorLab(hex),ink:f.tones.at(-1)})));
function darkestTone(hex){
  const [l,a,b]=colorLab(hex);
  let best=Infinity,ink;
  for(const swatch of paletteLab){
    const [L,A,B]=swatch.lab;
    const d=(l-L)**2+(a-A)**2+(b-B)**2;
    if(d<best){best=d;ink=swatch.ink;}
  }
  return ink;
}
const presets = [
  ['Nature Classic', '6d89ac c88b73 699890 c8a860 966f80 889e82', 'Cartoon', 'soft'],
  ['Baker Inspired', '337cce 69c2ed 4099be 86dbd5 b1c9e7', 'Cartoon', 'studio'],
  ['Structural Biology', '5a6a9a ab7262 889e82 d3b08c 90839f', 'Cartoon', 'bold'],
  ['Cryo-EM', '4f7985 818ca4 799888 c08a6a', 'Cartoon', 'soft'],
  ['Ligand Focus', '9eaaab c1c5da 9eb2a8 bdcacc', 'Cartoon', 'flat'],
  ['Molecular Surface', '648f9c b09090 a7a57e 90839f', 'Surface', 'studio'],
  ['Membrane', '4a7a72 83acb7 889e82 6d89ac', 'Cartoon', 'soft'],
  ['Pastel Complex', 'f09fae a8cabc f3c080 b5a8de', 'Cartoon', 'flat'],
  ['Rainbow Chain', '956c72 c88b73 e0c88c 889e82 4f7985 5a6a9a 90839f', 'Cartoon', 'soft'],
  ['Minimal Mono', '8d939e b5bcc7 747f90 d0d4d9', 'Cartoon', 'studio'],
  ['Scientific Glass', '699890 6d89ac b09090 c08a6a', 'Surface', 'soft'],
  ['Dark Studio', 'aad5e7 e5bc94 9eb2a8 cbc4d5', 'Cartoon', 'studio'],
].map(([name, palette, style, light]) => ({
  name, colors: palette.split(' ').map(c => '#' + c), style, light,
}));
