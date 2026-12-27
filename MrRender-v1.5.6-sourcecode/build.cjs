// Rebuild the self-contained Windows/browser edition from local sources.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
const data = (file, type) => 'data:image/' + type + ';base64,' + fs.readFileSync(file).toString('base64');
const scripts = [];
// Both theme projects share the original 4HHB coordinates. Embed those bytes once.
const readExample = name => {
  const doc = JSON.parse(read('examples/' + name + '.mr').replace(/^\uFEFF/, ''));
  if (doc.format !== 'MrRender' || doc.version !== 2) throw Error('Expected ' + name + '.mr');
  return doc;
};
const encode = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const pdb = read('4HHB.pdb');
const examples = {light:readExample('4HHB_new_green2'),dark:readExample('4HHB_new_blue2')};
for (const doc of Object.values(examples)) {
  if (doc.pdb !== pdb) throw Error('Expected original 4HHB coordinates in both startup examples');
  delete doc.pdb;
}
fs.writeFileSync('assets/example.js',
  'const THEME_PROJECTS = ' + encode(examples) + ';\n' +
  'THEME_PROJECTS.light.pdb = THEME_PROJECTS.dark.pdb = ' + encode(pdb) + ';\n' +
  'const LOGO_PROJECT = ' + encode(readExample('6inf')) + ';\n');
const images = Array.from({ length: 18 }, (_, i) => data('assets/t' + i + '.png', 'png'));
const html = read('index.html')
  .replaceAll('assets/logo.svg', data('assets/logo.svg', 'svg+xml'))
  .replace(
    /<link rel="stylesheet" href="style.css"\s*\/?>/,
    () => '<style>' + read('style.css') + '</style>',
  )
  .replace(/<script src="([^"]+)"><\/script>/g, (_, src) => {
    let body = read(src).replace(/^\/\/# sourceMappingURL=.*$/gm, '');
    if (src === 'vendor/ngl.js') body = '/* ' + read('vendor/NGL-LICENSE.txt') + ' */\n' + body;
    if (src === 'assets/example.js') body += ';\nwindow.embeddedImages=' + JSON.stringify(images) + ';';
    if (/<\/script/i.test(body)) throw Error('Unexpected script close in ' + src);
    scripts.push("'sha256-" + createHash('sha256').update(body).digest('base64') + "'");
    return '<script>' + body + '</script>';
  })
  .replace("script-src 'self'", 'script-src ' + scripts.join(' '));
if (scripts.length !== 19 || html.includes('href="style.css"')) throw Error('Review offline asset list');
fs.writeFileSync('MrRender.html', html);
console.log('Created MrRender.html (' + Buffer.byteLength(html) + ' bytes)');
