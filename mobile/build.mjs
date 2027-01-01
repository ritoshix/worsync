import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
await rm('www', {recursive: true, force: true});
await mkdir('www/js', {recursive: true});
await cp('../icons', 'www/icons', {recursive: true});
await mkdir('www/css');
await cp('../css/style.css', 'www/css/style.css');
for (const name of ['theme-init', 'clock', 'ui']) {
    await cp('../js/' + name + '.js', 'www/js/' + name + '.js');
}

// Bundle the same SDK version used on the web. No CDN is needed at launch.
const pkg = JSON.parse(await readFile('package.json'));
const sdk = pkg.dependencies.firebase;
await build({
    entryPoints: ['../js/app.js', 'native.js'], outdir: 'www/js',
    entryNames: '[name]', bundle: true, minify: true, target: ['safari15', 'chrome89'],
    nodePaths: [process.cwd() + '/node_modules'],
    plugins: [{
        name: 'local-firebase',
        setup(builder) {
            builder.onResolve({filter: /^https:\/\//}, ({path}) => {
                const match = path.match(/^https:\/\/www\.gstatic\.com\/firebasejs\/([\d.]+)\/firebase-(app|auth|firestore)\.js$/);
                if (!match || match[1] !== sdk) throw Error('Check bundled dependency for ' + path);
                return builder.resolve('firebase/' + match[2], {resolveDir: process.cwd(), kind:'import-statement'});
            });
        }
    }]
});
let html = await readFile('../index.html', 'utf8');
if (!html.includes('id="appVersion">v' + pkg.version + '<')) throw Error('Mobile and web versions differ');
html = html.replace('<link rel="manifest" href="manifest.json">', '')
    .replace('<body id="appBody">', '<body id="appBody" class="native-app"><script src="js/native.js"></script>')
    .replace('<form id="accountForm"', '<p class="account-hint">Use email and password here. For Google sign-in, open WorSync in your browser.</p><form id="accountForm"')
    .replace('Installable on supported browsers. ', '');
await writeFile('www/index.html', html);
