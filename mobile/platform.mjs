import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const platform = process.argv[2];
if (!['android', 'ios'].includes(platform)) throw Error('Choose android or ios');
const {version} = JSON.parse(await readFile('package.json'));
const [major, minor, patch] = version.split('.').map(Number);
const code = major * 10000 + minor * 100 + patch;
execFileSync(process.execPath, ['node_modules/@capacitor/cli/bin/capacitor',
    existsSync(platform) ? 'sync' : 'add', platform], {stdio: 'inherit'});

async function edit(path, transform) {
    await writeFile(path, transform(await readFile(path, 'utf8')));
}
const background = '#17181a';
const icon = (size, mask = false) => sharp('../icons/icon-' + (mask ? 'maskable-' : '') + '512.png')
    .resize(size).flatten({background});
async function splash(file) {
    const {width, height} = await sharp(file).metadata();
    const mark = await icon(Math.round(Math.min(width, height) / 4)).png().toBuffer();
    await sharp({create: {width, height, channels: 3, background}})
        .composite([{input: mark}]).png().toFile(file);
}
if (platform === 'android') {
    const root = 'android/app/src/main';
    for (const file of ['MainActivity.java', 'SongSearch.java']) {
        await copyFile('search/' + file, root + '/java/app/worsync/chords/' + file);
    }
    await edit('android/app/build.gradle', s => s.replace(/versionName "[^"]+"/, 'versionName "' + version + '"')
        .replace(/applicationId "[^"]+"/, 'applicationId "app.worsync.mobile"')
        .replace(/buildTypes \{(?!\s*debug)/, 'buildTypes {\n        debug { applicationIdSuffix ".debug" }')
        .replace(/versionCode \d+/, 'versionCode ' + code));
    await edit(root + '/res/values/strings.xml', s => s.replaceAll('WorSync Chords', 'WorSync Mobile').replaceAll('app.worsync.chords', 'app.worsync.mobile'));
    await edit(root + '/AndroidManifest.xml', s => s.replace('allowBackup="true"', 'allowBackup="false"'));
    for (const [density, scale] of Object.entries({mdpi:1, hdpi:1.5, xhdpi:2, xxhdpi:3, xxxhdpi:4})) {
        const base = root + '/res/mipmap-' + density + '/ic_launcher';
        for (const suffix of ['', '_round']) await icon(48 * scale).toFile(base + suffix + '.png');
        await icon(108 * scale, true).toFile(base + '_foreground.png');
    }
    for (const dir of await readdir(root + '/res')) {
        const file = root + '/res/' + dir + '/splash.png';
        if (existsSync(file)) await splash(file);
    }
} else {
    // SceneDelegate is already part of the generated Xcode target.
    const plugin = await readFile('search/SongSearch.swift','utf8');
    await edit('ios/App/App/SceneDelegate.swift', s => s.split('// WorSync search plugin')[0].trimEnd()
        .replace('= CAPBridgeViewController()', '= SongBridgeController()') + '\n\n// WorSync search plugin\n' + plugin);
    await edit('ios/App/App.xcodeproj/project.pbxproj', s => s
        .replace(/MARKETING_VERSION = [^;]+;/g, 'MARKETING_VERSION = ' + version + ';')
        .replace(/CURRENT_PROJECT_VERSION = \d+;/g, 'CURRENT_PROJECT_VERSION = ' + code + ';'));
    const assets = 'ios/App/App/Assets.xcassets';
    await icon(1024).toFile(assets + '/AppIcon.appiconset/AppIcon-512@2x.png');
    const folder = assets + '/Splash.imageset';
    for (const name of await readdir(folder)) if (name.endsWith('.png')) await splash(folder + '/' + name);
}
