# Rebuild the Univer bundle
Copy `entry.js`, `package.json` and `package-lock.json` to an empty folder, then:

    npm ci
    npx esbuild entry.js --bundle --minify --format=esm --legal-comments=eof --outfile=dist/univer-sheets-1.6.3.mjs \
      --define:process.env.NODE_ENV='"production"' --loader:.woff2=file --loader:.svg=dataurl

Copy the `.mjs` and `.css` into `vendor/univer/`, then update the hashes in `tools/check-vendor.mjs` and the `style-src` hashes in
`univer-trial.html`.
