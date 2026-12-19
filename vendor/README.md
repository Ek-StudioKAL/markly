# vendor

`xlsx-0.20.3.tgz` is SheetJS Community Edition (Apache-2.0), unchanged, from
https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz

SHA-256: `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`

SheetJS no longer publishes to npm: the version there (0.18.5) is old and has known weaknesses, so
don't replace this with `npm install xlsx`. Keeping the file here lets `npm ci` work without their site.
