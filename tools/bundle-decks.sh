#!/bin/sh
# Rebuild optional, locally hosted renderers from pinned npm releases.
set -eu
dest="$PWD/js/vendor"
mkdir -p "$dest"
cd "$(mktemp -d)"
npm install --ignore-scripts --no-audit --no-fund esbuild@0.25.12 pptx-browser@4.1.5 pdfjs-dist@6.5.438
cp node_modules/pdfjs-dist/build/pdf.min.mjs node_modules/pdfjs-dist/build/pdf.worker.min.mjs "$dest/"
cp node_modules/pdfjs-dist/LICENSE "$dest/pdfjs-LICENSE.txt"
cp node_modules/pptx-browser/LICENSE "$dest/pptx-LICENSE.txt"
# Use installed fonts only. Limit expanded archive bytes, including stored files.
sed -i '/await loadGoogleFontsFor(usedFonts/d' node_modules/pptx-browser/src/index.js
sed -i 's/const files  = {}/const files = Object.create(null); let budget = 256 * 1024 * 1024/;s/await inflateRaw(compData)/await inflateRaw(compData, budget)/;s/function inflateRaw(compData)/function inflateRaw(compData, budget)/; /totalLen += value.length;/a\    if (totalLen > budget) { reader.cancel(); throw new RangeError("Presentation too large"); }
 /catch (e) {/a\      if (e instanceof RangeError) throw e;
 /console.warn.*Failed to decompress/{n;a\    budget -= files[name]?.length || 0; if (budget < 0) throw new RangeError("Presentation too large");
 }' node_modules/pptx-browser/src/zip.js
echo 'export {PptxRenderer} from "pptx-browser"' > entry.js
node_modules/.bin/esbuild entry.js --bundle --minify --format=esm --outfile="$dest/pptx.min.js"
