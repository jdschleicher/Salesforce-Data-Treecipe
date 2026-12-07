/*
    Jest runs CommonJS, and @faker-js/faker 10 ships only ES modules (#784). This turns a file of
    such a package into CommonJS with esbuild, the bundler that already makes out/extension.js, so
    a test loads the same faker the extension bundles. jest.config.js names the packages it applies to.
*/
const esbuild = require('esbuild');
const crypto = require('crypto');

const TRANSFORM_OPTIONS = { format: 'cjs', loader: 'js', target: 'node20' };

module.exports = {

    process(sourceText, sourcePath) {
        const { code } = esbuild.transformSync(sourceText, { ...TRANSFORM_OPTIONS, sourcefile: sourcePath });
        return { code };
    },

    // A getCacheKey replaces Jest's own key, so this one holds what Jest's held (the config) and what
    // it never knew: the esbuild version and the options above
    getCacheKey(sourceText, sourcePath, transformOptions) {
        return crypto.createHash('sha256')
            .update([esbuild.version, JSON.stringify(TRANSFORM_OPTIONS), transformOptions.configString, sourcePath, sourceText].join('\0'))
            .digest('hex');
    }

};
