/*
    Jest runs CommonJS, and @faker-js/faker 10 ships only ES modules (#784). This turns a file of
    such a package into CommonJS with esbuild, the bundler that already makes out/extension.js, so
    a test loads the same faker the extension bundles. jest.config.js names the packages it applies to.
*/
const esbuild = require('esbuild');
const crypto = require('crypto');

module.exports = {

    process(sourceText, sourcePath) {
        const { code } = esbuild.transformSync(sourceText, { format: 'cjs', loader: 'js', target: 'node20', sourcefile: sourcePath });
        return { code };
    },

    // Jest's cache does not know the esbuild version; a new one must not reuse output the old one made
    getCacheKey(sourceText, sourcePath) {
        return crypto.createHash('sha256').update(esbuild.version).update('\0').update(sourcePath).update('\0').update(sourceText).digest('hex');
    }

};
