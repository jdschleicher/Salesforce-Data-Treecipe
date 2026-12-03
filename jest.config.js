module.exports = {
    restoreMocks: true,
    preset: 'ts-jest',
    testEnvironment: 'node',
    transform: {
        '^.+\\.ts$': 'ts-jest',
        // @faker-js/faker 10 SHIPS ES MODULES ONLY, WHICH JEST'S COMMONJS RUNTIME CANNOT LOAD UNTRANSFORMED
        'node_modules/@faker-js/faker/.+\\.js$': ['ts-jest', { diagnostics: false, isolatedModules: true, tsconfig: { allowJs: true, module: 'commonjs', target: 'es2022' } }]
    },
    transformIgnorePatterns: ['/node_modules/(?!@faker-js/faker/)'],
    testPathIgnorePatterns: [
        "force-app/main/default/*",
        "force-app/test/*",
        // THE BUNDLE'S OUTPUT FOLDER ONLY: A BARE "out/*" IS A REGEX THAT ALSO SKIPPED ANY TEST WHOSE PATH HOLDS "out", SUCH AS "...Layouts.test.ts" (#746)
        "<rootDir>/out/",
        ".*MockObjectsService\\.test\\.ts$"
    ],
    /*
        restoreMocks covers jest.spyOn and nothing else, and a NODE CORE module is shared by every
        suite in a worker rather than rebuilt with the module registry -- so a function written onto
        fs by assignment outlives the file that wrote it and jest has no record with which to undo
        it. setupCoreModuleIsolation puts those back. See jestSetup/CoreModuleIsolation.ts for the
        CI heap failure that behaviour produced.
    */
    setupFilesAfterEnv: ['jest-extended/all', '<rootDir>/jestSetup/setupCoreModuleIsolation.ts']

};
